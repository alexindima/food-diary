import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { environment } from '../../../../../environments/environment';
import { localizedPublicPath, publicSiteLocale, REFUND_POLICY_PATH } from '../../../../config/public-site-paths';
import { LegalDocumentComponent } from '../../components/legal-document/legal-document';

@Component({
    selector: 'fd-terms-of-service',
    imports: [RouterLink, TranslatePipe, LegalDocumentComponent],
    templateUrl: './terms-of-service.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TermsOfServiceComponent {
    private readonly url = inject(Router).url.replace(/#.*$/u, '');
    private readonly locale = publicSiteLocale(this.url);
    protected readonly contents = `${this.url}#document-topics`;
    protected readonly privacyPath = localizedPublicPath('/privacy-policy', this.locale);
    protected readonly refundPath = localizedPublicPath(REFUND_POLICY_PATH, this.locale);
    protected readonly supportEmail = environment.supportEmail;
    protected readonly operator = {
        name: 'DMITRII ALEKSIN',
        id: '304772173',
        address: 'Georgia, Tbilisi, Krtsanisi district, Nino and Ilia Nakashidzeebi street, N 1 (former Avlevi), flat N3, building N3',
    };
    protected readonly sections = ['ACCOUNT', 'CONTENT', 'SUBSCRIPTIONS', 'AI', 'CHATGPT', 'CHANGES', 'CONSUMER_RIGHTS'];
}
