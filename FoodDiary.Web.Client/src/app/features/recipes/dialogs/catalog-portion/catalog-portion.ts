import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { MEAL_TYPE_OPTIONS, type MealTypeOption } from '../../../../shared/lib/meal-type.util';
import { type CatalogNutrition, servingNutrition } from '../../lib/catalog-nutrition';
import { portionLabel } from '../../lib/catalog-portion-label';
import { recipeImages } from '../../lib/public-recipe.utils';
import type { PublicRecipe } from '../../models/public-recipe.data';

export type CatalogPortionSelection = { portions: number; mealType: MealTypeOption };
export type CatalogPortionData = CatalogPortionSelection & { recipe: PublicRecipe; remaining: CatalogNutrition | null };

const MAX_SERVINGS = 100;
const PORTION_STEP = 0.25;
const INGREDIENT_LIMIT = 4;
const REASONS = new Map([
    ['protein', 'PUBLIC_RECIPES.PORTION.REASON.PROTEIN'],
    ['minimum', 'PUBLIC_RECIPES.PORTION.REASON.MINIMUM'],
    ['snack', 'PUBLIC_RECIPES.PORTION.REASON.SNACK'],
    ['calories', 'PUBLIC_RECIPES.PORTION.REASON.CALORIES'],
    ['macros', 'PUBLIC_RECIPES.PORTION.REASON.MACROS'],
    ['standard', 'PUBLIC_RECIPES.PORTION.REASON.STANDARD'],
    ['energy', 'PUBLIC_RECIPES.PORTION.REASON.ENERGY'],
]);
const MACROS = [
    { key: 'protein', label: 'GENERAL.NUTRIENTS.PROTEIN' },
    { key: 'fat', label: 'GENERAL.NUTRIENTS.FAT' },
    { key: 'carbs', label: 'GENERAL.NUTRIENTS.CARB' },
] as const;

@Component({
    selector: 'fd-catalog-portion',
    imports: [
        TranslatePipe,
        LocalizedNumberPipe,
        NgOptimizedImage,
        FdUiButtonComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiSelectComponent,
    ],
    templateUrl: './catalog-portion.html',
    styleUrl: './catalog-portion.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogPortionComponent {
    protected readonly data = inject<CatalogPortionData>(FD_UI_DIALOG_DATA);
    protected readonly ref = inject<FdUiDialogRef<CatalogPortionComponent, CatalogPortionSelection>>(FdUiDialogRef);
    private readonly translate = inject(TranslateService);
    protected readonly language = injectCurrentLanguage();
    protected readonly mealType = signal(this.data.mealType);
    protected readonly mealTypes = computed(() => {
        this.language();
        return MEAL_TYPE_OPTIONS.map(value => ({ value, label: this.translate.instant(`MEAL_TYPES.${value}`) }));
    });
    private readonly recipe = this.data.recipe;
    protected readonly image = signal(recipeImages(this.recipe)[0] ?? null);
    protected readonly minutes = (this.recipe.prepTime ?? 0) + (this.recipe.cookTime ?? 0);
    protected readonly ingredients = [
        ...new Set(
            this.recipe.steps
                .flatMap(step => step.ingredients.filter(item => item.isAvailable).map(item => item.name?.trim()))
                .filter(Boolean),
        ),
    ]
        .slice(0, INGREDIENT_LIMIT)
        .join(', ');
    protected readonly step = PORTION_STEP;
    protected readonly max = MAX_SERVINGS;
    private readonly recommendation = computed(() => {
        if (this.recipe.recommendedPortions === null || this.recipe.recommendedPortions === undefined) {
            return null;
        }
        const alternate = (this.mealType() === 'SNACK') !== (this.data.mealType === 'SNACK');
        const portions = alternate ? this.recipe.alternatePortions : this.recipe.recommendedPortions;
        if (portions === null || portions === undefined || !Number.isFinite(portions) || portions < PORTION_STEP) {
            return { portions: null, reason: 'PUBLIC_RECIPES.PORTION.NO_MATCH' };
        }
        const reason = alternate ? this.recipe.alternateReason : this.recipe.portionReason;
        return { portions, reason: REASONS.get(reason ?? '') };
    });
    protected readonly manualPortions = signal<number | null>(null);
    protected readonly portions = computed(() => this.manualPortions() ?? this.recommendation()?.portions ?? this.data.portions);
    protected readonly countLabel = computed(() => portionLabel(this.portions()));
    protected readonly resetLabel = computed(() => {
        const suggested = this.recommendation()?.portions;
        return suggested !== null && suggested !== undefined && this.manualPortions() !== null ? portionLabel(suggested) : null;
    });
    protected readonly reason = computed(() => (this.resetLabel() === null ? (this.recommendation()?.reason ?? '') : ''));
    protected readonly macros = MACROS;
    protected readonly nutrition = computed(() => servingNutrition(this.recipe, this.portions()));
    protected readonly after = computed(() => {
        const serving = this.nutrition();
        const remaining = this.data.remaining;
        if (serving === null || remaining === null) {
            return null;
        }
        return {
            calories: balance(remaining.calories, serving.calories),
            macros: MACROS.map(({ label, key }) => ({ label, ...balance(remaining[key], serving[key]) })),
        };
    });

    protected adjust(delta: number): void {
        this.manualPortions.set(Math.max(PORTION_STEP, Math.min(this.portions() + delta, MAX_SERVINGS)));
    }
}

function balance(remaining: number, serving: number): { value: number; over: boolean } {
    // Compare at the precision shown in the dialog so rounding cannot report an excess of zero.
    const difference = Number((remaining - serving).toFixed(1));
    return { value: Math.abs(difference), over: difference < 0 };
}
