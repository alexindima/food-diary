import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { PublicAuthDirective } from '../../../lib/public-auth.directive';
import { DayActions } from '../examples/day-actions';
import { TopicExampleComponent } from '../examples/topic-example';
import { buildSeoLandingViewModel, resolveSeoLandingPageData } from '../lib/seo-landing.mapper';
import { MealPlannerDemoComponent } from '../meal-planner/meal-planner-demo';
import { ProductScreenComponent } from '../product-screen/product-screen';
import { SeoLandingContentSectionsComponent } from '../seo-landing-sections/seo-landing-content-sections';
import { SeoLandingFooterSectionsComponent } from '../seo-landing-sections/seo-landing-footer-sections';

@Component({
    selector: 'fd-seo-landing-page',
    imports: [
        PublicAuthDirective,
        TranslatePipe,
        FdUiButtonComponent,
        TopicExampleComponent,
        ProductScreenComponent,
        MealPlannerDemoComponent,
        SeoLandingContentSectionsComponent,
        SeoLandingFooterSectionsComponent,
    ],
    templateUrl: './seo-landing-page.html',
    styleUrl: './seo-landing-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeoLandingPageComponent {
    public readonly seoPage = input.required({ transform: resolveSeoLandingPageData });
    protected readonly viewModel = computed(() => buildSeoLandingViewModel(this.seoPage()));
    protected readonly actions = new DayActions();
    protected readonly action = computed(() =>
        this.actions.withSnack() ? 'SEO_PAGE.REMOVE_SNACK' : this.viewModel().hero.secondaryActionKey,
    );

    protected showExample(element: HTMLElement): void {
        const key = this.viewModel().baseKey;
        if (key === 'MEAL_TRACKER_PAGE') {
            this.actions.withSnack.update(active => !active);
        } else if (key === 'NUTRITION_DIARY_PAGE') {
            this.actions.toggleMeal('SEO_PAGE.LUNCH');
        }
        const target =
            element.querySelector<HTMLElement>(
                'input:enabled, [data-example-action] button:enabled, [role="radio"][aria-checked="true"], button[aria-pressed="true"]',
            ) ?? element.querySelector<HTMLElement>('button:enabled');
        (target ?? element).focus({ preventScroll: true });
        element.scrollIntoView({ block: 'center' });
    }
}
