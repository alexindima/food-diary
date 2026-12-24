import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent, FdUiInlineAlertComponent } from 'fd-ui-kit';

import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { localizedPublicPath } from '../../../../config/public-site-paths';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { PrivacyConsentFacade } from '../../../../shared/privacy/privacy-consent.facade';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { AccountDeletionOfferComponent } from '../../components/account-deletion-offer/account-deletion-offer';
import { PrivacyConsentRowComponent } from '../../components/privacy-consent-row/privacy-consent-row';
import { PrivacyMarketingSettingsComponent } from '../../components/privacy-marketing-settings/privacy-marketing-settings';

@Component({
    selector: 'fd-privacy-settings',
    imports: [
        RouterLink,
        TranslatePipe,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiInlineAlertComponent,
        FdPageContainerDirective,
        PageBodyComponent,
        PageHeaderComponent,
        AccountDeletionOfferComponent,
        PrivacyConsentRowComponent,
        PrivacyMarketingSettingsComponent,
    ],
    templateUrl: './privacy-settings.html',
    styleUrl: './privacy-settings.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrivacySettingsComponent {
    protected readonly privacy = inject(PrivacyConsentFacade);
    private readonly language = injectCurrentLanguage();
    protected readonly policyPath = computed(() => localizedPublicPath('/privacy-policy', this.language() === 'ru' ? 'ru' : 'en'));

    public constructor() {
        void this.privacy.loadAsync();
    }
}
