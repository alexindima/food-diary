import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { translate, TranslatePipe } from '@ngx-translate/core';

import { environment } from '../../../../../environments/environment';
import { LegalDocumentComponent } from '../../components/legal-document/legal-document';

@Component({
    selector: 'fd-privacy-policy',
    imports: [TranslatePipe, LegalDocumentComponent],
    templateUrl: './privacy-policy.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrivacyPolicyComponent {
    protected readonly contents = `${inject(Router).url.replace(/#.*$/u, '')}#document-topics`;
    private readonly jumpSections = new Set(['privacy-2', 'privacy-4', 'privacy-7', 'privacy-8']);
    // Keep the published policy text intact and let Angular sanitize each translated section.
    private readonly content = translate('PRIVACY_POLICY.CONTENT');
    protected readonly sections = computed(() => {
        const content: unknown = this.content();
        return typeof content === 'string'
            ? content.split(/(?=<h2>)/u).map((html, index) => {
                  const id = `privacy-${index + 1}`;
                  return { id, html, backLink: this.jumpSections.has(id) };
              })
            : [];
    });
    protected readonly supportEmail = environment.supportEmail;
}
