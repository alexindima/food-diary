import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Injector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../testing/async-testing';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { ItemSelectDialogComponent } from '../../../shared/dialogs/item-select-dialog/item-select-dialog';
import { DEFAULT_NUTRITION_BASE_AMOUNT } from '../../../shared/lib/nutrition.constants';
import { UserFacade } from '../../../shared/lib/user.facade';
import { MeasurementUnit, ProductType, ProductVisibility } from '../../../shared/models/product.data';
import { type Recipe, RecipeVisibility } from '../../../shared/models/recipe.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecipeService } from '../api/recipe.service';
import { prepareRecipeImport } from '../components/manage/recipe-manage-lib/recipe-import-merge';
import type { IngredientFormValues } from '../components/manage/recipe-manage-lib/recipe-manage.types';
import {
    buildRecipeDto,
    createRecipeFormValue,
    createRecipeIngredientValue,
    createRecipeStepValue,
} from '../components/manage/recipe-manage-lib/recipe-manage-form.mapper';
import { type RecipeIngredientSelectionTarget, RecipeManageFacade, type RecipeStepsNutritionState } from './recipe-manage.facade';
import { RecipeNavigationService } from './recipe-navigation.service';
import { RecipePublicationService } from './recipe-publication.service';

const PRODUCT_DEFAULT_PORTION_AMOUNT = 150;
const IMPORTED_DECIMAL_GRAMS = 150.5;
const IMPORTED_FRACTIONAL_GRAMS = 12.5;
const APPLE_CALORIES = 52;
const APPLE_PROTEINS = 0.3;
const APPLE_FATS = 0.2;
const APPLE_CARBS = 14;
const APPLE_FIBER = 2.4;
const APPLE_QUALITY_SCORE = 65;
const INGREDIENT_AMOUNT = 50;
const SUMMARY_CALORIES = 100;
const SUMMARY_PROTEINS = 5;
const SUMMARY_FATS = 2.5;
const SUMMARY_CARBS = 10;
const SUMMARY_FIBER = 1.5;

let facade: RecipeManageFacade;
let recipeService: {
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
};
let navigationService: {
    navigateToRecipeListAsync: ReturnType<typeof vi.fn>;
};
let dialogService: {
    open: ReturnType<typeof vi.fn>;
};

describe('text ingredient selection', () => {
    it.each([
        ['150 г', PRODUCT_DEFAULT_PORTION_AMOUNT],
        ['150.5 g', IMPORTED_DECIMAL_GRAMS],
        ['12,5 г', IMPORTED_FRACTIONAL_GRAMS],
        ['1 шт.', null],
        ['150 ml', null],
        ['1 cup', null],
    ])('keeps compatible grams and requests input when replacing %s with a weighed product', (amount, expected) => {
        const target = createIngredientSelectionTarget();
        facade.applyItemSelection(
            target,
            { type: 'Product', product: createNutritionProduct() },
            createRecipeIngredientValue({ amountText: amount }),
        );
        expect(target.value.amount).toBe(expected);
    });
    it.each([
        [MeasurementUnit.G, INGREDIENT_AMOUNT],
        [MeasurementUnit.ML, null],
        [MeasurementUnit.PCS, null],
    ] as const)('preserves a numeric quantity only for a compatible replacement unit (%s)', (baseUnit, expected) => {
        const target = createIngredientSelectionTarget();
        const previous = createRecipeIngredientValue({ food: createNutritionProduct(), amount: INGREDIENT_AMOUNT });
        const product = { ...createNutritionProduct(), id: entityId<'product'>('replacement'), baseUnit };
        facade.applyItemSelection(target, { type: 'Product', product }, previous);
        expect(target.value).toMatchObject({ productId: product.id, amount: expected });
    });

    it('keeps the number of portions when replacing another recipe', () => {
        const target = createIngredientSelectionTarget();
        const previous = createRecipeIngredientValue({ nestedRecipeId: 'previous', amount: 2 });
        facade.applyItemSelection(target, { type: 'Recipe', recipe: createRecipe() }, previous);
        expect(target.value.amount).toBe(2);
    });

    it('clears structured references when using text', () => {
        const patchValue = vi.fn();
        facade.applyItemSelection({ patchValue }, { type: 'Text', name: 'Tomatoes' });
        expect(patchValue).toHaveBeenCalledWith(
            expect.objectContaining({ textName: 'Tomatoes', foodName: 'Tomatoes', productId: null, nestedRecipeId: null, amount: null }),
        );
    });
});

describe('reimport after linking text in the editor', () => {
    it.each(['', 'Mix'])('matches linked quantities once when the instructions are "%s"', description => {
        const source = createRecipeIngredientValue({ textName: 'Flour', amountText: '150 г' });
        const target = createIngredientSelectionTarget();
        const product = { ...createNutritionProduct(), name: 'Wheat flour' };
        facade.applyItemSelection(target, { type: 'Product', product }, source);
        const current = {
            ...createRecipeFormValue(),
            steps: [{ ...createRecipeStepValue(), description: 'Bake', ingredients: [target.value] }],
        };
        const repeated = (): IngredientFormValues => createRecipeIngredientValue({ textName: 'flour', amountText: '150 g' });
        const draft = { steps: [{ ...createRecipeStepValue(), description, ingredients: [repeated(), repeated()] }] };
        const first = { ...current, ...prepareRecipeImport(draft, current).draft };
        const second = { ...first, ...prepareRecipeImport(draft, first).draft };
        const rows = second.steps.flatMap(step => step.ingredients);
        expect(rows).toHaveLength(2);
        expect(rows[0]).toBe(target.value);
        expect(rows[1]).toMatchObject({ textName: 'flour', amountText: '150 g', productId: null });
        const payload = buildRecipeDto(second, 'recipe', 1, value => value ?? 0);
        expect(payload.steps[0]?.ingredients[0]).not.toHaveProperty('linkedFrom');
    });

    it('keeps an edited amount and a different quantity from the same source as distinct entries', () => {
        const source = createRecipeIngredientValue({ textName: 'Flour', amountText: '150 g' });
        const target = createIngredientSelectionTarget();
        facade.applyItemSelection(target, { type: 'Product', product: createNutritionProduct() }, source);
        const linked = { ...target.value, amount: INGREDIENT_AMOUNT };
        const current = { ...createRecipeFormValue(), steps: [{ ...createRecipeStepValue(), ingredients: [linked] }] };
        const other = createRecipeIngredientValue({ textName: 'Flour', amountText: '25 g' });
        const steps = [
            { ...createRecipeStepValue(), description: 'Dust', ingredients: [other] },
            { ...createRecipeStepValue(), description: 'Mix', ingredients: [source] },
        ];
        const result = prepareRecipeImport({ steps }, current);
        expect(result.draft.steps?.map(step => step.ingredients)).toEqual([[other], [linked]]);
    });
});

beforeEach(() => {
    recipeService = {
        create: vi.fn().mockReturnValue(of({ id: 'recipe-1', name: 'Recipe' })),
        update: vi.fn().mockReturnValue(of({ id: 'recipe-1', name: 'Recipe' })),
    };
    navigationService = {
        navigateToRecipeListAsync: vi.fn().mockResolvedValue(true),
    };
    dialogService = {
        open: vi.fn().mockReturnValue({
            afterClosed: () => of(null),
        }),
    };

    TestBed.configureTestingModule({
        providers: [
            RecipeManageFacade,
            { provide: RecipePublicationService, useValue: { prepareAsync: vi.fn() } },
            { provide: UserFacade, useValue: { user: signal({ language: 'en' }) } },
            { provide: RecipeService, useValue: recipeService },
            { provide: RecipeNavigationService, useValue: navigationService },
            { provide: FdUiDialogService, useValue: dialogService },
            provideTranslateTesting(),
        ],
    });

    facade = TestBed.inject(RecipeManageFacade);
});

describe('RecipeManageFacade confirmation ownership', () => {
    it('returns the selected language choice without closing the dialog again', async () => {
        const close = vi.fn();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of('change'), close });
        expect(await facade.confirmRecipeLanguageAsync('ru', 'en')).toBe('change');
        expect(close).not.toHaveBeenCalled();
    });

    it.each(['language', 'discard'])('cancels a pending %s decision when leaving the editor', async decision => {
        const editor = Injector.create({ providers: [RecipeManageFacade], parent: TestBed.inject(Injector) });
        const scoped = editor.get(RecipeManageFacade);
        const response = new Subject<unknown>();
        const close = vi.fn();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => response, close });
        const pending =
            decision === 'language'
                ? scoped.confirmRecipeLanguageAsync('ru', 'en')
                : scoped.confirmDiscardChangesAsync({ title: 'Discard', message: 'Unsaved changes' });
        expect(response.observed).toBe(true);

        editor.destroy();
        expect(response.observed).toBe(false);
        response.next(decision === 'language' ? 'change' : true);
        expect(await pending).toBe(decision === 'language' ? undefined : false);
        expect(close).toHaveBeenCalledOnce();
    });
});

describe('RecipeManageFacade submit', () => {
    it('creates recipe and navigates on success', async () => {
        facade.addRecipe({
            name: 'Recipe',
            steps: [],
            servings: 1,
            cookTime: 1,
            prepTime: 0,
            visibility: RecipeVisibility.Public,
            calculateNutritionAutomatically: true,
        });

        await waitForAsyncTasksAsync();

        expect(recipeService.create).toHaveBeenCalled();
        expect(navigationService.navigateToRecipeListAsync).toHaveBeenCalledTimes(1);
        expect(facade.globalError()).toBeNull();
    });

    it('updates recipe and navigates on success', async () => {
        facade.updateRecipe(
            entityId<'recipe'>('recipe-1'),
            {
                name: 'Recipe',
                steps: [],
                servings: 1,
                cookTime: 1,
                prepTime: 0,
                visibility: RecipeVisibility.Public,
                calculateNutritionAutomatically: true,
            },
            'seen',
        );

        await waitForAsyncTasksAsync();

        expect(recipeService.update).toHaveBeenCalledWith(
            'recipe-1',
            expect.objectContaining({
                name: 'Recipe',
            }),
            'seen',
        );
        expect(navigationService.navigateToRecipeListAsync).toHaveBeenCalledTimes(1);
    });
});

it('never interprets nested servings as grams, and uses the default portion for unquantified text', () => {
    const patchValue = vi.fn();
    const product = createNutritionProduct();
    facade.applyItemSelection(
        { patchValue },
        { type: 'Product', product },
        createRecipeIngredientValue({ nestedRecipeId: 'dish', amount: 1 }),
    );
    expect(patchValue).toHaveBeenCalledWith(expect.objectContaining({ amount: null }));
    facade.applyItemSelection({ patchValue }, { type: 'Product', product }, createRecipeIngredientValue({ textName: 'Salt' }));
    expect(patchValue).toHaveBeenLastCalledWith(
        expect.objectContaining({ amount: product.defaultPortionAmount, linkedFrom: { name: 'Salt', amountText: null } }),
    );
});

describe('RecipeManageFacade selection', () => {
    it('prefers explicitly selected quantities over a previous row or a default portion', () => {
        const target = createIngredientSelectionTarget();
        facade.applyItemSelection(target, { type: 'Product', product: createNutritionProduct(), amount: INGREDIENT_AMOUNT });
        expect(target.value.amount).toBe(INGREDIENT_AMOUNT);
        facade.applyItemSelection(target, { type: 'Recipe', recipe: createRecipe(), amount: 2 }, target.value);
        expect(target.value.amount).toBe(2);
    });

    it('opens item selection dialog and normalizes undefined dialog result to null', async () => {
        const afterClosed = of(void 0);
        dialogService.open.mockReturnValue({
            afterClosed: () => afterClosed,
        });

        const result$ = facade.openItemSelectionDialog({ initialTab: 'Recipe', lockInitialTab: true, excludedRecipeId: null });
        const result = await firstValueFrom(result$);

        expect(dialogService.open).toHaveBeenCalledTimes(1);
        expect(dialogService.open).toHaveBeenCalledWith(ItemSelectDialogComponent, {
            size: 'lg',
            data: { initialTab: 'Recipe', lockInitialTab: true, excludedRecipeId: null, allowText: true },
        });
        expect(result).toBeNull();
    });

    it('applies product selection defaults to ingredient form group', () => {
        const ingredientGroup = createIngredientSelectionTarget();

        facade.applyItemSelection(ingredientGroup, {
            type: 'Product',
            product: {
                id: entityId<'product'>('product-1'),
                name: 'Apple',
                baseUnit: MeasurementUnit.G,
                baseAmount: DEFAULT_NUTRITION_BASE_AMOUNT,
                defaultPortionAmount: PRODUCT_DEFAULT_PORTION_AMOUNT,
                productType: ProductType.Fruit,
                barcode: null,
                brand: null,
                category: null,
                description: null,
                imageUrl: null,
                caloriesPerBase: APPLE_CALORIES,
                proteinsPerBase: APPLE_PROTEINS,
                fatsPerBase: APPLE_FATS,
                carbsPerBase: APPLE_CARBS,
                fiberPerBase: APPLE_FIBER,
                alcoholPerBase: 0,
                usageCount: 0,
                visibility: ProductVisibility.Private,
                createdAt: new Date(),
                isOwnedByCurrentUser: true,
                qualityScore: APPLE_QUALITY_SCORE,
                qualityGrade: 'yellow',
            },
        });

        expect(ingredientGroup.value.foodName).toBe('Apple');
        expect(ingredientGroup.value.productId).toBe('product-1');
        expect(ingredientGroup.value.amount).toBe(PRODUCT_DEFAULT_PORTION_AMOUNT);
        expect(ingredientGroup.value.nestedRecipeId).toBeNull();
    });
});

describe('RecipeManageFacade nutrition summary', () => {
    it('calculates nutrient summary from recipe steps', () => {
        const stepsArray = createStepsNutritionState([
            [
                {
                    amount: INGREDIENT_AMOUNT,
                    food: createNutritionProduct(),
                    nestedRecipe: null,
                },
            ],
        ]);

        const summary = facade.calculateAutoSummary(stepsArray);

        expect(summary).toEqual({
            calories: SUMMARY_CALORIES,
            proteins: SUMMARY_PROTEINS,
            fats: SUMMARY_FATS,
            carbs: SUMMARY_CARBS,
            fiber: SUMMARY_FIBER,
            alcohol: 0,
        });
    });

    it('includes nested recipe nutrients in automatic summary', () => {
        const nestedRecipe = createRecipe({
            servings: 2,
            totalCalories: 300,
            totalProteins: 30,
            totalFats: 12,
            totalCarbs: 40,
            totalFiber: 6,
            totalAlcohol: 0,
        });
        const stepsArray = createStepsNutritionState([
            [
                {
                    amount: 1,
                    food: null,
                    nestedRecipe,
                },
            ],
        ]);

        const summary = facade.calculateAutoSummary(stepsArray);

        expect(summary).toEqual({
            calories: 150,
            proteins: 15,
            fats: 6,
            carbs: 20,
            fiber: 3,
            alcohol: 0,
        });
    });

    it('adds product and nested recipe nutrients across steps before rounding the totals', () => {
        const food = { ...createNutritionProduct(), alcoholPerBase: 1.02 };
        const nestedRecipe = createRecipe({
            servings: 5,
            totalCalories: 300,
            totalProteins: 30,
            totalFats: 12,
            totalCarbs: 40,
            totalFiber: 6,
            totalAlcohol: 3.01,
        });
        const steps = createStepsNutritionState([[{ food, amount: 20, nestedRecipe: null }], [{ food: null, amount: 2, nestedRecipe }]]);

        // The steps contribute 0.204 and 1.204 grams of alcohol. Rounding each step would lose 0.01 g.
        expect(facade.calculateAutoSummary(steps)).toEqual({
            calories: 160,
            proteins: 14,
            fats: 5.8,
            carbs: 20,
            fiber: 3,
            alcohol: 1.41,
        });
    });
});

type TestIngredientSelectionTarget = RecipeIngredientSelectionTarget & {
    value: IngredientFormValues;
};

type TestIngredientNutritionInput = {
    amount: number | null;
    food: IngredientFormValues['food'];
    nestedRecipe: IngredientFormValues['nestedRecipe'];
};

function createIngredientSelectionTarget(): TestIngredientSelectionTarget {
    const target: TestIngredientSelectionTarget = {
        patchValue: value => {
            target.value = { ...target.value, ...value };
        },
        value: {
            amount: null,
            food: null,
            productId: null,
            foodName: null,
            nestedRecipe: null,
            nestedRecipeId: null,
            nestedRecipeName: null,
        },
    };

    return target;
}

function createStepsNutritionState(steps: ReadonlyArray<readonly TestIngredientNutritionInput[]>): RecipeStepsNutritionState {
    return steps.map(ingredients => ({
        title: null,
        imageUrl: null,
        description: 'Step',
        ingredients: ingredients.map(createIngredientNutritionState),
    }));
}

function createIngredientNutritionState(input: TestIngredientNutritionInput): IngredientFormValues {
    const food = input.food;
    const nestedRecipe = input.nestedRecipe;

    return {
        amount: input.amount,
        food,
        productId: food?.id ?? null,
        foodName: getIngredientNutritionName(food, nestedRecipe),
        nestedRecipe,
        nestedRecipeId: nestedRecipe?.id ?? null,
        nestedRecipeName: nestedRecipe?.name ?? null,
    };
}

function getIngredientNutritionName(food: IngredientFormValues['food'], nestedRecipe: IngredientFormValues['nestedRecipe']): string | null {
    if (food !== null) {
        return food.name;
    }

    return nestedRecipe?.name ?? null;
}

function createNutritionProduct(): NonNullable<IngredientFormValues['food']> {
    return {
        id: entityId<'product'>('product-1'),
        name: 'Ingredient',
        baseUnit: MeasurementUnit.G,
        baseAmount: DEFAULT_NUTRITION_BASE_AMOUNT,
        defaultPortionAmount: PRODUCT_DEFAULT_PORTION_AMOUNT,
        productType: ProductType.Fruit,
        barcode: null,
        brand: null,
        category: null,
        description: null,
        imageUrl: null,
        caloriesPerBase: 200,
        proteinsPerBase: 10,
        fatsPerBase: 5,
        carbsPerBase: 20,
        fiberPerBase: 3,
        alcoholPerBase: 0,
        usageCount: 0,
        visibility: ProductVisibility.Private,
        createdAt: new Date(),
        isOwnedByCurrentUser: true,
        qualityScore: APPLE_QUALITY_SCORE,
        qualityGrade: 'yellow',
    };
}

function createRecipe(overrides: Partial<Recipe> = {}): Recipe {
    return {
        id: entityId<'recipe'>('recipe-1'),
        name: 'Nested recipe',
        description: null,
        comment: null,
        category: null,
        imageUrl: null,
        imageAssetId: null,
        prepTime: null,
        cookTime: null,
        servings: 1,
        visibility: RecipeVisibility.Public,
        usageCount: 0,
        createdAt: utcInstant(new Date().toISOString()),
        isOwnedByCurrentUser: true,
        totalCalories: null,
        totalProteins: null,
        totalFats: null,
        totalCarbs: null,
        totalFiber: null,
        totalAlcohol: null,
        isNutritionAutoCalculated: true,
        steps: [],
        ...overrides,
    };
}

describe('RecipeManageFacade nutrition boundaries', () => {
    it.each([
        { value: TOTAL_NUTRIENT, mode: 'recipe', servings: SERVING_COUNT, portion: TOTAL_NUTRIENT, total: TOTAL_NUTRIENT },
        { value: TOTAL_NUTRIENT, mode: 'portion', servings: SERVING_COUNT, portion: PORTION_NUTRIENT, total: SCALED_NUTRIENT },
        { value: null, mode: 'portion', servings: SERVING_COUNT, portion: 0, total: 0 },
        { value: undefined, mode: 'portion', servings: SERVING_COUNT, portion: 0, total: 0 },
        { value: Number.NaN, mode: 'recipe', servings: SERVING_COUNT, portion: 0, total: 0 },
        { value: Number.POSITIVE_INFINITY, mode: 'portion', servings: SERVING_COUNT, portion: 0, total: 0 },
        { value: TOTAL_NUTRIENT, mode: 'portion', servings: 0, portion: TOTAL_NUTRIENT, total: TOTAL_NUTRIENT },
        { value: TOTAL_NUTRIENT, mode: 'portion', servings: -1, portion: TOTAL_NUTRIENT, total: TOTAL_NUTRIENT },
        { value: TOTAL_NUTRIENT, mode: 'portion', servings: Number.NaN, portion: TOTAL_NUTRIENT, total: TOTAL_NUTRIENT },
        { value: TOTAL_NUTRIENT, mode: 'portion', servings: Number.POSITIVE_INFINITY, portion: TOTAL_NUTRIENT, total: TOTAL_NUTRIENT },
    ] as const)('scales $value in $mode mode with $servings servings', ({ value, mode, servings, portion, total }) => {
        expect(facade.fromRecipeTotal(value, mode, servings)).toBe(portion);
        expect(facade.toRecipeTotal(value, mode, servings)).toBe(total);
    });

    it('preserves explicit zero totals and falls back only for missing nutrients', () => {
        const fallback = { calories: 120, proteins: 4, fats: 3, carbs: 2, fiber: 1, alcohol: 0 };
        expect(facade.getSummaryFromRecipe(createRecipe({ totalCalories: 0 }), fallback)).toEqual({ ...fallback, calories: 0 });
        expect(facade.getSummaryFromRecipe(null, fallback)).toEqual({ calories: 0, proteins: 0, fats: 0, carbs: 0, fiber: 0, alcohol: 0 });
    });

    it('ignores empty and nonpositive ingredients without poisoning the total', () => {
        const empty = { calories: 0, proteins: 0, fats: 0, carbs: 0, fiber: 0, alcohol: 0 };
        expect(facade.calculateAutoSummary([])).toEqual(empty);
        const steps = createStepsNutritionState([
            [null, 0, -1].map(amount => ({ food: createNutritionProduct(), nestedRecipe: null, amount })),
        ]);
        expect(facade.calculateAutoSummary(steps)).toEqual(empty);
        expect(facade.calculateAutoSummary(createStepsNutritionState([[{ food: null, nestedRecipe: null, amount: 1 }]]))).toEqual(empty);
    });

    it('replaces a product with a nested recipe without retaining product identity', () => {
        const patchValue = vi.fn();
        const nested = createRecipe();
        facade.applyItemSelection({ patchValue }, { type: 'Recipe', recipe: nested });
        expect(patchValue).toHaveBeenCalledWith({
            textName: null,
            amountText: null,
            food: null,
            productId: null,
            foodName: nested.name,
            nestedRecipe: nested,
            nestedRecipeId: nested.id,
            nestedRecipeName: nested.name,
            amount: 1,
        });
    });

    it.each([true, false, null, undefined])('requires explicit confirmation to discard changes: %s', async result => {
        dialogService.open.mockReturnValue({ afterClosed: () => of(result) });
        expect(await facade.confirmDiscardChangesAsync({ title: 'Discard', message: 'Unsaved changes' })).toBe(result === true);
    });

    it('returns to the recipe list on cancel outside a dialog', async () => {
        await facade.cancelManageAsync();
        expect(navigationService.navigateToRecipeListAsync).toHaveBeenCalledTimes(1);
    });
});

const recoveryRecipe = {
    name: 'Recipe',
    steps: [],
    servings: 1,
    cookTime: 1,
    prepTime: 0,
    visibility: RecipeVisibility.Public,
    calculateNutritionAutomatically: true,
};

describe('RecipeManageFacade create retry', () => {
    it('keeps the same suggestion key across retry and commits only after confirmation', () => {
        const key = 'suggestion-action';
        const draft = { ...recoveryRecipe, visibility: RecipeVisibility.Private };
        const committed = vi.fn();
        const subscription = facade.committed$.subscribe(committed);
        recipeService.create.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })));
        facade.addRecipe(draft, key);
        expect(recipeService.create).toHaveBeenCalledExactlyOnceWith(draft, key);
        expect(committed).not.toHaveBeenCalled();
        expect(navigationService.navigateToRecipeListAsync).not.toHaveBeenCalled();
        facade.addRecipe(draft, key);
        expect(recipeService.create).toHaveBeenCalledTimes(2);
        expect(recipeService.create).toHaveBeenLastCalledWith(draft, key);
        expect(committed).toHaveBeenCalledOnce();
        expect(navigationService.navigateToRecipeListAsync).toHaveBeenCalledOnce();
        subscription.unsubscribe();
    });

    it('blocks a duplicate create, shows the backend error and commits only the successful retry', () => {
        const pending = new Subject<Recipe>();
        recipeService.create.mockReturnValueOnce(pending);
        const committed = vi.fn();
        const subscription = facade.committed$.subscribe(committed);

        facade.addRecipe(recoveryRecipe);
        facade.addRecipe(recoveryRecipe);
        expect(recipeService.create).toHaveBeenCalledExactlyOnceWith(recoveryRecipe);
        expect(facade.isSubmitting()).toBe(true);

        pending.error({ error: { message: 'Backend failed' } });
        expect(facade.isSubmitting()).toBe(false);
        expect(facade.globalError()).toBe('Backend failed');
        expect(committed).not.toHaveBeenCalled();
        expect(navigationService.navigateToRecipeListAsync).not.toHaveBeenCalled();

        facade.addRecipe(recoveryRecipe);
        expect(recipeService.create).toHaveBeenCalledTimes(2);
        expect(recipeService.create).toHaveBeenLastCalledWith(recoveryRecipe);
        expect(facade.isSubmitting()).toBe(false);
        expect(facade.globalError()).toBeNull();
        expect(committed).toHaveBeenCalledOnce();
        expect(navigationService.navigateToRecipeListAsync).toHaveBeenCalledOnce();
        subscription.unsubscribe();
    });
});

describe('RecipeManageFacade error translations', () => {
    it('retranslates a rejected photo message and preserves verbatim server errors', async () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { RECIPE_PUBLICATION: { REPLACE_IMAGE: 'Replace photo' } });
        translate.setTranslation('ru', { RECIPE_PUBLICATION: { REPLACE_IMAGE: 'Замените фото' } });
        await firstValueFrom(translate.use('en'));
        recipeService.create
            .mockReturnValueOnce(throwError(() => ({ error: { error: 'Recipe.PublicationImageRequiresPrivateUpload' } })))
            .mockReturnValueOnce(throwError(() => ({ error: { message: 'RECIPE_PUBLICATION.REPLACE_IMAGE' } })));

        facade.addRecipe(recoveryRecipe);
        expect(facade.globalError()).toBe('Replace photo');
        await firstValueFrom(translate.use('ru'));
        expect(facade.globalError()).toBe('Замените фото');
        expect(recipeService.create).toHaveBeenCalledOnce();

        facade.addRecipe(recoveryRecipe);
        expect(facade.globalError()).toBe('RECIPE_PUBLICATION.REPLACE_IMAGE');
        await firstValueFrom(translate.use('en'));
        expect(facade.globalError()).toBe('RECIPE_PUBLICATION.REPLACE_IMAGE');
    });
});

describe('RecipeManageFacade stale edits', () => {
    it.each([undefined, null, ''])('keeps the draft and rejects an edit when the revision is %j', revision => {
        facade.updateRecipe(entityId<'recipe'>('r1'), recoveryRecipe, revision);

        expect(recipeService.update).not.toHaveBeenCalled();
        expect(facade.globalError()).toBe('FORM_ERRORS.EDIT_CONFLICT');
        expect(facade.isSubmitting()).toBe(false);
        expect(navigationService.navigateToRecipeListAsync).not.toHaveBeenCalled();
    });

    it.each([
        ['Recipe.Changed', 'FORM_ERRORS.EDIT_CONFLICT'],
        ['Product.MeasurementConflict', 'NUTRITION_COMPLETENESS.PRODUCT_CHANGED'],
    ])('keeps the recipe draft on %s without retrying', (code, expected) => {
        const error = new HttpErrorResponse({ status: HttpStatusCode.Conflict, error: { error: code } });
        recipeService.update.mockReturnValueOnce(throwError(() => error));
        facade.updateRecipe(entityId<'recipe'>('r1'), recoveryRecipe, 'seen');
        expect(facade.globalError()).toBe(expected);
        expect(recipeService.update).toHaveBeenCalledTimes(1);
        expect(facade.isSubmitting()).toBe(false);
    });
});

describe('RecipeManageFacade submission recovery', () => {
    it.each([
        null,
        undefined,
        'offline',
        [],
        { error: {} },
        new HttpErrorResponse({ status: HttpStatusCode.BadGateway, statusText: 'Bad Gateway', error: '<html>Bad gateway</html>' }),
    ])('uses a safe fallback error and permits update retry: %s', error => {
        recipeService.update.mockReturnValueOnce(throwError(() => error));
        facade.updateRecipe(entityId<'recipe'>('r1'), recoveryRecipe, 'seen');
        expect(facade.isSubmitting()).toBe(false);
        expect(facade.globalError()).toBe('FORM_ERRORS.UNKNOWN');
        expect(navigationService.navigateToRecipeListAsync).not.toHaveBeenCalled();
        facade.updateRecipe(entityId<'recipe'>('r1'), recoveryRecipe, 'seen');
        expect(facade.globalError()).toBeNull();
        expect(recipeService.update).toHaveBeenCalledTimes(2);
    });

    it('explains how to replace a publication photo rejected by the server and accepts the corrected save', () => {
        const id = entityId<'recipe'>('r1');
        const draft = { ...recoveryRecipe, imageAssetId: entityId<'image-asset'>('public-cover') };
        const replacement = { ...recoveryRecipe, imageAssetId: entityId<'image-asset'>('private-cover') };
        const rejected = new HttpErrorResponse({
            status: HttpStatusCode.BadRequest,
            error: {
                error: 'Recipe.PublicationImageRequiresPrivateUpload',
                message: 'Upload new public recipe photos through the recipe editor.',
            },
        });
        recipeService.update.mockReturnValueOnce(throwError(() => rejected));
        facade.updateRecipe(id, draft, 'seen');
        expect(facade.globalError()).toBe('RECIPE_PUBLICATION.REPLACE_IMAGE');
        expect(facade.isSubmitting()).toBe(false);
        expect(navigationService.navigateToRecipeListAsync).not.toHaveBeenCalled();

        facade.updateRecipe(id, replacement, 'seen');
        expect(recipeService.update.mock.calls).toEqual([
            [id, draft, 'seen'],
            [id, replacement, 'seen'],
        ]);
        expect(facade.globalError()).toBeNull();
    });

    it('prevents a duplicate update', () => {
        facade.isSubmitting.set(true);
        facade.updateRecipe(entityId<'recipe'>('r1'), recoveryRecipe, 'seen');
        expect(recipeService.update).not.toHaveBeenCalled();
    });

    it('shows a localized connection error and allows retry after an offline save', () => {
        recipeService.update.mockReturnValueOnce(throwError(() => ({ status: 0, error: { message: 'Failed to fetch' } })));
        facade.updateRecipe(entityId<'recipe'>('r1'), recoveryRecipe, 'seen');
        expect(facade.globalError()).toBe('FORM_ERRORS.SAVE_CONNECTION');
        expect(facade.isSubmitting()).toBe(false);
        facade.updateRecipe(entityId<'recipe'>('r1'), recoveryRecipe, 'seen');
        expect(recipeService.update).toHaveBeenCalledTimes(2);
        expect(facade.globalError()).toBeNull();
    });

    it('returns a saved recipe to the caller when used in a dialog', async () => {
        const close = vi.fn();
        const scoped = TestBed.runInInjectionContext(() => {
            const injector = Injector.create({
                providers: [RecipeManageFacade, { provide: FdUiDialogRef, useValue: { close } }],
                parent: TestBed.inject(Injector),
            });
            return injector.get(RecipeManageFacade);
        });
        scoped.addRecipe(recoveryRecipe);
        await waitForAsyncTasksAsync();
        expect(close).toHaveBeenCalledWith({ id: 'recipe-1', name: 'Recipe' });
        expect(navigationService.navigateToRecipeListAsync).not.toHaveBeenCalled();
        await scoped.cancelManageAsync();
        expect(close).toHaveBeenLastCalledWith(null);
    });
});

const TOTAL_NUTRIENT = 120;
const SCALED_NUTRIENT = 360;
const PORTION_NUTRIENT = 40;
const SERVING_COUNT = 3;

describe('RecipeManageFacade nutrition fallback', () => {
    it('preserves recipe totals when transferring automatic nutrition to manual portions', () => {
        const recipeCalories = 280;
        const portion = facade.fromRecipeTotal(recipeCalories, 'portion', SERVING_COUNT);
        expect(facade.toRecipeTotal(portion, 'portion', SERVING_COUNT)).toBe(recipeCalories);
    });

    it('rounds nutrition without introducing floating-point tails', () => {
        const input = 1.234;
        const rounded = 1.23;
        expect(facade.roundNutritionValue(input)).toBe(rounded);
    });

    it('normalizes invalid nested-recipe servings and absent totals', () => {
        const nestedRecipe = createRecipe({ servings: 0, totalCalories: 120 });
        const summary = facade.calculateAutoSummary(createStepsNutritionState([[{ food: null, nestedRecipe, amount: 2 }]]));
        expect(summary).toEqual({ calories: 240, proteins: 0, fats: 0, carbs: 0, fiber: 0, alcohol: 0 });
    });
});
