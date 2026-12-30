import { createEnvironmentInjector, DestroyRef, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, type Observable, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { RecipeLookupService } from '../../../../shared/api/recipe-lookup.service';
import { imageSelection } from '../../../../shared/models/image-upload.data';
import {
    createEmptyProductSnapshot,
    createEmptyRecipeSnapshot,
    type Meal,
    type MealAiSessionManageDto,
    type MealItem,
    type MealManageDto,
    MealSourceType,
} from '../../../../shared/models/meal.data';
import type { RecipeLookup } from '../../../../shared/models/recipe-lookup.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { productQuantityFromStored, recipeServingsFromStored } from '../../../../shared/models/semantics/meal-quantity';
import { MEAL_FEEDBACK_TOAST_KEY } from '../../../../shared/notifications/meal-feedback.config';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { MealService } from '../../api/meal.service';
import type { MealFormValues, MealItemFormValues } from '../../components/manage/meal-manage-lib/meal-manage.types';
import { recipeServingsFromInput, servingMassFromObservation, UNKNOWN_SERVING_MASS } from '../recipe-serving/recipe-display-amount';
import { RecipeServingWeightService } from '../recipe-serving/recipe-serving-weight.service';
import { MealManageFacade } from './meal-manage.facade';

const RECIPE_SERVING_WEIGHT = 50;
const RECIPE_SERVING_AMOUNT = 2;
const EXPECTED_RECIPE_AMOUNT = 100;
const PRODUCT_AMOUNT = 200;
const RECIPE_AMOUNT = 100;
const PRODUCT_CALORIES_PER_BASE = 250;
const PRODUCT_PROTEINS_PER_BASE = 10;
const PRODUCT_FATS_PER_BASE = 5;
const PRODUCT_CARBS_PER_BASE = 20;
const PRODUCT_FIBER_PER_BASE = 3;
const PRODUCT_ALCOHOL_PER_BASE = 1;
const RECIPE_SERVINGS = 2;
const RECIPE_TOTAL_CALORIES = 600;
const RECIPE_TOTAL_PROTEINS = 30;
const RECIPE_TOTAL_FATS = 20;
const RECIPE_TOTAL_CARBS = 50;
const RECIPE_TOTAL_FIBER = 8;
const AI_APPLE_AMOUNT = 100;
const AI_APPLE_CALORIES = 40;
const AI_APPLE_PROTEINS = 2;
const AI_APPLE_FATS = 1;
const AI_APPLE_CARBS = 5;
const AI_BERRY_AMOUNT = 50;
const AI_BERRY_CALORIES = 20;
const AI_BERRY_PROTEINS = 1;
const AI_BERRY_CARBS = 2;
const AI_BERRY_FIBER = 1;
const CALORIE_MISMATCH_THRESHOLD = 0.2;
const EXPECTED_AUTO_TOTALS = {
    calories: 1160,
    proteins: 53,
    fats: 31,
    carbs: 97,
    fiber: 15,
    alcohol: 2,
} as const;
const AI_RECOGNITION_SESSIONS: MealAiSessionManageDto[] = [
    {
        items: [
            {
                nameEn: 'Apple',
                amount: AI_APPLE_AMOUNT,
                unit: 'g',
                calories: AI_APPLE_CALORIES,
                proteins: AI_APPLE_PROTEINS,
                fats: AI_APPLE_FATS,
                carbs: AI_APPLE_CARBS,
                fiber: 0,
                alcohol: 0,
            },
            {
                nameEn: 'Berry',
                amount: AI_BERRY_AMOUNT,
                unit: 'g',
                calories: AI_BERRY_CALORIES,
                proteins: AI_BERRY_PROTEINS,
                fats: 0,
                carbs: AI_BERRY_CARBS,
                fiber: AI_BERRY_FIBER,
                alcohol: 0,
            },
        ],
    },
];
const DECIMAL_MANUAL_CALORIES = 12.5;
const MANUAL_CALORIES = 100;
const COLD_RECIPE_TOTAL_CALORIES = 370;
const COLD_RECIPE_SERVINGS = 3;
const COLD_MEAL_SERVINGS = 1.5;
const COLD_MEAL_GRAMS = 50;
const COLD_MEAL_CALORIES = 185;
const MANUAL_PROTEINS = 20;
const MANUAL_FATS = 10;
const MANUAL_CARBS = 15;
const EXPECTED_MISMATCH_CALORIES = 230;

let facade: MealManageFacade;
let mealService: { create: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
let authService: { isPremium: ReturnType<typeof vi.fn> };
let navigationService: {
    navigateToHomeAsync: ReturnType<typeof vi.fn>;
    navigateToMealListAsync: ReturnType<typeof vi.fn>;
    navigateToPremiumAccessAsync: ReturnType<typeof vi.fn>;
};
let dialogService: { open: ReturnType<typeof vi.fn> };
let toastService: { success: ReturnType<typeof vi.fn> };
let recipeWeightService: {
    loadServingMass: ReturnType<typeof vi.fn>;
};

const meal: Meal = {
    id: entityId<'meal'>('c1'),
    revision: 'seen',
    date: utcInstant('2026-04-02T12:00:00Z'),
    totalCalories: 0,
    totalProteins: 0,
    totalFats: 0,
    totalCarbs: 0,
    totalFiber: 0,
    totalAlcohol: 0,
    isNutritionAutoCalculated: true,
    items: [],
};
const mealData: MealManageDto = {
    date: new Date('2026-04-02T12:00:00Z'),
    items: [],
    isNutritionAutoCalculated: true,
};

const CONSUMED_AMOUNT = 125;

describe('MealManageFacade', () => {
    beforeEach(() => {
        mealService = {
            create: vi.fn(),
            update: vi.fn(),
        };
        authService = {
            isPremium: vi.fn(),
        };
        navigationService = {
            navigateToHomeAsync: vi.fn(),
            navigateToMealListAsync: vi.fn(),
            navigateToPremiumAccessAsync: vi.fn(),
        };
        dialogService = {
            open: vi.fn(),
        };
        toastService = {
            success: vi.fn(),
        };
        recipeWeightService = {
            loadServingMass: vi.fn(),
        };

        mealService.create.mockReturnValue(of(meal));
        mealService.update.mockReturnValue(of(meal));
        authService.isPremium.mockReturnValue(true);
        dialogService.open.mockReturnValue({ afterClosed: () => of('MealList') });
        recipeWeightService.loadServingMass.mockReturnValue(of(servingMassFromObservation(RECIPE_SERVING_WEIGHT)));
        navigationService.navigateToHomeAsync.mockResolvedValue(true);
        navigationService.navigateToMealListAsync.mockResolvedValue(true);
        navigationService.navigateToPremiumAccessAsync.mockResolvedValue(true);

        TestBed.configureTestingModule({
            providers: [
                provideTranslateTesting(),
                MealManageFacade,
                { provide: MealService, useValue: mealService },
                { provide: AuthService, useValue: authService },
                { provide: NavigationService, useValue: navigationService },
                { provide: FdUiDialogService, useValue: dialogService },
                { provide: FdUiToastService, useValue: toastService },
                { provide: RecipeServingWeightService, useValue: recipeWeightService },
            ],
        });

        facade = TestBed.inject(MealManageFacade);
    });

    registerSubmitAndNavigationTests();
    registerAiSessionTests();
    registerItemSelectionTests();
    registerNutritionSummaryTests();
    registerNutritionBoundaryTests();
    registerIncompleteNutritionTests();
    registerManageDialogTests();
    registerManageBoundaryTests();
});

function registerSubmitAndNavigationTests(): void {
    describe('submit and navigation', () => {
        it('should create meal when original meal is null', async () => {
            const result = await facade.submitMealAsync(null, mealData, 'editor-intent');

            expect(mealService.create).toHaveBeenCalledWith(mealData, 'editor-intent');
            expect(result).toEqual(meal);
            expect(TestBed.inject(NutritionDataInvalidationService).dashboardVersion()).toBe(1);
        });

        it('should update meal when editing existing meal', async () => {
            const result = await facade.submitMealAsync(meal, mealData);

            expect(mealService.update).toHaveBeenCalledWith('c1', mealData, 'seen');
            expect(result).toEqual(meal);
        });

        it.each([
            { operation: 'create', isEdit: false, message: 'MEAL_MANAGE.CREATE_SUCCESS' },
            { operation: 'update', isEdit: true, message: 'MEAL_MANAGE.EDIT_SUCCESS' },
        ])('should toast and redirect to list after $operation', async ({ isEdit, message }) => {
            await facade.showSuccessToastAndRedirectAsync(isEdit);

            expect(toastService.success).toHaveBeenCalledExactlyOnceWith(message, { key: MEAL_FEEDBACK_TOAST_KEY });
            expect(navigationService.navigateToMealListAsync).toHaveBeenCalledOnce();
            expect(dialogService.open).not.toHaveBeenCalled();
        });
    });
}

function registerAiSessionTests(): void {
    describe('ai sessions', () => {
        it('should append ai session', () => {
            const sessions: MealAiSessionManageDto[] = [{ notes: 's1', items: [] }];
            const next = facade.addAiSession(sessions, { notes: 's2', items: [] });

            expect(next).toEqual([
                { notes: 's1', items: [] },
                { notes: 's2', items: [] },
            ]);
        });

        it('should remove ai session by index', () => {
            const sessions: MealAiSessionManageDto[] = [
                { notes: 's1', items: [] },
                { notes: 's2', items: [] },
            ];
            const next = facade.removeAiSession(sessions, 0);

            expect(next).toEqual([{ notes: 's2', items: [] }]);
        });

        it('should replace ai session by index', () => {
            const sessions: MealAiSessionManageDto[] = [
                { notes: 's1', items: [] },
                { notes: 's2', items: [] },
            ];
            const next = facade.replaceAiSession(sessions, 1, { notes: 's3', items: [] });

            expect(next).toEqual([
                { notes: 's1', items: [] },
                { notes: 's3', items: [] },
            ]);
        });
    });
}

function registerItemSelectionTests(): void {
    describe('item selection', () => {
        it('should create product-based meal item value', () => {
            const item = facade.createMealItem(null, null, null, MealSourceType.Product);

            expect(item).toEqual({
                sourceType: MealSourceType.Product,
                product: null,
                recipe: null,
                amount: null,
                recipeMass: UNKNOWN_SERVING_MASS,
            });
        });

        it('should resolve recipe servings to grams', async () => {
            const recipe = { ...createEmptyRecipeSnapshot(), id: entityId<'recipe'>('r1') };

            const item = await facade.prepareRecipeItemAsync(recipe, recipeServingsFromStored(RECIPE_SERVING_AMOUNT));

            expect(recipeWeightService.loadServingMass).toHaveBeenCalledWith(recipe);
            expect(item).toMatchObject({ amount: EXPECTED_RECIPE_AMOUNT, recipeMass: servingMassFromObservation(RECIPE_SERVING_WEIGHT) });
        });
    });
}

function registerNutritionSummaryTests(): void {
    describe('nutrition summary', () => {
        it('should calculate nutrition summary from signal form values', () => {
            const state = facade.buildNutritionSummaryStateFromValues(
                createNutritionFormValue(true),
                AI_RECOGNITION_SESSIONS,
                CALORIE_MISMATCH_THRESHOLD,
            );

            expect(state.autoTotals).toEqual(EXPECTED_AUTO_TOTALS);
            expect(state.summaryTotals).toEqual(state.autoTotals);
            expect(state.warning).toBeNull();
        });

        it.each([0, null])('checks the manual calorie mismatch with alcohol=%s', manualAlcohol => {
            const state = facade.buildNutritionSummaryStateFromValues(
                { ...createNutritionFormValue(false), manualAlcohol },
                [],
                CALORIE_MISMATCH_THRESHOLD,
            );

            expect(state.summaryTotals.calories).toBe(MANUAL_CALORIES);
            expect(state.summaryTotals.alcohol).toBe(manualAlcohol);
            expect(state.warning).toEqual({
                expectedCalories: EXPECTED_MISMATCH_CALORIES,
                actualCalories: MANUAL_CALORIES,
            });
        });
    });
}

function createNutritionProduct(): ReturnType<typeof createEmptyProductSnapshot> {
    return {
        ...createEmptyProductSnapshot(),
        id: entityId<'product'>('p1'),
        baseAmount: RECIPE_AMOUNT,
        caloriesPerBase: PRODUCT_CALORIES_PER_BASE,
        proteinsPerBase: PRODUCT_PROTEINS_PER_BASE,
        fatsPerBase: PRODUCT_FATS_PER_BASE,
        carbsPerBase: PRODUCT_CARBS_PER_BASE,
        fiberPerBase: PRODUCT_FIBER_PER_BASE,
        alcoholPerBase: PRODUCT_ALCOHOL_PER_BASE,
    };
}

function createNutritionRecipe(): ReturnType<typeof createEmptyRecipeSnapshot> {
    return {
        ...createEmptyRecipeSnapshot(),
        id: entityId<'recipe'>('r1'),
        servings: RECIPE_SERVINGS,
        totalCalories: RECIPE_TOTAL_CALORIES,
        totalProteins: RECIPE_TOTAL_PROTEINS,
        totalFats: RECIPE_TOTAL_FATS,
        totalCarbs: RECIPE_TOTAL_CARBS,
        totalFiber: RECIPE_TOTAL_FIBER,
        totalAlcohol: 0,
    };
}

function createNutritionFormValue(isAuto: boolean): MealFormValues {
    return {
        date: '2026-04-02',
        time: '12:00',
        mealType: null,
        items: [
            {
                sourceType: MealSourceType.Product,
                product: createNutritionProduct(),
                recipe: null,
                amount: PRODUCT_AMOUNT,
                recipeMass: UNKNOWN_SERVING_MASS,
            },
            {
                sourceType: MealSourceType.Recipe,
                product: null,
                recipe: createNutritionRecipe(),
                amount: RECIPE_AMOUNT,
                recipeMass: servingMassFromObservation(RECIPE_SERVING_WEIGHT),
            },
        ],
        comment: null,
        imageUrl: null,
        isNutritionAutoCalculated: isAuto,
        manualCalories: isAuto ? null : MANUAL_CALORIES,
        manualProteins: isAuto ? null : MANUAL_PROTEINS,
        manualFats: isAuto ? null : MANUAL_FATS,
        manualCarbs: isAuto ? null : MANUAL_CARBS,
        manualFiber: 0,
        manualAlcohol: 0,
        preMealSatietyLevel: null,
        postMealSatietyLevel: null,
    };
}

function registerManageDialogTests(): void {
    it.each([true, false, undefined])('only confirms discard for explicit true: %s', async result => {
        dialogService.open.mockReturnValue({ afterClosed: () => of(result) });
        expect(
            await facade.confirmDiscardChangesAsync({ title: 'Discard', message: 'Unsaved', confirmLabel: 'Yes', cancelLabel: 'No' }),
        ).toBe(result === true);
    });
    it.each([true, false, undefined])('offers premium access without granting it: %s', result => {
        authService.isPremium.mockReturnValue(false);
        dialogService.open.mockReturnValue({ afterClosed: () => of(result) });
        expect(facade.ensurePremiumAccess()).toBe(false);
        expect(navigationService.navigateToPremiumAccessAsync).toHaveBeenCalledTimes(result === true ? 1 : 0);
    });
    it('does not show premium prompt for an eligible user', () => {
        expect(facade.ensurePremiumAccess()).toBe(true);
        expect(dialogService.open).not.toHaveBeenCalled();
    });
    it.each(['/photo', null])('opens an existing AI session with image %s and preserves cancellation', async imageUrl => {
        const session = { imageUrl, imageAssetId: 'asset', items: [] };
        dialogService.open.mockReturnValue({ afterClosed: () => of(undefined) });
        expect(
            await facade.openEditAiPhotoSessionDialogAsync(session, TestBed.inject(DestroyRef), new AbortController().signal),
        ).toBeNull();
        expect(dialogService.open).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                data: {
                    initialSelection: imageUrl === null ? null : imageSelection(imageUrl, 'asset'),
                    initialSession: session,
                    mode: 'edit',
                },
            }),
        );
    });
    it('returns the modified AI session', async () => {
        const session = requiredItem(AI_RECOGNITION_SESSIONS, 0);
        dialogService.open.mockReturnValue({ afterClosed: () => of(session) });
        expect(await facade.openEditAiPhotoSessionDialogAsync(session, TestBed.inject(DestroyRef), new AbortController().signal)).toBe(
            session,
        );
    });
    it('does not mount the review if the editor is destroyed while the lazy module loads', async () => {
        const editor = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
        const result = facade.openEditAiPhotoSessionDialogAsync(
            requiredItem(AI_RECOGNITION_SESSIONS, 0),
            editor.get(DestroyRef),
            new AbortController().signal,
        );
        editor.destroy();

        await expect(result).resolves.toBeNull();
        expect(dialogService.open).not.toHaveBeenCalled();
    });
    it('does not mount the review if the meal changes while the lazy module loads', async () => {
        const reviewScope = new AbortController();
        const result = facade.openEditAiPhotoSessionDialogAsync(
            requiredItem(AI_RECOGNITION_SESSIONS, 0),
            TestBed.inject(DestroyRef),
            reviewScope.signal,
        );
        reviewScope.abort();

        await expect(result).resolves.toBeNull();
        expect(dialogService.open).not.toHaveBeenCalled();
    });
}

function registerManageBoundaryTests(): void {
    it.each([null, meal])('does not invalidate nutrition on failed save: %s', async original => {
        const invalidation = vi.spyOn(TestBed.inject(NutritionDataInvalidationService), 'reportMealMutation');
        mealService.create.mockReturnValue(throwError(() => new Error('offline')));
        mealService.update.mockReturnValue(throwError(() => new Error('offline')));
        await expect(facade.submitMealAsync(original, mealData)).rejects.toThrow('offline');
        expect(invalidation).not.toHaveBeenCalled();
    });
    it('clears only incompatible selections when changing item type', () => {
        const product = createNutritionProduct();
        const recipe = createNutritionRecipe();
        const item = facade.createMealItemValue(product, recipe, PRODUCT_AMOUNT);
        expect(facade.configureItemType(item, MealSourceType.Recipe, true)).toEqual({
            sourceType: MealSourceType.Recipe,
            recipe,
            product: null,
            amount: null,
            recipeMass: UNKNOWN_SERVING_MASS,
        });
        expect(facade.configureItemType(item, MealSourceType.Product, true)).toEqual({
            sourceType: MealSourceType.Product,
            product,
            recipe: null,
            amount: null,
            recipeMass: UNKNOWN_SERVING_MASS,
        });
        expect(facade.configureItemType(item, MealSourceType.Product)).toEqual(item);
        expect(facade.createMealItemValue()).toEqual({
            sourceType: MealSourceType.Product,
            product: null,
            recipe: null,
            amount: null,
            recipeMass: UNKNOWN_SERVING_MASS,
        });
    });
    it.each([null, 0, -1])('falls back to input servings when weight is unavailable: %s', async weight => {
        recipeWeightService.loadServingMass.mockReturnValue(of(servingMassFromObservation(weight)));
        const item = await facade.prepareRecipeItemAsync(createNutritionRecipe(), recipeServingsFromStored(RECIPE_SERVING_AMOUNT));
        expect(item).toMatchObject({ amount: RECIPE_SERVING_AMOUNT, recipeMass: UNKNOWN_SERVING_MASS });
    });
    it('copies all automatic nutrients into a manual patch', () => {
        expect(facade.buildManualNutritionPatchFromTotals(EXPECTED_AUTO_TOTALS)).toEqual({
            manualCalories: 1160,
            manualProteins: 53,
            manualFats: 31,
            manualCarbs: 97,
            manualFiber: 15,
            manualAlcohol: 2,
        });
    });
    it.each([null, '', 'invalid', Number.NaN, Number.POSITIVE_INFINITY, -1, '12,5'])('normalizes manual nutrient input %s', value => {
        const values = { ...createNutritionFormValue(false), manualCalories: value };
        expect(facade.getManualNutritionTotalsFromValue(values as unknown as MealFormValues).calories).toBe(
            value === '12,5' ? DECIMAL_MANUAL_CALORIES : null,
        );
    });
}

function registerNutritionBoundaryTests(): void {
    it.each([null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY])('ignores invalid item amount %s in the preview', amount => {
        const formValue = createNutritionFormValue(true);
        formValue.items = [
            {
                sourceType: MealSourceType.Product,
                product: createNutritionProduct(),
                recipe: null,
                amount,
                recipeMass: UNKNOWN_SERVING_MASS,
            },
            { sourceType: MealSourceType.Recipe, product: null, recipe: createNutritionRecipe(), amount, recipeMass: UNKNOWN_SERVING_MASS },
        ];
        const result = facade.buildNutritionSummaryStateFromValues(formValue, [], CALORIE_MISMATCH_THRESHOLD);
        expect(Object.values(result.autoTotals).every(value => value === 0)).toBe(true);
    });
    it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
        'marks totals as unknown for unusable product bases and recipe servings %s',
        value => {
            const formValue = createNutritionFormValue(true);
            formValue.items = [
                {
                    sourceType: MealSourceType.Product,
                    product: { ...createNutritionProduct(), baseAmount: value },
                    recipe: null,
                    amount: PRODUCT_AMOUNT,
                    recipeMass: UNKNOWN_SERVING_MASS,
                },
                {
                    sourceType: MealSourceType.Recipe,
                    product: null,
                    recipe: { ...createNutritionRecipe(), servings: value },
                    amount: RECIPE_AMOUNT,
                    recipeMass: UNKNOWN_SERVING_MASS,
                },
            ];
            expect(
                Object.values(facade.buildNutritionSummaryStateFromValues(formValue, [], CALORIE_MISMATCH_THRESHOLD).autoTotals).every(
                    total => total === null,
                ),
            ).toBe(true);
        },
    );
    it('excludes rejected AI items even if a prior result retained nonzero nutrition', () => {
        const formValue = createNutritionFormValue(true);
        formValue.items = [];
        const session = {
            items: requiredItem(AI_RECOGNITION_SESSIONS, 0).items.map(item => ({ ...item, resolution: 'Rejected' as const })),
        };
        expect(
            Object.values(facade.buildNutritionSummaryStateFromValues(formValue, [session], CALORIE_MISMATCH_THRESHOLD).autoTotals).every(
                value => value === 0,
            ),
        ).toBe(true);
    });
}

function registerIncompleteNutritionTests(): void {
    it('keeps missing recipe totals unknown and ignores missing references', () => {
        const formValue = createNutritionFormValue(true);
        formValue.items = [
            { sourceType: MealSourceType.Product, product: null, recipe: null, amount: PRODUCT_AMOUNT, recipeMass: UNKNOWN_SERVING_MASS },
            { sourceType: MealSourceType.Recipe, product: null, recipe: null, amount: RECIPE_AMOUNT, recipeMass: UNKNOWN_SERVING_MASS },
            {
                sourceType: MealSourceType.Recipe,
                product: null,
                recipe: createEmptyRecipeSnapshot(),
                amount: RECIPE_AMOUNT,
                recipeMass: UNKNOWN_SERVING_MASS,
            },
        ];
        expect(
            Object.values(facade.buildNutritionSummaryStateFromValues(formValue, [], CALORIE_MISMATCH_THRESHOLD).autoTotals).every(
                value => value === null,
            ),
        ).toBe(true);
    });

    it('preserves known zeroes and propagates unknown values through mixed rows, recognition and manual copy', () => {
        const formValue = createNutritionFormValue(true);
        formValue.items = [
            facade.createMealItemValue({ ...createNutritionProduct(), unknownNutrients: ['proteinsPerBase'] }, null, PRODUCT_AMOUNT),
            facade.createMealItemValue(
                null,
                { ...createNutritionRecipe(), unknownNutrients: ['alcoholPerBase'] },
                1,
                MealSourceType.Recipe,
            ),
        ];
        const { autoTotals } = facade.buildNutritionSummaryStateFromValues(formValue, AI_RECOGNITION_SESSIONS, CALORIE_MISMATCH_THRESHOLD);
        expect(autoTotals).toMatchObject({ proteins: null, alcohol: null, fats: 21 });
        const patch = facade.buildManualNutritionPatchFromTotals(autoTotals);
        expect(patch).toMatchObject({ manualProteins: null, manualAlcohol: null });
        const manual = { ...formValue, ...patch, isNutritionAutoCalculated: false, manualCalories: 0 };
        expect(facade.buildNutritionSummaryStateFromValues(manual, [], CALORIE_MISMATCH_THRESHOLD).summaryTotals).toEqual({
            ...autoTotals,
            calories: 0,
        });
    });
}

function setupColdFacade(lookupResult: Observable<RecipeLookup>): { facade: MealManageFacade; getById: ReturnType<typeof vi.fn> } {
    const getById = vi.fn().mockReturnValue(lookupResult);
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            MealManageFacade,
            RecipeServingWeightService,
            { provide: RecipeLookupService, useValue: { getById } },
            { provide: MealService, useValue: {} },
            { provide: AuthService, useValue: {} },
            { provide: NavigationService, useValue: {} },
            { provide: FdUiDialogService, useValue: {} },
            { provide: FdUiToastService, useValue: {} },
        ],
    });
    return { facade: TestBed.inject(MealManageFacade), getById };
}

const recipe = {
    ...createEmptyRecipeSnapshot(),
    id: entityId<'recipe'>('cold-recipe'),
    name: 'Porridge',
    servings: 1,
    totalCalories: COLD_RECIPE_TOTAL_CALORIES / COLD_RECIPE_SERVINGS,
};
const recipeItem: MealItem = {
    id: entityId<'meal-item'>('item'),
    mealId: entityId<'meal'>('meal'),
    sourceType: MealSourceType.Recipe,
    recipe,
    amount: recipeServingsFromStored(COLD_MEAL_SERVINGS),
    product: null,
};
const lookup: RecipeLookup = {
    id: recipe.id,
    servings: COLD_RECIPE_SERVINGS,
    steps: [{ ingredients: [{ amount: 100, productBaseUnit: 'G' }] }],
};

describe('MealManageFacade cold recipe amount loading', () => {
    it('loads the full recipe before converting the meal snapshot and preserves its nutrition', async () => {
        const { facade: coldFacade, getById } = setupColdFacade(of(lookup));
        const items = await firstValueFrom(coldFacade.prepareMealItems([recipeItem]));
        expect(getById).toHaveBeenCalledWith(recipe.id);
        expect(items[0]).toMatchObject({ recipe, amount: COLD_MEAL_GRAMS, recipeMass: { kind: 'known' } });
        expect(recipeServingsFromInput(COLD_MEAL_GRAMS, requiredItem(items, 0).recipeMass)).toBe(COLD_MEAL_SERVINGS);
        const values = { ...createNutritionFormValue(true), items };
        expect(coldFacade.buildNutritionSummaryStateFromValues(values, [], CALORIE_MISMATCH_THRESHOLD).summaryTotals.calories).toBe(
            COLD_MEAL_CALORIES,
        );
    });

    it('waits for an asynchronous lookup and cancels it when initialization is abandoned', () => {
        const pendingLookup = new Subject<RecipeLookup>();
        const { facade: coldFacade } = setupColdFacade(pendingLookup);
        const prepared = vi.fn();
        const subscription = coldFacade.prepareMealItems([recipeItem]).subscribe(prepared);
        expect(prepared).not.toHaveBeenCalled();
        expect(pendingLookup.observed).toBe(true);
        subscription.unsubscribe();
        pendingLookup.next(lookup);
        pendingLookup.complete();
        expect(prepared).not.toHaveBeenCalled();
        expect(pendingLookup.observed).toBe(false);
    });

    it.each(['missing weight', 'lookup failure'] as const)('keeps servings and snapshot nutrition on %s', async reason => {
        const result = reason === 'lookup failure' ? throwError(() => new Error('offline')) : of({ ...lookup, steps: [] });
        const { facade: coldFacade } = setupColdFacade(result);
        const items = await firstValueFrom(coldFacade.prepareMealItems([recipeItem]));
        expect(items[0]).toMatchObject({ recipe, amount: COLD_MEAL_SERVINGS, recipeMass: UNKNOWN_SERVING_MASS });
        expect(
            coldFacade.buildNutritionSummaryStateFromValues({ ...createNutritionFormValue(true), items }, [], CALORIE_MISMATCH_THRESHOLD)
                .summaryTotals.calories,
        ).toBe(COLD_MEAL_CALORIES);
    });

    it('preserves product quantities and item order when mixed with recipes', async () => {
        const { facade: coldFacade } = setupColdFacade(of(lookup));
        const product = createNutritionProduct();
        const productItem: MealItem = {
            id: entityId<'meal-item'>('product-item'),
            mealId: entityId<'meal'>('meal'),
            sourceType: MealSourceType.Product,
            product,
            amount: productQuantityFromStored(CONSUMED_AMOUNT),
            recipe: null,
        };
        const items = await firstValueFrom(coldFacade.prepareMealItems([productItem, recipeItem]));
        expect(items).toEqual([
            expect.objectContaining({ product, amount: 125, recipe: null }),
            expect.objectContaining({ recipe, amount: COLD_MEAL_GRAMS, product: null }),
        ]);
    });

    it('does not fetch recipes for empty or product-only meals', async () => {
        const { facade: coldFacade, getById } = setupColdFacade(of(lookup));
        expect(await firstValueFrom(coldFacade.prepareMealItems([]))).toHaveLength(1);
        const product = createNutritionProduct();
        const productItem: MealItem = {
            id: entityId<'meal-item'>('p'),
            mealId: entityId<'meal'>('meal'),
            sourceType: MealSourceType.Product,
            product,
            amount: productQuantityFromStored(CONSUMED_AMOUNT),
            recipe: null,
        };
        const items: MealItemFormValues[] = await firstValueFrom(coldFacade.prepareMealItems([productItem]));
        expect(items[0]).toMatchObject({ product, amount: 125 });
        expect(getById).not.toHaveBeenCalled();
    });
});

it('retains the servings of a historical meal row without a recipe snapshot', async () => {
    const { facade: coldFacade, getById } = setupColdFacade(of(lookup));
    const storedItem: MealItem = { ...recipeItem, recipe: null };
    const items = await firstValueFrom(coldFacade.prepareMealItems([storedItem]));

    expect(items).toEqual([
        {
            sourceType: MealSourceType.Recipe,
            recipe: null,
            product: null,
            amount: COLD_MEAL_SERVINGS,
            recipeMass: UNKNOWN_SERVING_MASS,
        },
    ]);
    expect(getById).not.toHaveBeenCalled();
});
