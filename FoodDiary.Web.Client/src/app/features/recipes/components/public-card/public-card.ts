import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { type Params, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardSurfaceDirective, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { recipeCategoryKey } from '../../../../shared/models/recipe-category';
import { type CatalogNutrition, servingNutrition } from '../../lib/catalog-nutrition';
import { portionLabel } from '../../lib/catalog-portion-label';
import { recipeIllustration } from '../../lib/recipe-illustration';
import type { PublicRecipe } from '../../models/public-recipe.data';

const PERCENT = 100;
const MIN_PROTEIN_SHARE = 20;

type PortionHint = { label: string; value?: number; tone: 'matched' | 'neutral' | 'over' };

function proteinHint(needed: number, supplied: number, energyShareIsHigher: boolean, caloriesLeft: number): PortionHint {
    const left = Number((needed - supplied).toFixed(1));
    if (left <= 0) {
        return { label: 'PUBLIC_RECIPES.CARD.PROTEIN_MET', tone: 'matched' };
    }
    // A partial serving must never display 100% while grams are still missing.
    const share = Math.floor((supplied / needed) * PERCENT);
    if (share >= MIN_PROTEIN_SHARE) {
        return { label: 'PUBLIC_RECIPES.CARD.PROTEIN_COVERAGE', value: share, tone: 'neutral' };
    }
    return energyShareIsHigher
        ? { label: 'PUBLIC_RECIPES.CARD.CALORIES_LEFT', value: caloriesLeft, tone: 'neutral' }
        : { label: 'PUBLIC_RECIPES.CARD.PROTEIN_LEFT', value: left, tone: 'neutral' };
}

function portionSummary(nutrition: CatalogNutrition | null, remaining: CatalogNutrition | null): PortionHint | null {
    if (nutrition === null || remaining === null) {
        return null;
    }
    // Keep an existing excess and compare at the same precision as the portion dialog.
    const calories = Number((remaining.calories - nutrition.calories).toFixed(1));
    const excess = [
        { label: 'PUBLIC_RECIPES.CARD.CALORIES_OVER', value: -calories },
        { label: 'PUBLIC_RECIPES.CARD.FAT_OVER', value: Number((nutrition.fat - remaining.fat).toFixed(1)) },
        { label: 'PUBLIC_RECIPES.CARD.CARBS_OVER', value: Number((nutrition.carbs - remaining.carbs).toFixed(1)) },
    ].find(item => item.value > 0);
    if (excess !== undefined) {
        return { ...excess, tone: 'over' };
    }
    if (Number(remaining.protein.toFixed(1)) > 0) {
        // For smaller contributions, highlight the budget the serving uses up fastest.
        const energyShareIsHigher = nutrition.calories * remaining.protein > nutrition.protein * remaining.calories;
        return proteinHint(remaining.protein, nutrition.protein, energyShareIsHigher, calories);
    }
    return calories === 0
        ? { label: 'PUBLIC_RECIPES.CARD.CALORIES_MET', tone: 'matched' }
        : { label: 'PUBLIC_RECIPES.CARD.CALORIES_LEFT', value: calories, tone: 'matched' };
}

@Component({
    selector: 'fd-public-recipe-card',
    imports: [FdUiCardSurfaceDirective, DecimalPipe, RouterLink, TranslatePipe, FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent],
    templateUrl: './public-card.html',
    styleUrl: './public-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicRecipeCardComponent {
    protected readonly locale = injectCurrentLanguage();

    public readonly recipe = input.required<PublicRecipe>();
    public readonly catalogState = input<{ catalogQuery: Params; catalogLocale: string }>();
    public readonly priority = input(false);
    public readonly saved = input(false);
    public readonly busy = input(false);
    public readonly remaining = input<CatalogNutrition | null>(null);
    public readonly portions = input(1);
    public readonly allowAdd = input(false);
    public readonly addDisabled = input(false);
    public readonly favoriteRequested = output();
    public readonly portionRequested = output();

    protected readonly categoryKey = computed(() => recipeCategoryKey(this.recipe().category));
    protected readonly time = computed(() => {
        const { prepTime, cookTime } = this.recipe();
        return prepTime === null && cookTime === null ? null : (prepTime ?? 0) + (cookTime ?? 0);
    });
    protected readonly nutrition = computed(() => servingNutrition(this.recipe(), this.portions()));
    // Keep a personal suggestion on this navigation only, outside URLs and shared browser history.
    protected readonly portionHint = computed(() => {
        const { id, servingRevision, recommendedPortions } = this.recipe();
        if (recommendedPortions === undefined || recommendedPortions === null || !this.allowAdd() || this.nutrition() === null) {
            return undefined;
        }
        return { recipeId: id, servingRevision, recommendedPortions };
    });
    protected readonly summary = computed(() => portionSummary(this.nutrition(), this.remaining()));
    protected readonly canAdd = computed(() => this.allowAdd() && this.nutrition() !== null);
    protected readonly showFooter = computed(() => this.canAdd() || this.summary() !== null);
    protected readonly favoriteLabel = computed(() => (this.saved() ? 'PUBLIC_RECIPES.UNSAVE' : 'PUBLIC_RECIPES.SAVE'));
    protected readonly showPortion = computed(() => (this.recipe().recommendedPortions ?? 0) > 0 || this.portions() !== 1);
    protected readonly portionText = computed(() => portionLabel(this.portions()));
    protected readonly portionKey = computed(() => {
        if (this.portions() === 1) {
            return 'PUBLIC_RECIPES.CARD.ONE';
        }
        return this.portions() > 1 ? 'PUBLIC_RECIPES.CARD.MULTIPLE' : 'PUBLIC_RECIPES.CARD.PORTION';
    });
    protected readonly missingLabel = computed(() =>
        this.recipe().totalCalories === null ? 'PUBLIC_RECIPES.NO_NUTRITION' : 'PUBLIC_RECIPES.PARTIAL_SHORT',
    );
    protected readonly placeholder = computed(() => recipeIllustration(this.recipe().category, this.recipe().id));
    protected readonly imageState = linkedSignal({
        source: () => this.recipe().imageUrl,
        computation: (): 'loading' | 'loaded' | 'error' => 'loading',
    });
    protected readonly hasImage = computed(() => Boolean(this.recipe().imageUrl?.trim()) && this.imageState() !== 'error');
    protected readonly loading = computed(() => this.hasImage() && this.imageState() === 'loading');
}
