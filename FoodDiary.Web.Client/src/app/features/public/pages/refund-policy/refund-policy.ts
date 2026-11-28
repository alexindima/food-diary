import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { localizedPublicPath, publicSiteLocale, TERMS_OF_SERVICE_PATH } from '../../../../config/public-site-paths';

@Component({
    selector: 'fd-refund-policy',
    imports: [RouterLink, TranslatePipe],
    templateUrl: './refund-policy.html',
    styleUrls: ['../public-article/public-article-page.scss', './refund-policy.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RefundPolicyComponent {
    protected readonly termsPath = localizedPublicPath(TERMS_OF_SERVICE_PATH, publicSiteLocale(inject(Router).url));
    protected readonly paddleSupportUrl = 'https://paddle.net/';
}
