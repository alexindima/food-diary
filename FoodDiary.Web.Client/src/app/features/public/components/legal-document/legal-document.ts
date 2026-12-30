import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { localizedPublicPath, publicSiteLocale, REFUND_POLICY_PATH, TERMS_OF_SERVICE_PATH } from '../../../../config/public-site-paths';

const documents = [
    { key: 'PRIVACY_POLICY', path: '/privacy-policy' },
    { key: 'TERMS_OF_SERVICE', path: TERMS_OF_SERVICE_PATH },
    { key: 'REFUND_POLICY', path: REFUND_POLICY_PATH },
] as const;

const topics = {
    PRIVACY_POLICY: ['privacy-2', 'privacy-7', 'privacy-8'],
    TERMS_OF_SERVICE: ['terms-ACCOUNT', 'terms-SUBSCRIPTIONS', 'terms-CHATGPT'],
    REFUND_POLICY: ['refund-request', 'refund-cancellation', 'refund-eligibility'],
};

@Component({
    selector: 'fd-legal-document',
    imports: [TranslatePipe, RouterLink, FdUiIconComponent],
    templateUrl: './legal-document.html',
    styleUrl: './legal-document.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LegalDocumentComponent {
    private readonly url = inject(Router).url.replace(/#.*$/u, '');
    protected readonly contents = `${this.url}#document-topics`;
    protected readonly pricing = localizedPublicPath('/pricing', publicSiteLocale(this.url));
    protected readonly contact = localizedPublicPath('/contact', publicSiteLocale(this.url));
    public readonly page = input.required<keyof typeof topics>();
    protected readonly links = documents.map(({ key, path }) => ({
        key,
        path: localizedPublicPath(path, publicSiteLocale(this.url)),
    }));
    // Include the document path because the site's base href points to the homepage.
    protected readonly shortcuts = computed(() =>
        topics[this.page()].map(id => ({
            href: `${this.url}#${id}`,
            label: `LEGAL_READER.TOPICS.${id.replace('-', '_').toUpperCase()}`,
        })),
    );
}
