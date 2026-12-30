import { type DestroyRef, inject, Service } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize, firstValueFrom, forkJoin, map, type Observable, of } from 'rxjs';

import type { ConfirmDeleteDialogData } from '../../../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import { NavigationService } from '../../../../services/navigation.service';
import { isIncludedMealAiItem } from '../../../../shared/lib/meal-ai-item.utils';
import { calculateCalorieMismatchWarning, roundNutrient } from '../../../../shared/lib/nutrition-form.utils';
import type { ImageSelection } from '../../../../shared/models/image-upload.data';
import { imageSelection } from '../../../../shared/models/image-upload.data';
import {
    type Meal,
    type MealAiSessionManageDto,
    type MealItem,
    type MealManageDto,
    MealSourceType,
} from '../../../../shared/models/meal.data';
import type { Product } from '../../../../shared/models/product.data';
import type { Recipe } from '../../../../shared/models/recipe.data';
import type { RecipeServings } from '../../../../shared/models/semantics/meal-quantity';
import { MEAL_FEEDBACK_TOAST_KEY } from '../../../../shared/notifications/meal-feedback.config';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { EditorDialogsService } from '../../../../shared/ui/editor-dialogs.service';
import { MealService } from '../../api/meal.service';
import type {
    CalorieMismatchWarning,
    CommittedMealItemFormValues,
    MealFormValues,
    MealItemFormValues,
    MealNutritionSummaryState,
    NutritionTotals,
} from '../../components/manage/meal-manage-lib/meal-manage.types';
import { createMealItemValue } from '../../components/manage/meal-manage-lib/meal-manage-form.mapper';
import type { MealPhotoRecognitionDialogComponent } from '../../dialogs/photo-recognition-dialog/meal-photo-recognition-dialog';
import { scaledMealItemNutrition } from '../quick/quick-meal-nutrition';
import { displayRecipeServings, recipeServingsFromInput, type ServingMassResult } from '../recipe-serving/recipe-display-amount';
import { RecipeServingWeightService } from '../recipe-serving/recipe-serving-weight.service';

const NUTRIENTS = ['calories', 'proteins', 'fats', 'carbs', 'fiber', 'alcohol'] as const;

function roundedAmount(value: number | null): number | null {
    return value === null ? null : roundNutrient(value);
}

function manualAmount(value: number | string | null): number | null {
    if (typeof value === 'string' && value.trim() === '') {
        return null;
    }
    const amount = typeof value === 'string' ? Number(value.trim().replace(',', '.')) : value;
    return amount !== null && Number.isFinite(amount) && amount >= 0 ? amount : null;
}

@Service()
export class MealManageFacade {
    private readonly mealService = inject(MealService);
    private readonly editorDialogs = inject(EditorDialogsService);
    private readonly navigationService = inject(NavigationService);
    private readonly fdDialogService = inject(FdUiDialogService);
    private readonly recipeWeight = inject(RecipeServingWeightService);
    private readonly translateService = inject(TranslateService);
    private readonly toastService = inject(FdUiToastService);
    private readonly invalidation = inject(NutritionDataInvalidationService);

    public async confirmDiscardChangesAsync(data: ConfirmDeleteDialogData): Promise<boolean> {
        return this.editorDialogs.confirmDiscardChangesAsync(data);
    }

    public ensurePremiumAccess(): boolean {
        return this.editorDialogs.ensurePremiumAccess();
    }

    public async submitMealAsync(meal: Meal | null, mealData: MealManageDto, idempotencyKey?: string): Promise<Meal> {
        const savedMeal = await (meal !== null
            ? firstValueFrom(this.mealService.update(meal.id, mealData, meal.revision))
            : firstValueFrom(this.mealService.create(mealData, idempotencyKey)));
        this.invalidation.reportMealMutation();
        return savedMeal;
    }

    public async showSuccessToastAndRedirectAsync(isEdit: boolean, changedDay?: Date): Promise<boolean> {
        this.toastService.success(this.translateService.instant(isEdit ? 'MEAL_MANAGE.EDIT_SUCCESS' : 'MEAL_MANAGE.CREATE_SUCCESS'), {
            key: MEAL_FEEDBACK_TOAST_KEY,
        });
        return this.navigationService.navigateToMealListAsync(undefined, changedDay);
    }

    public async openEditAiPhotoSessionDialogAsync(
        session: MealAiSessionManageDto,
        owner: DestroyRef,
        reviewScope: AbortSignal,
    ): Promise<MealAiSessionManageDto | null> {
        const { MealPhotoRecognitionDialogComponent } =
            await import('../../dialogs/photo-recognition-dialog/meal-photo-recognition-dialog');
        if (owner.destroyed || reviewScope.aborted) {
            return null;
        }

        const url = session.imageUrl;
        const selection: ImageSelection | null =
            url !== null && url !== undefined && url.length > 0 ? imageSelection(url, session.imageAssetId ?? null) : null;
        const dialog = this.fdDialogService.open<
            MealPhotoRecognitionDialogComponent,
            { initialSelection: ImageSelection | null; initialSession: MealAiSessionManageDto | null; mode: 'edit' },
            MealAiSessionManageDto | null
        >(MealPhotoRecognitionDialogComponent, {
            size: 'lg',
            data: { initialSelection: selection, initialSession: session, mode: 'edit' },
        });
        const closeDialog = (): void => {
            dialog.close(null);
        };
        const unregisterClose = owner.onDestroy(closeDialog);
        reviewScope.addEventListener('abort', closeDialog, { once: true });
        const cleanup = (): void => {
            unregisterClose();
            reviewScope.removeEventListener('abort', closeDialog);
        };
        const result = await firstValueFrom(dialog.afterClosed().pipe(takeUntilDestroyed(owner), finalize(cleanup)), {
            defaultValue: null,
        });
        return result ?? null;
    }

    public addAiSession(sessions: MealAiSessionManageDto[], session: MealAiSessionManageDto): MealAiSessionManageDto[] {
        return [...sessions, session];
    }

    public removeAiSession(sessions: MealAiSessionManageDto[], index: number): MealAiSessionManageDto[] {
        return sessions.filter((_, currentIndex) => currentIndex !== index);
    }

    public replaceAiSession(
        sessions: MealAiSessionManageDto[],
        index: number,
        nextSession: MealAiSessionManageDto,
    ): MealAiSessionManageDto[] {
        return sessions.map((item, currentIndex) => (currentIndex === index ? nextSession : item));
    }

    public createMealItem(
        product: Product | null | undefined,
        recipe?: Recipe | null,
        amount?: number | null,
        sourceType?: MealSourceType,
    ): MealItemFormValues;
    public createMealItem(): CommittedMealItemFormValues;
    public createMealItem(
        product: Product | null = null,
        recipe: Recipe | null = null,
        amount: number | null = null,
        sourceType: MealSourceType = MealSourceType.Product,
    ): MealItemFormValues {
        return createMealItemValue(product, recipe, amount, sourceType);
    }

    public prepareMealItems(items: readonly MealItem[]): Observable<CommittedMealItemFormValues[]> {
        if (items.length === 0) {
            return of([this.createMealItem()]);
        }

        return forkJoin(
            items.map(item => {
                if (item.sourceType === MealSourceType.Product) {
                    return of(createMealItemValue(item.product, null, item.amount, item.sourceType));
                }
                const recipe = item.recipe;
                return recipe === null
                    ? of(createMealItemValue(null, null, item.amount, item.sourceType))
                    : this.recipeWeight.loadServingMass(recipe).pipe(map(mass => this.createRecipeItem(recipe, item.amount, mass)));
            }),
        );
    }

    public createMealItemValue(
        product: Product | null = null,
        recipe: Recipe | null = null,
        amount: number | null = null,
        sourceType: MealSourceType = MealSourceType.Product,
    ): MealItemFormValues {
        return createMealItemValue(product, recipe, amount, sourceType);
    }

    public configureItemType(item: CommittedMealItemFormValues, type: MealSourceType, clearSelection?: false): CommittedMealItemFormValues;
    public configureItemType(item: MealItemFormValues, type: MealSourceType, clearSelection?: boolean): MealItemFormValues;
    public configureItemType(item: MealItemFormValues, type: MealSourceType, clearSelection = false): MealItemFormValues {
        return {
            ...item,
            sourceType: type,
            product: clearSelection && type === MealSourceType.Recipe ? null : item.product,
            recipe: clearSelection && type === MealSourceType.Product ? null : item.recipe,
            amount: clearSelection ? null : item.amount,
        };
    }

    public async prepareRecipeItemAsync(recipe: Recipe, servings: RecipeServings): Promise<CommittedMealItemFormValues> {
        const mass = await firstValueFrom(this.recipeWeight.loadServingMass(recipe));
        return this.createRecipeItem(recipe, servings, mass);
    }

    private createRecipeItem(recipe: Recipe, servings: RecipeServings, recipeMass: ServingMassResult): CommittedMealItemFormValues {
        return {
            sourceType: MealSourceType.Recipe,
            product: null,
            recipe,
            amount: displayRecipeServings(servings, recipeMass).value,
            recipeMass,
            originalRecipeServings: servings,
        };
    }

    public buildNutritionSummaryStateFromValues(
        formValue: MealFormValues,
        aiSessions: MealAiSessionManageDto[],
        calorieMismatchThreshold: number,
    ): MealNutritionSummaryState {
        const autoTotals = this.calculateAutoNutritionTotalsFromValues(formValue.items, aiSessions);
        const summaryTotals = formValue.isNutritionAutoCalculated ? autoTotals : this.getManualNutritionTotalsFromValue(formValue);
        return {
            autoTotals: this.roundTotals(autoTotals),
            summaryTotals: this.roundTotals(summaryTotals),
            warning: this.buildCalorieMismatchWarningFromValue(formValue, calorieMismatchThreshold),
        };
    }

    public buildManualNutritionPatchFromTotals(
        totals: NutritionTotals,
    ): Pick<MealFormValues, 'manualCalories' | 'manualProteins' | 'manualFats' | 'manualCarbs' | 'manualFiber' | 'manualAlcohol'> {
        return {
            manualCalories: roundedAmount(totals.calories),
            manualProteins: roundedAmount(totals.proteins),
            manualFats: roundedAmount(totals.fats),
            manualCarbs: roundedAmount(totals.carbs),
            manualFiber: roundedAmount(totals.fiber),
            manualAlcohol: roundedAmount(totals.alcohol),
        };
    }

    public getManualNutritionTotalsFromValue(formValue: MealFormValues): NutritionTotals {
        return {
            calories: manualAmount(formValue.manualCalories),
            proteins: manualAmount(formValue.manualProteins),
            fats: manualAmount(formValue.manualFats),
            carbs: manualAmount(formValue.manualCarbs),
            fiber: manualAmount(formValue.manualFiber),
            alcohol: manualAmount(formValue.manualAlcohol),
        };
    }

    private calculateAutoNutritionTotalsFromValues(items: MealItemFormValues[], aiSessions: MealAiSessionManageDto[]): NutritionTotals {
        const totals: NutritionTotals = { calories: 0, proteins: 0, fats: 0, carbs: 0, fiber: 0, alcohol: 0 };
        for (const item of items) {
            const values = this.itemNutrition(item);
            if (values !== null) {
                this.addNutrition(totals, values);
            }
        }
        for (const session of aiSessions) {
            for (const item of session.items) {
                if (isIncludedMealAiItem(item)) {
                    this.addNutrition(totals, item);
                }
            }
        }
        return totals;
    }

    private itemNutrition(item: MealItemFormValues): NutritionTotals | null {
        const { amount, product, recipe } = item;
        if (amount === null || !Number.isFinite(amount) || amount <= 0) {
            return null;
        }

        if (item.sourceType === MealSourceType.Product) {
            return product === null ? null : scaledMealItemNutrition({ type: 'product', product, amount });
        }

        return recipe === null
            ? null
            : scaledMealItemNutrition({
                  type: 'recipe',
                  recipe,
                  amount: recipeServingsFromInput(amount, item.recipeMass, item.originalRecipeServings),
              });
    }

    private addNutrition(totals: NutritionTotals, values: NutritionTotals): void {
        for (const key of NUTRIENTS) {
            const current = totals[key];
            const value = values[key];
            totals[key] = current === null || value === null || !Number.isFinite(value) ? null : current + value;
        }
    }

    private buildCalorieMismatchWarningFromValue(
        formValue: MealFormValues,
        calorieMismatchThreshold: number,
    ): CalorieMismatchWarning | null {
        if (formValue.isNutritionAutoCalculated) {
            return null;
        }

        const { calories, proteins, fats, carbs, alcohol } = this.getManualNutritionTotalsFromValue(formValue);
        if (calories === null || proteins === null || fats === null || carbs === null) {
            return null;
        }
        return calculateCalorieMismatchWarning({
            calories,
            proteins,
            fats,
            carbs,
            alcohol: alcohol ?? undefined,
            threshold: calorieMismatchThreshold,
        });
    }

    private roundTotals(totals: NutritionTotals): NutritionTotals {
        return {
            calories: roundedAmount(totals.calories),
            proteins: roundedAmount(totals.proteins),
            fats: roundedAmount(totals.fats),
            carbs: roundedAmount(totals.carbs),
            fiber: roundedAmount(totals.fiber),
            alcohol: roundedAmount(totals.alcohol),
        };
    }
}
