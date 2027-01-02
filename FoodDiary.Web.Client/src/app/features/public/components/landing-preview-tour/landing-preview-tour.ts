import { ChangeDetectionStrategy, Component, computed, effect, inject, untracked } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';

import { DayNutritionSummaryComponent } from '../../../../components/shared/day-nutrition-summary/day-nutrition-summary';
import { MealsPreviewComponent } from '../../../../components/shared/meals-preview/meals-preview';
import { NutritionWeeklyTrendCardComponent } from '../../../../components/shared/nutrition-weekly-trend-card/nutrition-weekly-trend-card';
import { ProductCardComponent } from '../../../../components/shared/product-card/product-card';
import { RecipeCardComponent } from '../../../../components/shared/recipe-card/recipe-card';
import { AuthService } from '../../../../services/auth.service';
import type { Product } from '../../../../shared/models/product.data';
import type { Recipe } from '../../../../shared/models/recipe.data';
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { QuickMealService } from '../../../meals/contracts/quick-meal';
import { QuickMealDrawerComponent } from '../../../meals/contracts/quick-meal-drawer';
import type { PublicAuthMode } from '../../lib/public-auth-dialog.service';
import { PublicAuthNavigationService } from '../../lib/public-auth-navigation.service';
import { buildLandingPreviewContent } from './landing-preview-tour-data.mapper';

@Component({
    selector: 'fd-landing-preview-tour',
    imports: [
        FdUiCardSurfaceDirective,
        TranslatePipe,
        DayNutritionSummaryComponent,
        NutritionWeeklyTrendCardComponent,
        MealsPreviewComponent,
        ProductCardComponent,
        RecipeCardComponent,
        QuickMealDrawerComponent,
    ],
    templateUrl: './landing-preview-tour.html',
    styleUrl: './landing-preview-tour.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LandingPreviewTourComponent {
    private readonly authService = inject(AuthService);
    private readonly authNavigationService = inject(PublicAuthNavigationService);
    private readonly quickMealService = inject(QuickMealService);
    private readonly translateService = inject(TranslateService);
    private readonly browserWindow = inject(BrowserWindowService);

    protected readonly preview = computed(() => {
        this.translateService.currentLang();
        return buildLandingPreviewContent(key => this.translateService.instant(key));
    });

    public constructor() {
        effect(() => {
            if (this.authService.isAuthenticated()) {
                untracked(() => {
                    this.quickMealService.exitPreview();
                });
                return;
            }
            const { previewProducts, previewRecipes, previewQuickItems } = this.preview();
            untracked(() => {
                this.quickMealService.syncPreview(previewProducts, previewRecipes, previewQuickItems);
            });
        });
    }

    protected selectPreviewMeal(id: string, summary: DayNutritionSummaryComponent, block: HTMLElement): void {
        const index = this.preview().guestMealEntries.findIndex(entry => entry.meal?.id === id);
        if (index !== -1) {
            summary.seekMeal(index);
            this.scrollIntoView(block, 'nearest');
        }
    }

    protected addPreviewProduct(product: Product, draftBlock: HTMLElement): void {
        this.quickMealService.addProduct(product);
        this.scrollIntoView(draftBlock, 'center');
    }

    protected addPreviewRecipe(recipe: Recipe, draftBlock: HTMLElement): void {
        this.quickMealService.addRecipe(recipe);
        this.scrollIntoView(draftBlock, 'center');
    }

    protected async navigateToAuthAsync(mode: PublicAuthMode): Promise<void> {
        await this.authNavigationService.navigateAsync(mode);
    }

    private scrollIntoView(element: HTMLElement, block: ScrollLogicalPosition): void {
        const reducedMotionQuery = this.browserWindow.matchMedia('(prefers-reduced-motion: reduce)');
        if (reducedMotionQuery === null) {
            return;
        }
        const prefersReducedMotion = reducedMotionQuery.matches;
        const scroll = (): void => {
            element.scrollIntoView({
                behavior: prefersReducedMotion ? 'instant' : 'smooth',
                block,
                inline: 'nearest',
            });
        };

        this.browserWindow.requestAnimationFrame(scroll);
    }
}
