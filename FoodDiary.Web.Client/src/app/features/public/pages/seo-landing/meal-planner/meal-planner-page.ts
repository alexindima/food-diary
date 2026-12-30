import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { localizedPublicPath, publicSiteLocale } from '../../../../../config/public-site-paths';
import { PublicAuthDirective } from '../../../lib/public-auth.directive';
import { buildSeoLandingViewModel, resolveSeoLandingPageData } from '../lib/seo-landing.mapper';
import { ProductScreenComponent } from '../product-screen/product-screen';
import { MealPlannerDemoComponent } from './meal-planner-demo';

@Component({
    selector: 'fd-meal-planner-page',
    imports: [
        PublicAuthDirective,
        RouterLink,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        MealPlannerDemoComponent,
        ProductScreenComponent,
    ],
    templateUrl: './meal-planner-page.html',
    styleUrl: './meal-planner-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPlannerPageComponent {
    private readonly locale = publicSiteLocale(inject(Router).url);
    public readonly seoPage = input.required({ transform: resolveSeoLandingPageData });
    protected readonly faq = computed(() => buildSeoLandingViewModel(this.seoPage()).faq.items);
    protected readonly relatedPages = computed(() =>
        this.seoPage().relatedPages.map(page => ({
            path: localizedPublicPath(page.path, this.locale),
            label: page.labelKey,
        })),
    );
}
