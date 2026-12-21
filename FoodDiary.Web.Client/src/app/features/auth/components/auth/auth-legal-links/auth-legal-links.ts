import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { localizedPublicPath } from '../../../../../config/public-site-paths';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
@Component({
    selector: 'fd-auth-legal-links',
    imports: [TranslatePipe],
    templateUrl: './auth-legal-links.html',
    styleUrl: './auth-legal-links.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthLegalLinksComponent {
    private readonly language = injectCurrentLanguage();
    public readonly registration = input.required<boolean>();
    protected readonly privacyUrl = computed(() => localizedPublicPath('/privacy-policy', this.language() === 'ru' ? 'ru' : 'en'));
    protected readonly termsUrl = computed(() => localizedPublicPath('/terms-of-service', this.language() === 'ru' ? 'ru' : 'en'));
}
