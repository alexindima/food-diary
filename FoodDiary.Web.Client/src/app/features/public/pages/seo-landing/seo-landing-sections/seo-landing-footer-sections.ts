import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { localizedPublicPath, publicSiteLocale } from '../../../../../config/public-site-paths';
import { PublicAuthDirective } from '../../../lib/public-auth.directive';
import type { SeoLandingCtaKeys, SeoLandingRelatedPage } from '../lib/seo-landing.types';

@Component({
    selector: 'fd-seo-landing-footer-sections',
    imports: [PublicAuthDirective, RouterLink, TranslatePipe, FdUiButtonComponent],
    templateUrl: './seo-landing-footer-sections.html',
    styleUrl: './seo-landing-sections.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeoLandingFooterSectionsComponent {
    private readonly router = inject(Router);

    public readonly relatedPages = input.required<readonly SeoLandingRelatedPage[]>();
    public readonly cta = input.required<SeoLandingCtaKeys>();
    protected readonly localizedRelatedPages = computed(() => {
        this.router.lastSuccessfulNavigation();
        const locale = publicSiteLocale(this.router.url);
        return this.relatedPages().map(item => ({ ...item, localizedPath: localizedPublicPath(item.path, locale) }));
    });
}
