import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { disabled, form, FormField, max, min, required } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FD_VALIDATION_ERRORS, type FdValidationErrors, resolveSignalFormFieldError } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { map } from 'rxjs';

import { ItemSelectDialogComponent } from '../../../../../shared/dialogs/item-select-dialog/item-select-dialog';
import type {
    ItemSelectDialogData,
    PickedFood,
} from '../../../../../shared/dialogs/item-select-dialog/item-select-dialog-lib/item-select-dialog.types';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { readRecipeCalories, recipeNutrientPerServing } from '../../../../../shared/lib/recipe-nutrition-display.utils';
import { MealSourceType } from '../../../../../shared/models/meal.data';
import { type Product, readProductNutrient } from '../../../../../shared/models/product.data';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import { MAXIMUM_CONSUMED_QUANTITY, type RecipeServings, recipeServings } from '../../../../../shared/models/semantics/meal-quantity';
import { acceptCurrentResourceResult } from '../../../../../shared/state/resource-result';
import { MEAL_MANAGE_MIN_ITEM_AMOUNT } from '../../../lib/manage/meal-manage.config';
import type { MealPickerContext } from '../../../lib/meal-picker/meal-picker-selection.facade';
import { resolveQuickProductAmount } from '../../../lib/quick/quick-meal.config';
import { scaledMealItemNutrition } from '../../../lib/quick/quick-meal-nutrition';
import {
    displayRecipeServings,
    recipeServingsFromInput,
    type ServingMassResult,
    servingUnitKey,
    UNKNOWN_SERVING_MASS,
} from '../../../lib/recipe-serving/recipe-display-amount';
import { RecipeServingWeightService } from '../../../lib/recipe-serving/recipe-serving-weight.service';
import type { MealItemFormValues } from '../meal-manage-lib/meal-manage.types';
import { MealPickerComponent } from '../meal-picker/meal-picker';

export type MealManualItemDialogData = {
    item: MealItemFormValues;
    edit?: boolean;
    picker?: MealPickerContext;
};

type SelectedMealSource =
    | { sourceType: MealSourceType.Product; product: Product; recipe: null }
    | { sourceType: MealSourceType.Recipe; product: null; recipe: Recipe };

export type MealManualItemDialogResult = SelectedMealSource & {
    additional?: MealManualItemDialogResult[];
    amount: number;
    recipeMass: ServingMassResult;
    originalRecipeServings?: RecipeServings;
};

@Component({
    selector: 'fd-meal-manual-item-dialog',
    imports: [
        FormField,
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiButtonComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiIconComponent,
        FdUiInputComponent,
        ItemSelectDialogComponent,
        MealPickerComponent,
    ],
    templateUrl: './meal-manual-item-dialog.html',
    styleUrl: './meal-manual-item-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealManualItemDialogComponent {
    private readonly data = inject<MealManualItemDialogData>(FD_UI_DIALOG_DATA);
    private readonly dialogRef = inject(FdUiDialogRef<MealManualItemDialogComponent, MealManualItemDialogResult | null>);
    private readonly recipeWeight = inject(RecipeServingWeightService);
    private readonly translateService = inject(TranslateService);
    private readonly quantityErrors: FdValidationErrors = {
        ...inject(FD_VALIDATION_ERRORS),
        max: () => ({ key: 'MEAL_MANAGE.MAX_AMOUNT_ERROR', params: { max: this.maximumAmount() } }),
    };

    protected readonly language = injectCurrentLanguage();
    protected readonly picker = this.data.picker;
    protected readonly portionCalories = computed(() => {
        const amount = this.amountModel();
        const product = this.product();
        const recipe = this.recipe();
        if (amount === null || this.amount().invalid() || this.isLoadingRecipeAmount()) {
            return null;
        }
        if (product !== null) {
            return scaledMealItemNutrition({ type: 'product', product, amount }).calories;
        }
        if (recipe === null) {
            return null;
        }
        const servings = recipeServingsFromInput(
            amount,
            this.recipeMass(),
            recipe === this.data.item.recipe ? this.data.item.originalRecipeServings : undefined,
        );
        return scaledMealItemNutrition({ type: 'recipe', recipe, amount: servings }).calories;
    });
    protected readonly titleKey =
        this.data.edit === true ? 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_TITLE' : 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_TITLE';
    protected readonly saveKey =
        this.data.edit === true ? 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_SAVE' : 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_SAVE';
    protected readonly showPicker = signal(this.data.item.product === null && this.data.item.recipe === null);
    private readonly recipeMass = signal<ServingMassResult>(this.data.item.recipeMass);
    private readonly requestedRecipe = signal<{ recipe: Recipe; servings: number } | undefined>(undefined);
    private readonly servingWeight = rxResource({
        params: this.requestedRecipe,
        stream: ({ params, abortSignal }) =>
            this.recipeWeight.loadServingMass(params.recipe).pipe(
                map(
                    acceptCurrentResourceResult({ params, abortSignal }, this.requestedRecipe, mass => {
                        this.recipeMass.set(mass);
                        if (mass.kind === 'known' && this.amountModel() === params.servings) {
                            this.amount().value.set(displayRecipeServings(recipeServings(params.servings), mass).value);
                        }
                    }),
                ),
            ),
    });
    protected readonly isLoadingRecipeAmount = this.servingWeight.isLoading;
    private readonly usesRecipeGrams = computed(() => this.recipeMass().kind === 'known');
    protected readonly amountLabel = computed(() => {
        this.language();
        if (this.recipe() !== null && !this.usesRecipeGrams()) {
            return this.translateService.instant('MEAL_MANAGE.AMOUNT_LABEL_RECIPE_SERVINGS');
        }
        const unit = this.product()?.baseUnit ?? 'G';
        return `${this.translateService.instant('MEAL_MANAGE.ADD_ITEM_ROW.AMOUNT')} (${this.translateService.instant(`PRODUCT_AMOUNT_UNITS.${unit.toUpperCase()}`)})`;
    });
    protected readonly sourceType = signal(this.data.item.sourceType);
    protected readonly product = signal<Product | null>(this.data.item.product);
    protected readonly recipe = signal<Recipe | null>(this.data.item.recipe);
    private readonly sourceTouched = signal(false);
    protected readonly amountModel = signal<number | null>(this.data.item.amount);
    protected readonly maximumAmount = computed(() =>
        this.recipe() !== null && this.usesRecipeGrams()
            ? displayRecipeServings(recipeServings(MAXIMUM_CONSUMED_QUANTITY), this.recipeMass()).value
            : MAXIMUM_CONSUMED_QUANTITY,
    );
    protected readonly pickerOptions = computed<ItemSelectDialogData>(() => {
        const recipe = this.recipe();
        const amount = this.amountModel();
        const valid = amount !== null && Number.isFinite(amount) && amount > 0 && amount <= this.maximumAmount();
        const original = recipe === this.data.item.recipe ? this.data.item.originalRecipeServings : undefined;
        return {
            initialTab: this.sourceType() === MealSourceType.Recipe ? 'Recipe' : 'Product',
            initialRecipeId: recipe?.id,
            initialProductUnit: this.product()?.baseUnit,
            initialAmount: valid ? (recipe === null ? amount : recipeServingsFromInput(amount, this.recipeMass(), original)) : undefined,
            maxAmount: MAXIMUM_CONSUMED_QUANTITY,
        };
    });
    protected readonly amount = form(this.amountModel, path => {
        disabled(path, { when: () => this.showPicker() || this.isLoadingRecipeAmount() });
        required(path);
        min(path, MEAL_MANAGE_MIN_ITEM_AMOUNT);
        max(path, () => this.maximumAmount());
    });

    protected readonly portion = computed(() => {
        const mass = this.recipeMass();
        const amount = this.amountModel();
        if (amount === null || mass.kind !== 'known' || this.showPicker() || this.recipe() === null || this.amount().invalid()) {
            return null;
        }
        const servings = amount / mass.gramsPerServing;
        return { servings, key: servingUnitKey(servings, this.language()), grams: mass.gramsPerServing };
    });

    protected readonly sourceActionLabelKey = computed(() =>
        this.sourceType() === MealSourceType.Recipe ? 'MEAL_MANAGE.MANUAL_ITEM_CHOOSE_RECIPE' : 'MEAL_MANAGE.MANUAL_ITEM_CHOOSE_PRODUCT',
    );

    protected readonly sourceTypeLabelKey = computed(() =>
        this.sourceType() === MealSourceType.Recipe ? 'MEAL_MANAGE.ITEM_TYPE_OPTIONS.Recipe' : 'MEAL_MANAGE.ITEM_TYPE_OPTIONS.Product',
    );

    protected readonly selectedItem = computed<{ source: SelectedMealSource; name: string; icon: string; meta: string } | null>(() => {
        this.language();
        const product = this.product();
        if (product !== null) {
            const calories = readProductNutrient(product, 'caloriesPerBase');
            return {
                source: { sourceType: MealSourceType.Product, product, recipe: null },
                name: product.name,
                icon: 'restaurant',
                meta: this.translateService.instant('MEAL_MANAGE.MANUAL_ITEM_PRODUCT_META', {
                    amount: product.baseAmount,
                    unit: this.translateService.instant(`PRODUCT_AMOUNT_UNITS_SHORT.${product.baseUnit.toUpperCase()}`),
                    calories: calories === null ? '—' : Math.round(calories),
                }),
            };
        }

        const recipe = this.recipe();
        if (recipe === null) {
            return null;
        }
        const calories = recipeNutrientPerServing(readRecipeCalories(recipe), recipe.servings);
        return {
            source: { sourceType: MealSourceType.Recipe, product: null, recipe },
            name: recipe.name,
            icon: 'menu_book',
            meta: this.translateService.instant('MEAL_MANAGE.MANUAL_ITEM_RECIPE_META', {
                calories: calories === null ? '—' : Math.round(calories),
            }),
        };
    });

    protected readonly amountPlaceholderKey = computed(() => {
        if (this.sourceType() !== MealSourceType.Recipe) {
            return 'MEAL_MANAGE.AMOUNT_PLACEHOLDER_PRODUCT';
        }
        return this.usesRecipeGrams() ? 'MEAL_MANAGE.AMOUNT_PLACEHOLDER_RECIPE' : 'MEAL_MANAGE.AMOUNT_PLACEHOLDER_RECIPE_SERVINGS';
    });

    protected readonly sourceError = computed(() => {
        if (!this.sourceTouched() || this.selectedItem() !== null) {
            return null;
        }

        return this.translateService.instant('MEAL_MANAGE.ITEM_SOURCE_ERROR');
    });

    protected readonly amountError = computed(() =>
        resolveSignalFormFieldError(this.amount, this.quantityErrors, this.translateService, { showOnDirty: false }),
    );

    protected readonly canSave = computed(
        () => !this.showPicker() && !this.isLoadingRecipeAmount() && this.selectedItem() !== null && !this.amount().invalid(),
    );

    protected showItemPicker(): void {
        this.showPicker.set(true);
    }

    protected cancelPicker(): void {
        if (this.selectedItem() === null) {
            this.cancel();
            return;
        }
        this.showPicker.set(false);
    }

    protected onFoodSelected(item: PickedFood): void {
        if (item.type === 'Product') {
            this.onProductSelected(item.product, item.amount);
        } else {
            this.onRecipeSelected(item.recipe, item.amount);
        }
    }

    protected onProductSelected(product: Product, amount?: number): void {
        this.showPicker.set(false);
        const current = this.product();
        this.product.set(product);
        if (current?.id === product.id && current.baseUnit === product.baseUnit) {
            if (amount !== undefined) {
                this.amount().value.set(amount);
            }
            return;
        }
        this.resetServingWeight();
        this.sourceType.set(MealSourceType.Product);
        this.recipe.set(null);
        this.amount().value.set(amount ?? resolveQuickProductAmount(product));
    }

    protected onRecipeSelected(recipe: Recipe, servings = 1): void {
        this.showPicker.set(false);
        const current = this.recipe();
        this.recipe.set(recipe);
        if (current?.id === recipe.id && current.servingRevision === recipe.servingRevision && !this.isLoadingRecipeAmount()) {
            this.amount().value.set(displayRecipeServings(recipeServings(servings), this.recipeMass()).value);
            return;
        }
        this.resetServingWeight();
        this.sourceType.set(MealSourceType.Recipe);
        this.product.set(null);
        this.amount().value.set(servings);
        this.requestedRecipe.set({ recipe, servings });
    }

    private resetServingWeight(): void {
        this.requestedRecipe.set(undefined);
        this.servingWeight.set(undefined);
        this.recipeMass.set(UNKNOWN_SERVING_MASS);
    }

    protected save(): void {
        if (this.isLoadingRecipeAmount()) {
            return;
        }
        this.sourceTouched.set(true);
        this.amount().markAsTouched();

        const selected = this.selectedItem();
        const amount = this.amountModel();
        if (selected === null || amount === null || !this.canSave()) {
            return;
        }

        const original = this.data.item;
        const unchangedRecipe =
            selected.source.recipe !== null &&
            selected.source.recipe.id === original.recipe?.id &&
            this.recipeMass() === original.recipeMass &&
            original.originalRecipeServings !== undefined;
        this.dialogRef.close({
            ...selected.source,
            amount,
            recipeMass: this.recipeMass(),
            ...(unchangedRecipe ? { originalRecipeServings: original.originalRecipeServings } : {}),
        });
    }

    protected cancel(): void {
        this.dialogRef.close(null);
    }
}
