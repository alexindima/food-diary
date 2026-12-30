import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { fdUiCoerceInputTextValue, FdUiInputComponent, type FdUiInputValue } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSelectComponent, type FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { RECIPE_MAX_INGREDIENT_AMOUNT } from '../recipe-manage-lib/recipe-manage-form.mapper';
import type { RecipeStepCardState, RecipeStepFieldBlur, RecipeStepIngredientState } from '../recipe-step-card/recipe-step-card';

@Component({
    selector: 'fd-recipe-ingredients',
    imports: [
        TranslatePipe,
        FdUiIconComponent,
        LocalizedNumberPipe,
        FdUiHintDirective,
        FdUiInputComponent,
        FdUiSelectComponent,
        FdUiButtonComponent,
    ],
    templateUrl: './recipe-ingredients.html',
    styleUrl: './recipe-ingredients.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeIngredientsComponent {
    private readonly translateService = inject(TranslateService);
    protected readonly currentLanguage = injectCurrentLanguage();
    protected readonly ingredientAmountMaximum = RECIPE_MAX_INGREDIENT_AMOUNT;
    public readonly step = input.required<RecipeStepCardState>();
    public readonly fieldBlur = output<RecipeStepFieldBlur>();
    public readonly removeIngredient = output<number>();
    public readonly selectProduct = output<RecipeIngredientSelectEvent>();
    public readonly ingredientTextChange = output<{ ingredientIndex: number; field: 'textName' | 'amountText'; value: string }>();
    public readonly ingredientAmountChange = output<{ ingredientIndex: number; amount: number | null }>();

    protected readonly ingredientTypeOptions = computed<Array<FdUiSelectOption<string>>>(() => {
        this.currentLanguage();
        return [
            { value: 'Product', label: this.translateService.instant('MEAL_MANAGE.ITEM_TYPE_OPTIONS.Product') },
            { value: 'Recipe', label: this.translateService.instant('MEAL_MANAGE.ITEM_TYPE_OPTIONS.Recipe') },
            { value: 'Text', label: this.translateService.instant('RECIPE_MANAGE.TEXT_INGREDIENT') },
        ];
    });
    protected readonly ingredientsCount = computed(() => this.step().ingredients.length);
    protected readonly ingredientRows = computed<RecipeIngredientRowView[]>(() => {
        this.currentLanguage();

        return this.step().ingredients.map((ingredient, index) => {
            const food = ingredient.food;
            const nestedRecipeId = ingredient.nestedRecipeId;
            const isRecipe = (nestedRecipeId?.length ?? 0) > 0;
            const selected = isRecipe || food !== null;
            const unitKey = this.getIngredientUnitKey(ingredient, isRecipe);

            return {
                index,
                key: ingredient.key ?? ingredient,
                ingredient,
                selected,
                prefixIcon: isRecipe ? 'menu_book' : food !== null ? 'restaurant' : 'search',
                amountLabel: this.translateService.instant('RECIPE_MANAGE.INGREDIENT_AMOUNT'),
                amountUnit: unitKey === null ? undefined : this.translateService.instant(unitKey),
                itemType: typeof ingredient.textName === 'string' ? 'Text' : isRecipe ? 'Recipe' : 'Product',
            };
        });
    });

    private getIngredientUnitKey(ingredient: RecipeStepIngredientState, isRecipe: boolean): string | null {
        if (isRecipe) {
            return 'RECIPE_MANAGE.STEP_SERVINGS_UNIT';
        }
        const unit = ingredient.food?.baseUnit;
        return unit === undefined ? null : `PRODUCT_AMOUNT_UNITS_SHORT.${unit}`;
    }

    protected onProductSelectClick(ingredientIndex: number, itemType: RecipeIngredientItemType): void {
        this.selectProduct.emit({ ingredientIndex, itemType });
    }

    protected onIngredientTypeChange(ingredientIndex: number, itemType: string, control: FdUiSelectComponent<string>): void {
        const nextType = itemType === 'Text' ? 'Text' : itemType === 'Recipe' ? 'Recipe' : 'Product';
        const committedType = this.ingredientRows().find(row => row.index === ingredientIndex)?.itemType;
        if (committedType === undefined || nextType === committedType) {
            return;
        }

        // The picker commits the new kind only after an ingredient is selected.
        control.value.set(committedType);
        this.selectProduct.emit({ ingredientIndex, itemType: nextType });
    }

    protected onRemoveIngredient(ingredientIndex: number): void {
        this.removeIngredient.emit(ingredientIndex);
    }

    protected onIngredientTextInput(ingredientIndex: number, field: 'textName' | 'amountText', value: FdUiInputValue): void {
        this.ingredientTextChange.emit({ ingredientIndex, field, value: fdUiCoerceInputTextValue(value) });
    }

    protected onIngredientAmountInput(ingredientIndex: number, value: FdUiInputValue): void {
        if (ingredientIndex < 0 || ingredientIndex >= this.ingredientsCount()) {
            return;
        }

        const trimmedValue = fdUiCoerceInputTextValue(value).trim();
        const parsedValue = trimmedValue.length === 0 ? null : Number(trimmedValue);
        this.ingredientAmountChange.emit({
            ingredientIndex,
            amount: parsedValue !== null && Number.isFinite(parsedValue) ? parsedValue : null,
        });
    }
}
type RecipeIngredientRowView = {
    key: object;
    selected: boolean;
    index: number;
    prefixIcon: 'menu_book' | 'restaurant' | 'search';
    amountLabel: string;
    amountUnit: string | undefined;
    itemType: RecipeIngredientItemType;
    ingredient: RecipeStepIngredientState;
};

export type RecipeIngredientItemType = 'Product' | 'Recipe' | 'Text';

export type RecipeIngredientSelectEvent = {
    ingredientIndex: number;
    itemType: RecipeIngredientItemType;
};
