import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize, firstValueFrom, type Observable } from 'rxjs';

import { AuthService } from '../../../../services/auth.service';
import { resolveTranslateLanguage } from '../../../../shared/i18n/translate-language.utils';
import { formatDateValue } from '../../../../shared/lib/local-date.utils';
import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import { getRecordProperty } from '../../../../shared/lib/unknown-value.utils';
import type { BillingOverview } from '../../../../shared/models/billing.models';
import { PremiumCancelDialogComponent, type PremiumCancelDialogData } from '../../dialogs/cancel-subscription/premium-cancel-dialog';
import { PremiumManageDialogComponent, type PremiumManageDialogData } from '../../dialogs/manage/premium-manage-dialog';
import { PremiumBillingFacade } from '../../lib/premium-billing.facade';
import type { CancellationConfirmation, CancellationFeedback, CancellationId } from '../../models/cancellation.models';

const cancellationToast = { key: 'premium-cancellation-result' } as const;
type CancellationTarget = { overview: BillingOverview; version: string; owner: string };

function shouldRecheck(status: unknown): boolean {
    return (
        typeof status !== 'number' ||
        status < HTTP_STATUS.BadRequest ||
        status === HTTP_STATUS.RequestTimeout ||
        status === HTTP_STATUS.Conflict ||
        status >= HTTP_STATUS.InternalServerError
    );
}

@Component({
    selector: 'fd-premium-cancellation-actions',
    imports: [TranslatePipe, FdUiButtonComponent],
    templateUrl: './premium-cancellation-actions.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumCancellationActionsComponent {
    private readonly billing = inject(PremiumBillingFacade);
    private readonly dialog = inject(FdUiDialogService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly auth = inject(AuthService);
    private readonly destroyRef = inject(DestroyRef);

    public readonly overview = input.required<BillingOverview | null>();
    public readonly management = input(false);
    public readonly awaitingRenewal = input(false);
    public readonly overviewChanged = output<BillingOverview>();
    protected readonly loading = signal(false);

    private cancellableAgreement(): CancellationTarget | null {
        const overview = this.overview();
        const version = overview?.agreementVersion;
        const owner = this.auth.getUserId();
        if (owner === null || typeof version !== 'string' || this.loading() || overview?.cancellationAvailable !== true) {
            return null;
        }
        return { overview, version, owner };
    }

    private currentOwner(agreement: CancellationTarget): boolean {
        return !this.destroyRef.destroyed && this.auth.getUserId() === agreement.owner;
    }

    private currentTarget(agreement: CancellationTarget): boolean {
        return this.currentOwner(agreement) && this.overview()?.agreementVersion === agreement.version;
    }

    protected async cancelAsync(): Promise<void> {
        const agreement = this.cancellableAgreement();
        if (agreement === null) {
            return;
        }
        this.loading.set(true);
        try {
            if (this.management() && !(await this.confirmManagementAsync(agreement))) {
                return;
            }
            const feedback = await firstValueFrom(this.openCancellationDialog());
            if (feedback === undefined || !this.currentOwner(agreement)) {
                return;
            }
            if (this.overview()?.agreementVersion !== agreement.version) {
                this.toast.error(this.translate.instant('PREMIUM_PAGE.CANCELLATION.ERROR'), cancellationToast);
                return;
            }
            await this.submitAsync(agreement, feedback);
        } catch {
            if (this.currentTarget(agreement)) {
                this.toast.error(this.translate.instant('PREMIUM_PAGE.CANCELLATION.ERROR'), cancellationToast);
            }
        } finally {
            this.loading.set(false);
        }
    }

    private async submitAsync(agreement: CancellationTarget, feedback: CancellationFeedback): Promise<void> {
        let confirmation: CancellationConfirmation;
        try {
            confirmation = await firstValueFrom(this.billing.cancelSubscription(agreement.version));
        } catch (error: unknown) {
            await this.reconcileFailureAsync(agreement, error);
            return;
        }
        if (!this.currentTarget(agreement)) {
            return;
        }
        this.overviewChanged.emit(confirmation.overview);
        this.toast.success(this.translate.instant('PREMIUM_PAGE.CANCELLATION.SUCCESS'), cancellationToast);
        this.saveFeedback(confirmation.cancellationId, feedback);
        this.refreshAccess();
    }

    private refreshAccess(): void {
        this.auth
            .refreshSession()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({ error: () => {} });
    }

    private async confirmManagementAsync(agreement: CancellationTarget): Promise<boolean> {
        const manage = this.dialog.open<PremiumManageDialogComponent, PremiumManageDialogData, boolean>(PremiumManageDialogComponent, {
            preset: 'detail',
            size: 'sm',
            data: {
                renewalEnabled: this.awaitingRenewal() ? null : agreement.overview.renewalEnabled,
                messageKey: this.cancellationNotice() ?? 'PREMIUM_PAGE.DETAILS.MANAGEMENT',
            },
        });
        const unregister = this.destroyRef.onDestroy(() => {
            manage.close();
        });
        const proceed = await firstValueFrom(manage.afterClosed().pipe(finalize(unregister)));
        return proceed === true && this.currentTarget(agreement);
    }

    private async reconcileFailureAsync(agreement: CancellationTarget, error: unknown): Promise<void> {
        if (!this.currentTarget(agreement)) {
            return;
        }
        // A lost response may follow a committed cancellation. Never replay the mutation or infer a cancellation ID.
        const status = getRecordProperty(error, 'status');
        if (shouldRecheck(status)) {
            const current = await firstValueFrom(this.billing.getOverview().pipe(takeUntilDestroyed(this.destroyRef)));
            if (!this.currentTarget(agreement)) {
                return;
            }
            this.overviewChanged.emit(current);
            if (current.isPremium !== agreement.overview.isPremium) {
                this.refreshAccess();
            }
            if (
                status !== HTTP_STATUS.Conflict &&
                !current.renewalEnabled &&
                (current.cancelAtPeriodEnd || current.subscriptionStatus === 'canceled')
            ) {
                this.toast.info(this.translate.instant('PREMIUM_PAGE.CANCELLATION.RECHECKED'), cancellationToast);
                return;
            }
        }
        this.toast.error(this.translate.instant('PREMIUM_PAGE.CANCELLATION.ERROR'), cancellationToast);
    }

    private openCancellationDialog(): Observable<CancellationFeedback | undefined> {
        const dialog = this.dialog.open<PremiumCancelDialogComponent, PremiumCancelDialogData, CancellationFeedback>(
            PremiumCancelDialogComponent,
            {
                preset: 'confirm',
                data: {
                    periodEnd: formatDateValue(
                        this.overview()?.currentPeriodEndUtc,
                        resolveAppLocale(resolveTranslateLanguage(this.translate)),
                        {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                        },
                    ),
                    messageKey: this.cancellationNotice(),
                },
            },
        );
        const unregisterClose = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        return dialog.afterClosed().pipe(finalize(unregisterClose));
    }

    private cancellationNotice(): string | null {
        if (this.awaitingRenewal()) {
            return 'PREMIUM_PAGE.CANCELLATION.RENEWAL_PENDING';
        }
        const overview = this.overview();
        if (
            overview?.subscriptionProvider?.toLowerCase() !== 'telegramstars' &&
            (overview?.subscriptionStatus === 'past_due' || overview?.subscriptionStatus === 'paused')
        ) {
            return 'PREMIUM_PAGE.CANCELLATION.IMMEDIATE_MESSAGE';
        }
        return null;
    }

    private saveFeedback(cancellationId: CancellationId, feedback: CancellationFeedback): void {
        if (feedback.reasonCode === null && feedback.comment === null) {
            return;
        }
        this.billing
            .submitCancellationFeedback(cancellationId, feedback)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({ error: () => this.toast.info(this.translate.instant('PREMIUM_PAGE.CANCELLATION.FEEDBACK_ERROR')) });
    }
}
