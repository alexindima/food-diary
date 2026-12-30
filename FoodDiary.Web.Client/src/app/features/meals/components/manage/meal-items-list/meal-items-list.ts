import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { MealSourceType } from '../../../../../shared/models/meal.data';
import { MeasurementUnit, type Product } from '../../../../../shared/models/product.data';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../../shared/models/semantics/meal-quantity';
import { MEAL_MANAGE_MIN_ITEM_AMOUNT } from '../../../lib/manage/meal-manage.config';
import { scaledMealItemNutrition } from '../../../lib/quick/quick-meal-nutrition';
import { recipeServingsFromInput } from '../../../lib/recipe-serving/recipe-display-amount';
import type { MealItemFormValues, NutritionTotals } from '../meal-manage-lib/meal-manage.types';
import { formatMealManageAmount, formatMealManageMacro } from '../meal-manage-lib/meal-manage-view.utils';

const WEIGHT_STEP = 10;
const SERVING_STEP = 0.25;
const QUANTITY_DECIMALS = 10;

export type MealItemAmountChange = { item: MealItemFormValues; amount: number };
export type MealItemsListItemState = {
    identity?: object;
    formItem: MealItemFormValues;
    amountError: string | null;
    productInvalid: boolean;
    recipeInvalid: boolean;
    sourceError: string | null;
};

@Component({
    selector: 'fd-meal-items-list',
    imports: [TranslatePipe, FdUiHintDirective, FdUiButtonComponent, FdUiFormErrorComponent, FdUiIconComponent],
    templateUrl: './meal-items-list.html',
    styleUrl: './meal-items-list.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealItemsListComponent {
    private readonly translateService = inject(TranslateService);
    private readonly activeLang = injectCurrentLanguage();

    public readonly items = input.required<readonly MealItemsListItemState[]>();
    public readonly hasExternalItems = input.required<boolean>();
    public readonly arrayError = input<string | null>(null);
    public readonly renderVersion = input<number>(0);

    public readonly editItem = output<number>();
    public readonly removeItemEvent = output<MealItemFormValues>();
    public readonly openItemSelect = output<number>();
    public readonly amountChange = output<MealItemAmountChange>();
    protected readonly minimum = MEAL_MANAGE_MIN_ITEM_AMOUNT;
    protected readonly manualItemRows = computed(() => {
        this.renderVersion();
        this.activeLang();
        return this.items().flatMap(({ formItem: item, identity, amountError }, index) => {
            const isRecipe = item.sourceType === MealSourceType.Recipe;
            const source = isRecipe ? item.recipe : item.product;
            if (source === null) {
                return [];
            }

            const amount = item.amount ?? 0;
            const fallback = isRecipe ? 'MEAL_MANAGE.ITEM_TYPE_OPTIONS.Recipe' : 'MEAL_MANAGE.ITEM_TYPE_OPTIONS.Product';
            const sourceName = source.name.trim().length > 0 ? source.name : this.translateService.instant(fallback);
            const unitLabel = this.translateService.instant(unitKey(item));
            return [
                {
                    index,
                    identity: identity ?? item,
                    formItem: item,
                    amountError,
                    ...amountSteps(item),
                    imageUrl: source.imageUrl ?? null,
                    icon: isRecipe ? 'menu_book' : 'restaurant',
                    sourceName,
                    amountLabel: formatMealManageAmount(amount, unitLabel, this.translateService),
                    ...nutritionLabels(sourceName, itemNutrition(item.product ?? source, item), this.translateService),
                },
            ];
        });
    });

    protected adjust(item: MealItemFormValues, amount: number | null): void {
        if (amount !== null) {
            this.amountChange.emit({ item, amount });
        }
    }

    protected onEditItem(index: number): void {
        this.editItem.emit(index);
    }

    protected onItemSourceClick(index: number): void {
        this.openItemSelect.emit(index);
    }
}

function nutritionLabels(
    name: string,
    totals: NutritionTotals,
    translate: TranslateService,
): Record<'caloriesLabel' | 'proteinsLabel' | 'fatsLabel' | 'carbsLabel' | 'nutritionHint', string> {
    const grams = (amount: number | null): string => formatMealManageMacro(amount, 'GENERAL.UNITS.G', translate);
    const proteinsLabel = grams(totals.proteins);
    const fatsLabel = grams(totals.fats);
    const carbsLabel = grams(totals.carbs);
    return {
        caloriesLabel: formatMealManageMacro(totals.calories, 'GENERAL.UNITS.KCAL', translate),
        proteinsLabel,
        fatsLabel,
        carbsLabel,
        nutritionHint: [
            name,
            `${translate.instant('GENERAL.NUTRIENTS.PROTEIN')} ${proteinsLabel}`,
            `${translate.instant('GENERAL.NUTRIENTS.FAT')} ${fatsLabel}`,
            `${translate.instant('GENERAL.NUTRIENTS.CARB')} ${carbsLabel}`,
        ].join(' · '),
    };
}

function unitKey(item: MealItemFormValues): string {
    if (item.product !== null) {
        return `GENERAL.UNITS.${item.product.baseUnit.toUpperCase()}`;
    }
    if (item.recipeMass.kind === 'known') {
        return 'GENERAL.UNITS.G';
    }
    return item.amount === 1 ? 'MEAL_MANAGE.AMOUNT_UNIT_SERVING' : 'MEAL_MANAGE.AMOUNT_UNIT_SERVINGS';
}

function itemNutrition(source: Product | Recipe, item: MealItemFormValues): NutritionTotals {
    const amount = item.amount ?? 0;
    if ('baseUnit' in source) {
        return scaledMealItemNutrition({ type: 'product', product: source, amount });
    }
    const servings = recipeServingsFromInput(amount, item.recipeMass, item.originalRecipeServings);
    return scaledMealItemNutrition({ type: 'recipe', recipe: source, amount: servings });
}

function amountSteps(item: MealItemFormValues): { previous: number | null; next: number | null; maximum: number } {
    const amount = item.amount ?? 0;
    const maximum =
        item.recipeMass.kind === 'known' ? MAXIMUM_CONSUMED_QUANTITY * item.recipeMass.gramsPerServing : MAXIMUM_CONSUMED_QUANTITY;
    const step =
        item.recipe !== null && item.recipeMass.kind === 'unknown'
            ? SERVING_STEP
            : item.product?.baseUnit === MeasurementUnit.PCS
              ? 1
              : WEIGHT_STEP;
    return {
        maximum,
        previous:
            amount > MEAL_MANAGE_MIN_ITEM_AMOUNT
                ? Math.max(MEAL_MANAGE_MIN_ITEM_AMOUNT, Number((amount - step).toFixed(QUANTITY_DECIMALS)))
                : null,
        next: amount < maximum ? Math.min(maximum, Number((amount + step).toFixed(QUANTITY_DECIMALS))) : null,
    };
}
