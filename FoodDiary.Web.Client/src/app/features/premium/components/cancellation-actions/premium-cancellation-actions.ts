import { HttpStatusCode } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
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
import type { CancellationFeedback, CancellationId } from '../../models/cancellation.models';

const cancellationToast = { key: 'premium-cancellation-result' } as const;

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

    private cancellableAgreement(): { overview: BillingOverview; version: string } | null {
        const overview = this.overview();
        const version = overview?.agreementVersion;
        if (typeof version !== 'string' || this.loading() || overview?.cancellationAvailable !== true) {
            return null;
        }
        return { overview, version };
    }

    protected async cancelAsync(): Promise<void> {
        const agreement = this.cancellableAgreement();
        if (agreement === null) {
            return;
        }
        const { overview, version } = agreement;
        this.loading.set(true);
        try {
            if (this.management() && !(await this.confirmManagementAsync(overview))) {
                return;
            }
            const feedback = await firstValueFrom(this.openCancellationDialog());
            if (feedback === undefined) {
                return;
            }
            if (this.overview()?.agreementVersion !== version) {
                this.toast.error(this.translate.instant('PREMIUM_PAGE.CANCELLATION.ERROR'), cancellationToast);
                return;
            }
            const confirmation = await firstValueFrom(this.billing.cancelSubscription(version));
            this.overviewChanged.emit(confirmation.overview);
            this.toast.success(this.translate.instant('PREMIUM_PAGE.CANCELLATION.SUCCESS'), cancellationToast);
            this.saveFeedback(confirmation.cancellationId, feedback);
            this.auth
                .refreshSession()
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe({ error: () => {} });
        } catch (error: unknown) {
            this.toast.error(this.translate.instant('PREMIUM_PAGE.CANCELLATION.ERROR'), cancellationToast);
            await this.refreshOnConflictAsync(error);
        } finally {
            this.loading.set(false);
        }
    }

    private async confirmManagementAsync(overview: BillingOverview): Promise<boolean> {
        const manage = this.dialog.open<PremiumManageDialogComponent, PremiumManageDialogData, boolean>(PremiumManageDialogComponent, {
            preset: 'detail',
            size: 'sm',
            data: {
                renewalEnabled: this.awaitingRenewal() ? null : overview.renewalEnabled,
                messageKey: this.cancellationNotice() ?? 'PREMIUM_PAGE.DETAILS.MANAGEMENT',
            },
        });
        const unregister = this.destroyRef.onDestroy(() => {
            manage.close();
        });
        const proceed = await firstValueFrom(manage.afterClosed().pipe(finalize(unregister)));
        return proceed === true && !this.destroyRef.destroyed && this.overview()?.agreementVersion === overview.agreementVersion;
    }

    private async refreshOnConflictAsync(error: unknown): Promise<void> {
        if (getRecordProperty(error, 'status') !== HttpStatusCode.Conflict) {
            return;
        }
        // A replacement agreement needs a fresh confirmation. Never replay the previous intent.
        const current = await firstValueFrom(this.billing.getOverview()).catch(() => null);
        if (current !== null && !this.destroyRef.destroyed) {
            this.overviewChanged.emit(current);
        }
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
