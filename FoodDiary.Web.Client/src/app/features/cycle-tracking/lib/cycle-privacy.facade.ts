import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiConfirmDialogComponent, type FdUiConfirmDialogData } from 'fd-ui-kit/dialog/fd-ui-confirm-dialog';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { filter, finalize, merge, type Observable, of, switchMap, takeUntil } from 'rxjs';

import { ExportService } from '../../../shared/api/export.service';
import { SessionEventsService } from '../../../shared/auth/session-events.service';
import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import { UserFacade } from '../../../shared/lib/user.facade';
import { CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS, CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS } from '../../../shared/models/cycle.data';
import { injectProfileCalendarDay } from '../../../shared/platform/profile-calendar-day';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { CyclesService } from '../api/cycles.service';
import { CycleExportDialogComponent } from '../dialogs/cycle-export-dialog/cycle-export-dialog';
import type { CyclePrivacy } from '../models/cycle-privacy';
import { type CycleExportDialogData, type CycleExportSelection, requestCycleExport } from './cycle-export.workflow';

const EXPORT_WINDOW_DAYS = 30;

type PrivacyOperation = 'consent' | 'delete' | 'standard' | 'sensitive';

@Injectable()
export class CyclePrivacyFacade {
    private readonly cycles = inject(CyclesService);
    private readonly privacy = inject(PrivacyConsentFacade);
    private readonly exports = inject(ExportService);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly translate = inject(TranslateService);
    private readonly toasts = inject(FdUiToastService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly sessions = inject(SessionEventsService);
    private readonly user = inject(UserFacade).user;
    private readonly today = injectProfileCalendarDay(computed(() => this.user()?.timeZoneId));
    private readonly sessionChanged = merge(
        this.sessions.authenticated$,
        this.sessions.sessionEnded$,
        this.sessions.localSessionInvalidating$,
    );
    private readonly current = signal<CyclePrivacy | null>(null);
    private readonly operation = signal<PrivacyOperation | null>(null);
    public readonly profile = this.current.asReadonly();
    public readonly loading = signal(false);
    public readonly failed = signal(false);
    public readonly healthAllowed = computed(() => Boolean(this.privacy.state()?.healthAcceptedAtUtc) && !this.privacy.needsReload());
    public readonly busy = computed(() => this.loading() || this.privacy.busy() || this.operation() !== null);
    public readonly exporting = computed(() => {
        const action = this.operation();
        return action === 'standard' || action === 'sensitive' ? action : null;
    });
    public readonly deleting = computed(() => this.operation() === 'delete');

    public constructor() {
        this.sessionChanged.pipe(takeUntilDestroyed()).subscribe(() => {
            this.current.set(null);
            this.failed.set(false);
        });
        this.retry();
    }

    public retry(): void {
        if (this.loading() || this.operation() !== null || this.profile() !== null) {
            return;
        }
        this.loading.set(true);
        this.failed.set(false);
        this.cycles
            .getPrivacy()
            .pipe(
                takeUntil(this.sessionChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.loading.set(false);
                }),
            )
            .subscribe({
                next: profile => {
                    this.current.set(profile);
                },
                error: () => {
                    this.failed.set(true);
                },
            });
    }

    public setNutrition(granted: boolean): void {
        this.changeConsent('nutritionInsightsConsentGranted', granted);
    }

    public setFertility(granted: boolean): void {
        this.changeConsent('fertilitySignalsConsentGranted', granted);
    }

    public confirmDeletion(): void {
        const profile = this.profile();
        if (profile === null || this.busy()) {
            return;
        }
        const confirmed = this.confirm(
            'CYCLE_TRACKING.DELETE_CYCLE_TITLE',
            'CYCLE_TRACKING.DELETE_CYCLE_MESSAGE',
            'CYCLE_TRACKING.DELETE_CYCLE',
            true,
        );
        this.run(
            'delete',
            confirmed.pipe(
                filter(() => this.profile()?.id === profile.id),
                switchMap(() => this.cycles.deleteCycle(profile.id)),
            ),
            'CYCLE_TRACKING.DELETE_CYCLE_FAILED',
            () => {
                this.current.set(null);
                this.toasts.success(this.translate.instant('PRIVACY_CHOICES.CYCLE_DELETE_SUCCESS'));
            },
        );
    }

    public openExport(sensitive: boolean): void {
        const profile = this.profile();
        if (profile === null || this.busy() || !this.healthAllowed()) {
            return;
        }
        const end = this.today();
        const start = new Date(end);
        start.setDate(start.getDate() - (EXPORT_WINDOW_DAYS - 1));
        const today = formatDateInputValue(end);
        const canExport = (): boolean => this.profile()?.id === profile.id && this.healthAllowed();
        const dialog = this.dialogs.open<CycleExportDialogComponent, CycleExportDialogData, CycleExportSelection | null>(
            CycleExportDialogComponent,
            { preset: 'form', data: { sensitive, today, dateFrom: formatDateInputValue(start), dateTo: today, canExport } },
        );
        const request = dialog.afterClosed().pipe(
            filter(
                (selection): selection is CycleExportSelection =>
                    selection !== null &&
                    selection !== undefined &&
                    selection.dateFrom !== '' &&
                    selection.dateTo !== '' &&
                    (!sensitive || (this.user()?.hasPassword === true && Boolean(selection.currentPassword?.trim()))) &&
                    canExport(),
            ),
            switchMap(selection => requestCycleExport(this.exports, selection, sensitive ? selection.currentPassword : undefined)),
            finalize(() => {
                dialog.close();
            }),
        );
        this.run(
            sensitive ? 'sensitive' : 'standard',
            request,
            sensitive ? 'CYCLE_TRACKING.SENSITIVE_EXPORT_FAILED' : 'CYCLE_TRACKING.EXPORT_FAILED',
        );
    }

    private changeConsent(key: 'nutritionInsightsConsentGranted' | 'fertilitySignalsConsentGranted', granted: boolean): void {
        const profile = this.profile();
        if (profile === null || this.busy() || !this.healthAllowed() || profile[key] === granted) {
            return;
        }
        const fertility = key === 'fertilitySignalsConsentGranted';
        const purpose = fertility ? CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS : CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS;
        const confirmed = granted
            ? this.confirm(
                  'PRIVACY_CHOICES.CONSENTS',
                  fertility ? 'PRIVACY_CHOICES.CYCLE_FERTILITY_ASK' : 'PRIVACY_CHOICES.CYCLE_NUTRITION_ASK',
                  'PRIVACY_CHOICES.CYCLE_ALLOW',
              )
            : this.confirmRemoval(fertility);
        this.run(
            'consent',
            confirmed.pipe(
                filter(() => this.profile()?.id === profile.id && this.healthAllowed()),
                switchMap(() => this.cycles.updateConsent(profile.id, purpose, { granted })),
            ),
            'PRIVACY_CHOICES.CYCLE_SAVE_ERROR',
            cycle => {
                if (cycle.id === profile.id) {
                    const active = (value: number): boolean =>
                        cycle.consents?.some(consent => consent.purpose === value && consent.isActive) ?? false;
                    this.current.set({
                        id: cycle.id,
                        nutritionInsightsConsentGranted: active(CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS),
                        fertilitySignalsConsentGranted: active(CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS),
                    });
                }
            },
        );
    }

    private confirmRemoval(fertility: boolean): Observable<boolean> {
        return fertility
            ? this.confirm(
                  'PRIVACY_CHOICES.CYCLE_FERTILITY_TITLE',
                  'PRIVACY_CHOICES.CYCLE_FERTILITY_WARNING',
                  'PRIVACY_CHOICES.CYCLE_FERTILITY_REMOVE',
                  true,
              )
            : of(true);
    }

    private confirm(title: string, message: string, confirmLabel: string, danger = false): Observable<boolean> {
        const dialog = this.dialogs.open<FdUiConfirmDialogComponent, FdUiConfirmDialogData, boolean>(FdUiConfirmDialogComponent, {
            size: 'sm',
            data: {
                title: this.translate.instant(title),
                message: this.translate.instant(message),
                confirmLabel: this.translate.instant(confirmLabel),
                danger,
            },
        });
        return dialog.afterClosed().pipe(
            filter(confirmed => confirmed === true),
            finalize(() => {
                dialog.close();
            }),
        );
    }

    private run<T>(action: PrivacyOperation, request: Observable<T>, errorKey: string, next?: (value: T) => void): void {
        this.operation.set(action);
        request
            .pipe(
                takeUntil(this.sessionChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.operation.set(null);
                }),
            )
            .subscribe({ next, error: () => this.toasts.error(this.translate.instant(errorKey)) });
    }
}
