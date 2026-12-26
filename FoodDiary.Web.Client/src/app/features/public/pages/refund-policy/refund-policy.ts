import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { localizedPublicPath, publicSiteLocale, TERMS_OF_SERVICE_PATH } from '../../../../config/public-site-paths';
import { LegalDocumentComponent } from '../../components/legal-document/legal-document';

@Component({
    selector: 'fd-refund-policy',
    imports: [RouterLink, TranslatePipe, LegalDocumentComponent],
    templateUrl: './refund-policy.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RefundPolicyComponent {
    protected readonly termsPath = localizedPublicPath(TERMS_OF_SERVICE_PATH, publicSiteLocale(inject(Router).url));
    protected readonly paddleSupportUrl = 'https://paddle.net/';
}
