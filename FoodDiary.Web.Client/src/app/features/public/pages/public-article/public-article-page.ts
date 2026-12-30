import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { environment } from '../../../../../environments/environment';
import { localizedPublicPath, publicSiteLocale } from '../../../../config/public-site-paths';
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { PublicAuthDirective } from '../../lib/public-auth.directive';
import { type PublicArticleKey, publicArticles } from './public-article.config';
import { PublicArticlePreviewComponent } from './public-article-preview';
import { PublicArticleReadingComponent } from './public-article-reading';
import { RecipeCalculatorComponent } from './recipe-calculator';

@Component({
    selector: 'fd-public-article-page',
    imports: [
        PublicArticleReadingComponent,
        RecipeCalculatorComponent,
        PublicAuthDirective,
        RouterLink,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        PublicArticlePreviewComponent,
    ],
    templateUrl: './public-article-page.html',
    styleUrl: './public-article-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicArticlePageComponent {
    private readonly browser = inject(BrowserWindowService);
    private readonly url = inject(Router).url.replace(/#.*$/u, '');
    private readonly locale = publicSiteLocale(this.url);

    public readonly publicPageKey = input.required<PublicArticleKey>();
    protected readonly feedback = signal('');
    protected readonly stepsLink = `${this.url}#guide-steps`;
    protected readonly subjects = ['FIRST', 'SECOND', 'THIRD', 'FOURTH'].map(key => ({
        title: `PUBLIC_PAGES.CONTACT.SECTIONS.${key}.TITLE`,
        label: `PUBLIC_PAGES.CONTACT.SECTIONS.${key}.LABEL`,
    }));
    protected readonly supportEmail = environment.supportEmail;
    protected readonly publicPremiumPrices = { monthly: '$7.99', yearly: '$69.99' } as const;
    protected readonly article = computed(() => publicArticles[this.publicPageKey()]);
    protected readonly nextPath = computed(() => localizedPublicPath(this.article().next, this.locale));
    protected readonly comparisonRows = ['DIARY', 'RECIPES', 'GOALS', 'PHOTO', 'VOICE', 'LIMITS'];
    protected async copyEmailAsync(): Promise<void> {
        if (this.supportEmail === undefined || this.supportEmail.length === 0) {
            this.feedback.set('PUBLIC_PAGES.CONTACT.COPY_FAILED');
            return;
        }
        try {
            await this.browser.copyTextAsync(this.supportEmail);
            this.feedback.set('PUBLIC_PAGES.CONTACT.COPIED');
        } catch {
            this.feedback.set('PUBLIC_PAGES.CONTACT.COPY_FAILED');
        }
    }
}
