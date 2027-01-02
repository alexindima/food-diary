import { HttpStatusCode } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { finalize, firstValueFrom, map, type Observable, Subject } from 'rxjs';

import {
    ConfirmDeleteDialogComponent,
    type ConfirmDeleteDialogData,
} from '../../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import { ItemSelectDialogComponent } from '../../../shared/dialogs/item-select-dialog/item-select-dialog';
import type {
    ItemSelectDialogData,
    ItemSelection,
    ItemSelectResult,
} from '../../../shared/dialogs/item-select-dialog/item-select-dialog-lib/item-select-dialog.types';
import { type LiteralMessage, translatedMessage } from '../../../shared/i18n/translated-message';
import { NUTRIENT_ROUNDING_FACTOR } from '../../../shared/lib/nutrition.constants';
import { nutritionConflictKey } from '../../../shared/lib/nutrition-conflict';
import { scaleNutrientInput } from '../../../shared/lib/nutrition-form.utils';
import { getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import { UserFacade } from '../../../shared/lib/user.facade';
import type { Recipe, RecipeDto } from '../../../shared/models/recipe.data';
import type { RecipeId } from '../../../shared/models/semantics/entity-id';
import { afterOwnedDialogClosed } from '../../../shared/ui/after-owned-dialog-closed';
import { RecipeService } from '../api/recipe.service';
import type { IngredientFormValues, NutritionScaleMode, StepFormValues } from '../components/manage/recipe-manage-lib/recipe-manage.types';
import {
    type RecipeLanguageChoice,
    RecipeLanguageDialogComponent,
    type RecipeLanguageDialogData,
} from '../dialogs/recipe-language-dialog/recipe-language-dialog';
import { parseRecipeAmount } from './recipe-amount';
import { normalizeRecipeLanguage } from './recipe-language.utils';
import { RecipeNavigationService } from './recipe-navigation.service';
import { RecipePublicationService } from './recipe-publication.service';

export type RecipeNutritionSummary = {
    calories: number;
    proteins: number;
    fats: number;
    carbs: number;
    fiber: number;
    alcohol: number;
};

export type RecipeIngredientSelectionTarget = {
    patchValue: (value: Partial<IngredientFormValues>) => void;
};

export type RecipeStepsNutritionState = readonly StepFormValues[];

export function ingredientPickerDefaults(previous: IngredientFormValues | undefined): ItemSelectDialogData {
    if (previous === undefined) {
        return {};
    }
    const name = previous.textName?.trim();
    const parsed = parseRecipeAmount(previous.amountText ?? '');
    return {
        lockInitialTab: name !== undefined,
        initialQuery: name,
        initialAmount: parsed?.amount ?? previous.amount ?? undefined,
        requiredUnit: parsed?.unit,
        initialProductUnit: previous.food?.baseUnit,
        initialRecipeId: previous.nestedRecipeId ?? undefined,
    };
}

function recipeSelectionAmount(previous?: IngredientFormValues): number | null {
    return previous !== undefined && previous.nestedRecipeId !== null ? previous.amount : 1;
}

function productSelectionAmount(product: NonNullable<IngredientFormValues['food']>, previous?: IngredientFormValues): number | null {
    if (previous === undefined) {
        return product.defaultPortionAmount;
    }
    if (previous.food !== null) {
        return previous.food.baseUnit === product.baseUnit ? previous.amount : null;
    }
    if (previous.nestedRecipeId !== null) {
        return null;
    }
    const text = previous.amountText?.trim() ?? '';
    if (text === '') {
        return product.defaultPortionAmount;
    }
    const parsed = parseRecipeAmount(text);
    return parsed?.unit === product.baseUnit ? parsed.amount : null;
}

@Injectable()
export class RecipeManageFacade {
    private readonly publication = inject(RecipePublicationService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly recipeService = inject(RecipeService);
    private readonly translateService = inject(TranslateService);
    private readonly navigationService = inject(RecipeNavigationService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly dialogRef = inject(FdUiDialogRef<unknown, Recipe | null>, { optional: true });
    private readonly userFacade = inject(UserFacade);

    private readonly committed = new Subject<void>();
    public readonly committed$ = this.committed.asObservable();
    public readonly preferredLanguage = computed(() => normalizeRecipeLanguage(this.userFacade.user()?.language));
    public async preparePublicationAsync(
        data: RecipeDto,
        isCurrent: () => boolean,
        cancelLookup: Observable<unknown>,
    ): Promise<RecipeDto | null> {
        return this.publication.prepareAsync(data, isCurrent, cancelLookup);
    }
    public async confirmRecipeLanguageAsync(detected: string, selected: string): Promise<RecipeLanguageChoice | undefined> {
        const dialog = this.dialogService.open<RecipeLanguageDialogComponent, RecipeLanguageDialogData, RecipeLanguageChoice>(
            RecipeLanguageDialogComponent,
            { size: 'md', data: { detected, selected } },
        );
        return firstValueFrom(afterOwnedDialogClosed(dialog, this.destroyRef), { defaultValue: undefined });
    }
    private readonly errorMessage = signal<string | LiteralMessage | null>(null);
    public readonly globalError = translatedMessage(this.translateService, this.errorMessage);
    public readonly isSubmitting = signal(false);

    public openItemSelectionDialog(options: ItemSelectDialogData): Observable<ItemSelectResult | null> {
        const dialog = this.dialogService.open<ItemSelectDialogComponent, ItemSelectDialogData, ItemSelectResult | null>(
            ItemSelectDialogComponent,
            { size: 'lg', data: { allowText: true, ...options } },
        );
        let closed = false;
        return dialog.afterClosed().pipe(
            map(selection => {
                closed = true;
                return selection ?? null;
            }),
            finalize(() => {
                if (!closed) {
                    dialog.close(null);
                }
            }),
        );
    }

    public applyItemSelection(foodGroup: RecipeIngredientSelectionTarget, selection: ItemSelection, previous?: IngredientFormValues): void {
        if (selection.type === 'Text') {
            foodGroup.patchValue({
                textName: selection.name,
                amountText: null,
                linkedFrom: undefined,
                foodName: selection.name,
                food: null,
                productId: null,
                nestedRecipe: null,
                nestedRecipeId: null,
                nestedRecipeName: null,
                amount: null,
            });
            return;
        }
        if (selection.type === 'Product') {
            const food = selection.product;
            foodGroup.patchValue({
                textName: null,
                amountText: null,
                linkedFrom:
                    typeof previous?.textName === 'string'
                        ? { name: previous.textName, amountText: previous.amountText ?? null }
                        : previous?.linkedFrom,
                food,
                productId: food.id,
                foodName: food.name,
                nestedRecipe: null,
                nestedRecipeId: null,
                nestedRecipeName: null,
                amount: selection.amount ?? productSelectionAmount(food, previous),
            });
            return;
        }

        const recipe = selection.recipe;
        foodGroup.patchValue({
            textName: null,
            amountText: null,
            linkedFrom: undefined,
            food: null,
            productId: null,
            foodName: recipe.name,
            nestedRecipe: recipe,
            nestedRecipeId: recipe.id,
            nestedRecipeName: recipe.name,
            amount: selection.amount ?? recipeSelectionAmount(previous),
        });
    }

    public getSummaryFromRecipe(recipeData: Recipe | null, fallback: RecipeNutritionSummary): RecipeNutritionSummary {
        if (recipeData === null) {
            return {
                calories: 0,
                proteins: 0,
                fats: 0,
                carbs: 0,
                fiber: 0,
                alcohol: 0,
            };
        }

        return {
            calories: recipeData.totalCalories ?? fallback.calories,
            proteins: recipeData.totalProteins ?? fallback.proteins,
            fats: recipeData.totalFats ?? fallback.fats,
            carbs: recipeData.totalCarbs ?? fallback.carbs,
            fiber: recipeData.totalFiber ?? fallback.fiber,
            alcohol: recipeData.totalAlcohol ?? fallback.alcohol,
        };
    }

    public calculateAutoSummary(stepsArray: RecipeStepsNutritionState): RecipeNutritionSummary {
        if (stepsArray.length === 0) {
            return {
                calories: 0,
                proteins: 0,
                fats: 0,
                carbs: 0,
                fiber: 0,
                alcohol: 0,
            };
        }

        let calories = 0;
        let proteins = 0;
        let fats = 0;
        let carbs = 0;
        let fiber = 0;
        let alcohol = 0;

        const addNutrition = (summary: RecipeNutritionSummary): void => {
            calories += summary.calories;
            proteins += summary.proteins;
            fats += summary.fats;
            carbs += summary.carbs;
            fiber += summary.fiber;
            alcohol += summary.alcohol;
        };

        stepsArray.forEach(step => {
            step.ingredients.forEach(ingredient => {
                const food = ingredient.food;
                const nestedRecipe = ingredient.nestedRecipe;
                const amount = ingredient.amount;

                if (amount === null || amount <= 0) {
                    return;
                }

                if (nestedRecipe !== null) {
                    addNutrition(this.calculateNestedRecipeSummary(nestedRecipe, amount));
                    return;
                }

                if (food !== null && food.baseAmount > 0) {
                    addNutrition(this.calculateProductSummary(food, amount));
                }
            });
        });

        return {
            calories: this.roundNutrient(calories),
            proteins: this.roundNutrient(proteins),
            fats: this.roundNutrient(fats),
            carbs: this.roundNutrient(carbs),
            fiber: this.roundNutrient(fiber),
            alcohol: this.roundNutrient(alcohol),
        };
    }

    private calculateNestedRecipeSummary(recipe: Recipe, amount: number): RecipeNutritionSummary {
        const servings = this.normalizeServings(recipe.servings);
        const multiplier = amount / servings;

        return {
            calories: (recipe.totalCalories ?? 0) * multiplier,
            proteins: (recipe.totalProteins ?? 0) * multiplier,
            fats: (recipe.totalFats ?? 0) * multiplier,
            carbs: (recipe.totalCarbs ?? 0) * multiplier,
            fiber: (recipe.totalFiber ?? 0) * multiplier,
            alcohol: (recipe.totalAlcohol ?? 0) * multiplier,
        };
    }

    private calculateProductSummary(food: NonNullable<IngredientFormValues['food']>, amount: number): RecipeNutritionSummary {
        const multiplier = amount / food.baseAmount;

        return {
            calories: food.caloriesPerBase * multiplier,
            proteins: food.proteinsPerBase * multiplier,
            fats: food.fatsPerBase * multiplier,
            carbs: food.carbsPerBase * multiplier,
            fiber: food.fiberPerBase * multiplier,
            alcohol: food.alcoholPerBase * multiplier,
        };
    }

    public fromRecipeTotal(value: number | null | undefined, scaleMode: NutritionScaleMode, servings: number): number {
        const normalized = value ?? 0;
        if (!Number.isFinite(normalized)) {
            return 0;
        }

        if (scaleMode === 'recipe') {
            return normalized;
        }

        return scaleNutrientInput(normalized, 1 / this.normalizeServings(servings));
    }

    public toRecipeTotal(value: number | null | undefined, scaleMode: NutritionScaleMode, servings: number): number {
        const normalized = value ?? 0;
        if (!Number.isFinite(normalized)) {
            return 0;
        }

        if (scaleMode === 'recipe') {
            return normalized;
        }

        return this.roundNutrient(normalized * this.normalizeServings(servings));
    }

    public roundNutritionValue(value: number): number {
        return this.roundNutrient(value);
    }

    public addRecipe(recipeData: RecipeDto, key?: string): void {
        if (this.isSubmitting()) {
            return;
        }

        this.isSubmitting.set(true);
        const request = key === undefined ? this.recipeService.create(recipeData) : this.recipeService.create(recipeData, key);
        request
            .pipe(
                finalize(() => {
                    this.isSubmitting.set(false);
                }),
            )
            .subscribe({
                next: recipe => void this.handleSubmitResponseAsync(recipe),
                error: (error: unknown) => {
                    this.handleSubmitError(error);
                },
            });
    }

    public updateRecipe(id: RecipeId, recipeData: RecipeDto, expectedRevision: string | null | undefined): void {
        if (this.isSubmitting()) {
            return;
        }

        if (expectedRevision === undefined || expectedRevision === null || expectedRevision.length === 0) {
            this.setGlobalError('FORM_ERRORS.EDIT_CONFLICT');
            return;
        }
        this.isSubmitting.set(true);
        this.recipeService
            .update(id, recipeData, expectedRevision)
            .pipe(
                finalize(() => {
                    this.isSubmitting.set(false);
                }),
            )
            .subscribe({
                next: recipe => void this.handleSubmitResponseAsync(recipe),
                error: (error: unknown) => {
                    this.handleSubmitError(error);
                },
            });
    }

    public async cancelManageAsync(): Promise<void> {
        if (this.dialogRef !== null) {
            this.dialogRef.close(null);
            return;
        }

        await this.navigationService.navigateToRecipeListAsync();
    }

    public async confirmDiscardChangesAsync(data: ConfirmDeleteDialogData): Promise<boolean> {
        const dialog = this.dialogService.open<ConfirmDeleteDialogComponent, ConfirmDeleteDialogData, boolean>(
            ConfirmDeleteDialogComponent,
            {
                preset: 'confirm',
                data,
            },
        );
        const confirmed = await firstValueFrom(afterOwnedDialogClosed(dialog, this.destroyRef), { defaultValue: false });

        return !this.destroyRef.destroyed && confirmed === true;
    }

    public clearGlobalError(): void {
        this.errorMessage.set(null);
    }

    public setGlobalError(key: string): void {
        this.errorMessage.set(key);
    }

    private async handleSubmitResponseAsync(response: Recipe): Promise<void> {
        if (this.destroyRef.destroyed) {
            return;
        }

        this.clearGlobalError();
        this.committed.next();
        if (this.dialogRef !== null) {
            this.dialogRef.close(response);
            return;
        }

        await this.navigationService.navigateToRecipeListAsync();
    }

    private handleSubmitError(error?: unknown): void {
        if (getRecordProperty(error, 'status') === 0) {
            this.setGlobalError('FORM_ERRORS.SAVE_CONNECTION');
            return;
        }
        const responseBody = getRecordProperty(error, 'error');
        const code = getStringProperty(responseBody, 'error');
        const key = code === 'Recipe.Changed' ? 'FORM_ERRORS.EDIT_CONFLICT' : nutritionConflictKey(code);
        if (key !== undefined && getRecordProperty(error, 'status') === HttpStatusCode.Conflict) {
            this.setGlobalError(key);
            return;
        }
        if (code === 'Recipe.PublicationImageRequiresPrivateUpload') {
            this.setGlobalError('RECIPE_PUBLICATION.REPLACE_IMAGE');
            return;
        }
        const text = getStringProperty(responseBody, 'message');
        this.errorMessage.set(text === undefined ? 'FORM_ERRORS.UNKNOWN' : { text });
    }

    private roundNutrient(value: number): number {
        return Math.round(value * NUTRIENT_ROUNDING_FACTOR) / NUTRIENT_ROUNDING_FACTOR;
    }

    private normalizeServings(servings: number): number {
        return Number.isFinite(servings) && servings > 0 ? servings : 1;
    }
}
