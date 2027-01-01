import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective, FdUiIconComponent } from 'fd-ui-kit';
import { type FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';

import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { localizedPublicPath } from '../../../../config/public-site-paths';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { PrivacyConsentFacade } from '../../../../shared/privacy/privacy-consent.facade';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { CyclePrivacyFacade } from '../../../cycle-tracking/contracts/cycle-privacy';
import { ASSISTANT_AVAILABLE } from '../../../nutrition-assistant/contracts/assistant-availability';
import { AccountDeletionOfferComponent } from '../../components/account-deletion-offer/account-deletion-offer';
import { PrivacyAssistantLinkComponent } from '../../components/privacy-consent-row/privacy-assistant-link';
import { PrivacyConsentRowComponent } from '../../components/privacy-consent-row/privacy-consent-row';
import { PrivacyCycleConsentComponent } from '../../components/privacy-cycle-settings/privacy-cycle-consent';
import { PrivacyCycleDataComponent } from '../../components/privacy-cycle-settings/privacy-cycle-data';
import { PrivacyMarketingSettingsComponent } from '../../components/privacy-marketing-settings/privacy-marketing-settings';

@Component({
    selector: 'fd-privacy-settings',
    imports: [
        RouterLink,
        TranslatePipe,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiIconComponent,
        FdPageContainerDirective,
        PageBodyComponent,
        PageHeaderComponent,
        PageSkeletonComponent,
        SkeletonComponent,
        AccountDeletionOfferComponent,
        PrivacyAssistantLinkComponent,
        PrivacyConsentRowComponent,
        PrivacyCycleConsentComponent,
        PrivacyCycleDataComponent,
        PrivacyMarketingSettingsComponent,
    ],
    templateUrl: './privacy-settings.html',
    styleUrl: './privacy-settings.scss',
    providers: [CyclePrivacyFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrivacySettingsComponent {
    protected readonly privacy = inject(PrivacyConsentFacade);
    protected readonly assistantAvailable = inject(ASSISTANT_AVAILABLE);
    protected readonly cycle = inject(CyclePrivacyFacade);
    private readonly toasts = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly language = injectCurrentLanguage();
    protected readonly cycleLoading = computed(() => fdUiCardLoading(this.cycle.loading(), this.cycle.profile() !== null));
    public readonly section = input<string>();
    protected readonly policyPath = computed(() => localizedPublicPath('/privacy-policy', this.language() === 'ru' ? 'ru' : 'en'));

    public constructor() {
        void this.privacy.loadAsync();
        this.watchLoadErrors();
        effect(onCleanup => {
            const reload = this.privacy.needsReload();
            if (!reload && !this.privacy.actionFailed()) {
                return;
            }
            this.language();
            const toast = untracked(() =>
                reload
                    ? this.toasts.open(this.translate.instant('PRIVACY_CHOICES.RELOAD'), { appearance: 'warning', duration: 0 })
                    : this.toasts.error(this.translate.instant('PRIVACY_CHOICES.ERROR')),
            );
            onCleanup(() => {
                toast.dismiss();
            });
        });
    }

    private watchLoadErrors(): void {
        let active: FdUiToastRef | undefined;
        this.destroyRef.onDestroy(() => {
            active?.dismiss();
        });
        effect(() => {
            const privacyFailed = this.privacy.loadFailed();
            const cycleFailed = this.cycle.failed();
            if (!privacyFailed && !cycleFailed) {
                untracked(() => active?.dismiss());
                active = undefined;
                return;
            }
            this.language();
            const key = privacyFailed ? 'PRIVACY_CHOICES.LOAD_ERROR' : 'PRIVACY_CHOICES.CYCLE_LOAD_ERROR';
            const toast = untracked(() =>
                this.toasts.error(this.translate.instant(key), {
                    key: 'privacy-settings-load',
                    action: this.translate.instant('ERRORS.RETRY'),
                }),
            );
            if (toast !== active) {
                active = toast;
                toast.onAction().subscribe(() => {
                    this.retryFailedLoads();
                });
            }
        });
    }

    private retryFailedLoads(): void {
        if (this.privacy.loadFailed()) {
            void this.privacy.loadAsync();
        }
        if (this.cycle.failed()) {
            this.cycle.retry();
        }
    }
}
