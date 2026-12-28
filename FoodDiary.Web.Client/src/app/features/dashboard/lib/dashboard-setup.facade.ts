import { computed, DestroyRef, inject, Injectable, Injector, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize, firstValueFrom } from 'rxjs';

import { UserService } from '../../../shared/api/user.service';
import { measurementDateInputValue, toMeasurementDateIso } from '../../../shared/lib/measurement-date.utils';
import type { WeightEntrySummary } from '../../../shared/models/dashboard.data';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import type { User } from '../../../shared/models/user.data';
import type { WeightEntry } from '../../../shared/models/weight-entry.data';
import { WEIGHT_MEASUREMENT_ACTIONS } from '../../weight-history/contracts/weight-measurement-actions';
import { DashboardSetupDraft, GOALS_STEP, type SetupStep } from '../models/dashboard-setup';

@Injectable()
export class DashboardSetupFacade {
    private readonly userService = inject(UserService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly injector = inject(Injector);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly draft = signal<DashboardSetupDraft | null>(null);
    private opened = false;

    public readonly isSaving = signal(false);
    public readonly resumeStep = computed(() => {
        const draft = this.draft();
        return draft !== null && draft.user.id === this.userService.user()?.id ? draft.step() : null;
    });

    public async openAsync(step: SetupStep, day: string, latest: WeightEntrySummary | null): Promise<void> {
        const user = this.userService.user();
        if (user === null || this.opened || this.isSaving()) {
            return;
        }
        this.opened = true;
        try {
            const { DashboardSetupDialogComponent } = await import('../dialogs/dashboard-setup-dialog/dashboard-setup-dialog');
            const draft = await this.prepareAsync(user, step, day, latest);
            if (this.destroyRef.destroyed || this.userService.user()?.id !== user.id) {
                return;
            }
            this.draft.set(draft);
            const dialog = this.dialogs.open<InstanceType<typeof DashboardSetupDialogComponent>, DashboardSetupDraft, boolean>(
                DashboardSetupDialogComponent,
                { size: 'md', preset: 'form', injector: this.injector, data: draft },
            );
            const unregister = this.destroyRef.onDestroy(() => {
                dialog.close();
            });
            const completed = await firstValueFrom(dialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef), finalize(unregister)), {
                defaultValue: false,
            });
            if (completed === true) {
                this.draft.set(null);
            }
        } catch {
            if (!this.destroyRef.destroyed) {
                this.toast.error(this.translate.instant('DASHBOARD.GUIDE.OPEN_ERROR'));
            }
        } finally {
            this.opened = false;
        }
    }

    private async prepareAsync(user: User, step: SetupStep, day: string, latest: WeightEntrySummary | null): Promise<DashboardSetupDraft> {
        const draft = this.draft();
        if (draft?.user.id === user.id && draft.day === day) {
            return draft;
        }
        const todayEntry = latest !== null && measurementDateInputValue(latest.date) === day ? await this.readTodayAsync(day) : null;
        return new DashboardSetupDraft(user, day, { latest, todayEntry }, step === GOALS_STEP ? 1 : step);
    }

    private async readTodayAsync(day: string): Promise<WeightEntry | null> {
        const iso = toMeasurementDateIso(day);
        if (iso === null) {
            throw new RangeError('Invalid dashboard day');
        }
        const [entry] = await firstValueFrom(
            this.injector.get(WEIGHT_MEASUREMENT_ACTIONS).recent(calendarDate(iso), 1).pipe(takeUntilDestroyed(this.destroyRef)),
        );
        return entry !== undefined && measurementDateInputValue(entry.date) === day ? entry : null;
    }

    public async dismissAsync(): Promise<void> {
        const user = this.userService.user();
        if (user === null || this.isSaving()) {
            return;
        }

        this.isSaving.set(true);
        try {
            const updated = await firstValueFrom(
                this.userService
                    .updateDashboardLayout({ ...user.dashboardLayout, setupHintDismissed: true })
                    .pipe(takeUntilDestroyed(this.destroyRef)),
                { defaultValue: null },
            );
            if (updated?.dashboardLayout?.setupHintDismissed === true) {
                this.draft.set(null);
                return;
            }
        } catch {
            // A rejected request and an unconfirmed update both leave the action available.
        } finally {
            this.isSaving.set(false);
        }
        if (!this.destroyRef.destroyed) {
            this.toast.error(this.translate.instant('DASHBOARD.INITIAL_SETUP.SAVE_ERROR'));
        }
    }
}
