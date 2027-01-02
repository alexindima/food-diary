import { provideHttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { firstValueFrom, type Observable, of, Subject } from 'rxjs';
import { assert, describe, expect, it, vi } from 'vitest';

import { stubScrollIntoView } from '../../../../../../testing/dom-testing';
import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { recipeFromSdk } from '../../../../../shared/api/sdk/recipe-sdk.mapper';
import { DEVELOPMENT_SCREENS, type DevelopmentScreen } from '../../../../../shared/development/development-tools';
import type { ItemSelection } from '../../../../../shared/dialogs/item-select-dialog/item-select-dialog-lib/item-select-dialog.types';
import { ImageUploadFacade } from '../../../../../shared/lib/image-upload.facade';
import { MANUAL_NUTRITION_MAX_CALORIES, MANUAL_NUTRITION_MAX_NUTRIENT } from '../../../../../shared/lib/nutrition.constants';
import { imageSelection } from '../../../../../shared/models/image-upload.data';
import { MeasurementUnit, type Product, ProductType, ProductVisibility } from '../../../../../shared/models/product.data';
import { type Recipe, type RecipeDto, RecipeVisibility } from '../../../../../shared/models/recipe.data';
import type { RecipeImportResult } from '../../../../../shared/models/recipe-import.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { RecipeDevelopmentDraft } from '../../../contracts/recipe-development-draft';
import { RecipeSuggestion } from '../../../contracts/recipe-suggestion';
import { RecipeManageFacade, type RecipeNutritionSummary } from '../../../lib/recipe-manage.facade';
import { RECIPE_IMPORT_PREVIEW } from '../recipe-import-preview/recipe-import-preview';
import { prepareRecipeImport } from '../recipe-manage-lib/recipe-import-merge';
import type { IngredientFormValues, RecipeFormValues } from '../recipe-manage-lib/recipe-manage.types';
import {
    createRecipeIngredientValue,
    createRecipeStepValue,
    RECIPE_TEXT_AMOUNT_MAX_LENGTH,
} from '../recipe-manage-lib/recipe-manage-form.mapper';
import { RecipeReviewComponent } from '../recipe-review/recipe-review';
import { RecipeYieldComponent } from '../recipe-yield/recipe-yield';
import { RecipeManageComponent } from './recipe-manage';

const RECIPE_ID = 'recipe-1';
const UPDATED_RECIPE_NAME = 'Updated recipe';
const DEFAULT_SERVINGS = 2;
const DEFAULT_COOK_TIME = 20;
const UPDATED_COOK_TIME = 35;
const PRODUCT_DEFAULT_AMOUNT = 100;
const SMALL_VALID_INGREDIENT_AMOUNT = 0.001;
const REIMPORT_SECOND_INGREDIENT_AMOUNT = 50;
const REIMPORT_ATTEMPTS = 3;
const SELECTED_PRODUCT_DEFAULT_AMOUNT = 150;
const SUMMARY_CALORIES = 300;
const SUMMARY_PROTEINS = 20;
const SUMMARY_FATS = 10;
const SUMMARY_CARBS = 30;
const SUMMARY_FIBER = 5;
const SUMMARY_ALCOHOL = 0;
const MANUAL_CALORIES = 100;
const MANUAL_PROTEINS = 10;
const MANUAL_FATS = 5;
const MANUAL_CARBS = 15;
const MANUAL_FIBER = 2;
const PRODUCT_CALORIES = 200;
const IMPORTED_RECIPE_CALORIES = 2525;
const IMPORTED_SERVING_CALORIES = 505;
const RECIPE_NAME_LIMIT = 256;
const RECIPE_OPTIONAL_TEXT_LIMIT = 2048;
const RECIPE_INSTRUCTION_LIMIT = 4000;
const RECIPE_STEP_TITLE_LIMIT = 256;
const RECIPE_INT_MAX = 2_147_483_647;
const FRACTIONAL_RECIPE_MINUTES = 1.5;
const HALF_SERVING = 0.5;
const RECIPE_INGREDIENT_AMOUNT_LIMIT = 1_000_000;

const previewImport = vi.fn(
    async (...[draft, current]: Parameters<typeof prepareRecipeImport>): Promise<ReturnType<typeof prepareRecipeImport>['draft'] | null> =>
        firstValueFrom(of(prepareRecipeImport(draft, current).draft)),
);
type RecipeManageFacadeMock = {
    committed$: Subject<void>;
    preparePublicationAsync: ReturnType<typeof vi.fn>;
    preferredLanguage: ReturnType<typeof signal<string>>;
    confirmRecipeLanguageAsync: ReturnType<typeof vi.fn>;
    globalError: ReturnType<typeof signal<string | null>>;
    isSubmitting: ReturnType<typeof signal<boolean>>;
    addRecipe: ReturnType<typeof vi.fn>;
    applyItemSelection: ReturnType<typeof vi.fn>;
    calculateAutoSummary: ReturnType<typeof vi.fn>;
    cancelManageAsync: ReturnType<typeof vi.fn>;
    confirmDiscardChangesAsync: ReturnType<typeof vi.fn>;
    clearGlobalError: ReturnType<typeof vi.fn>;
    fromRecipeTotal: ReturnType<typeof vi.fn>;
    getSummaryFromRecipe: ReturnType<typeof vi.fn>;
    openItemSelectionDialog: ReturnType<typeof vi.fn>;
    roundNutritionValue: ReturnType<typeof vi.fn>;
    setGlobalError: ReturnType<typeof vi.fn>;
    toRecipeTotal: ReturnType<typeof vi.fn>;
    updateRecipe: ReturnType<typeof vi.fn>;
};

type RecipeManageSetup = {
    component: RecipeManageComponent;
    facade: RecipeManageFacadeMock;
    fixture: ComponentFixture<RecipeManageComponent>;
};

const EMPTY_SUMMARY: RecipeNutritionSummary = {
    calories: 0,
    proteins: 0,
    fats: 0,
    carbs: 0,
    fiber: 0,
    alcohol: 0,
};

const FILLED_SUMMARY: RecipeNutritionSummary = {
    calories: SUMMARY_CALORIES,
    proteins: SUMMARY_PROTEINS,
    fats: SUMMARY_FATS,
    carbs: SUMMARY_CARBS,
    fiber: SUMMARY_FIBER,
    alcohol: SUMMARY_ALCOHOL,
};

describe('RecipeManageComponent publication feedback', () => {
    it.each([
        {
            scenario: 'automatic image replacement guidance',
            status: 'ChangesRequested',
            reason: 'ReplaceImage',
            expectedReason: 'RECIPE_PUBLICATION.REPLACE_IMAGE',
        },
        {
            scenario: 'the reviewer note',
            status: 'ChangesRequested',
            reason: 'Please replace the cover with the plated dish.',
            expectedReason: 'Please replace the cover with the plated dish.',
        },
        { scenario: 'a changes request without a reason', status: 'ChangesRequested', reason: null, expectedReason: null },
        { scenario: 'a pending review without a reason', status: 'Pending', reason: null, expectedReason: null },
    ] as const)('renders $scenario in the publication notice', async ({ status, reason, expectedReason }) => {
        const { fixture } = await setupComponentAsync();
        const recipe = recipeFromSdk({
            id: RECIPE_ID,
            name: 'Initial recipe',
            servings: DEFAULT_SERVINGS,
            visibility: RecipeVisibility.Public,
            usageCount: 0,
            createdAt: '2026-01-01T00:00:00Z',
            isOwnedByCurrentUser: true,
            isNutritionAutoCalculated: true,
            steps: [{ id: 'step-1', stepNumber: 1, instruction: 'Cook', ingredients: [] }],
            publicationStatus: status,
            publicationReason: reason,
        });
        fixture.componentRef.setInput('recipe', recipe);
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const notice = host.querySelector<HTMLDivElement>('.recipe-manage__form > div[role="status"]');
        const detail = notice?.querySelector('p');
        if (notice === null || detail === undefined || detail === null) {
            throw new Error('Expected the mounted recipe publication notice and reason');
        }
        expect(notice.hidden).toBe(false);
        expect(notice.textContent).toContain(`RECIPE_PUBLICATION.${status}`);
        expect(detail.hidden).toBe(expectedReason === null);
        expect(detail.textContent.trim()).toBe(expectedReason ?? '');
    });
});

describe('RecipeManageComponent form population', () => {
    it('should create one empty step for new recipes', async () => {
        const { component } = await setupComponentAsync();

        expect(component['steps']).toHaveLength(1);
        expect(component['steps'][0]?.ingredients.length).toBe(0);
    });

    it('should repopulate the form when recipe input is refreshed with the same id', async () => {
        const { component, fixture } = await setupComponentAsync();
        const recipe = createRecipe({ name: 'Initial recipe', cookTime: DEFAULT_COOK_TIME });
        const updatedRecipe = createRecipe({ name: UPDATED_RECIPE_NAME, cookTime: UPDATED_COOK_TIME });

        fixture.componentRef.setInput('recipe', recipe);
        fixture.detectChanges();
        expect(component['recipeFormModel']().name).toBe('Initial recipe');

        fixture.componentRef.setInput('recipe', updatedRecipe);
        fixture.detectChanges();

        expect(component['recipeFormModel']().name).toBe(UPDATED_RECIPE_NAME);
        expect(component['recipeFormModel']().cookTime).toBe(UPDATED_COOK_TIME);
    });

    it('retains a typed draft when coalesced input updates return to the same recipe', async () => {
        const { fixture } = await setupComponentAsync();
        const storedRecipe = createRecipe({ name: 'Stored recipe' });
        const draftName = 'My unsaved recipe';
        const nameSelector = 'fd-recipe-basic-info fd-ui-input input';
        fixture.componentRef.setInput('recipe', storedRecipe);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const nameInput = host.querySelector<HTMLInputElement>(nameSelector);
        if (nameInput === null) {
            throw new Error('Expected the rendered recipe name field');
        }
        expect(nameInput.value).toBe(storedRecipe.name);

        nameInput.value = draftName;
        nameInput.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        fixture.componentRef.setInput('recipe', createRecipe({ name: UPDATED_RECIPE_NAME }));
        fixture.componentRef.setInput('recipe', storedRecipe);
        fixture.detectChanges();

        expect(host.querySelector<HTMLInputElement>(nameSelector)?.value).toBe(draftName);
    });
});

describe('RecipeManageComponent language checks', () => {
    it('shows the saved manual calculation mode when editing a recipe', async () => {
        const { component, fixture } = await setupComponentAsync();
        const recipe = createRecipe({ isNutritionAutoCalculated: false, manualCalories: 280, totalCalories: 280, totalProteins: 10 });
        fixture.componentRef.setInput('recipe', recipe);
        fixture.detectChanges();
        expect(component['nutritionMode']()).toBe('manual');
        expect(component['recipeFormModel']().calculateNutritionAutomatically).toBe(false);
        expect(component['totalCalories']()).toBe(recipe.totalCalories);
    });

    it.each(['keep', 'change', undefined] as const)('handles a language mismatch choice: %s', async choice => {
        const { component, facade, fixture } = await setupComponentAsync();
        patchValidManualRecipe(component);
        component['patchRecipeFormModel']({
            language: 'ru',
            description:
                'Heat the oil in a large pan, then add the chopped vegetables and cook until soft. Stir with a wooden spoon and serve with fresh bread.',
        });
        facade.confirmRecipeLanguageAsync.mockResolvedValue(choice);
        component['onSubmit']();
        await fixture.whenStable();
        expect(facade.confirmRecipeLanguageAsync).toHaveBeenCalledWith('en', 'ru');
        if (choice === undefined) {
            expect(facade.addRecipe).not.toHaveBeenCalled();
        } else {
            expect(facade.addRecipe).toHaveBeenCalledWith(
                expect.objectContaining({ language: choice === 'change' ? 'en' : 'ru', languageConfirmed: choice === 'keep' }),
            );
            component['onSubmit']();
            await fixture.whenStable();
            expect(facade.confirmRecipeLanguageAsync).toHaveBeenCalledTimes(1);
        }
    });
});

describe('RecipeManageComponent text validation', () => {
    it.each([
        { label: 'whitespace name', patch: { name: ' \t\n ' } },
        { label: 'overlong name', patch: { name: 'R'.repeat(RECIPE_NAME_LIMIT + 1) } },
        { label: 'overlong description', patch: { description: 'D'.repeat(RECIPE_OPTIONAL_TEXT_LIMIT + 1) } },
        { label: 'overlong comment', patch: { comment: 'C'.repeat(RECIPE_OPTIONAL_TEXT_LIMIT + 1) } },
    ])('blocks $label before making a recipe request', async ({ patch }) => {
        const { component, facade, fixture } = await setupComponentAsync();
        patchValidManualRecipe(component);
        component['patchRecipeFormModel'](patch);

        expect(component['recipeSignalForm']().invalid()).toBe(true);
        component['onSubmit']();
        await fixture.whenStable();

        expect(facade.addRecipe).not.toHaveBeenCalled();
    });

    it('accepts maximum-length recipe text and cleared optional fields', async () => {
        const { component } = await setupComponentAsync();
        patchValidManualRecipe(component);
        component['patchRecipeFormModel']({
            name: 'R'.repeat(RECIPE_NAME_LIMIT),
            description: 'D'.repeat(RECIPE_OPTIONAL_TEXT_LIMIT),
            comment: 'C'.repeat(RECIPE_OPTIONAL_TEXT_LIMIT),
        });
        expect(component['recipeSignalForm']().invalid()).toBe(false);
        component['patchRecipeFormModel']({ description: null, comment: null });
        expect(component['recipeSignalForm']().invalid()).toBe(false);
    });
});

describe('Recipe editor sections and review', () => {
    it('reviews ingredients in their own units and skips empty instructions', async () => {
        const { component, fixture } = await setupComponentAsync();
        patchValidRecipeBase(component);
        component['changeSection']('review');
        expect(component['nextSection']()).toBe('review');
        fixture.detectChanges();
        const review = fixture.debugElement.query(By.directive(RecipeReviewComponent)).injector.get(RecipeReviewComponent);
        expect(review['photos']()).toEqual([]);
        expect(review['instructions']().map(item => item.description)).toEqual(['Cook']);
        const recipe = component['recipeFormModel']();
        const nested = createRecipeIngredientValue({ nestedRecipeId: 'sauce', nestedRecipeName: 'Sauce', amount: 1 });
        const salt = createRecipeIngredientValue({ textName: 'Salt', amountText: 'pinch' });
        patchRecipeSignalAndLegacyValues(component, {
            imageUrl: imageSelection('/local.jpg', null),
            steps: [...recipe.steps, { ...createRecipeStepValue(), ingredients: [nested, salt] }],
        });
        fixture.detectChanges();
        expect(review['ingredients']().map(row => row.unit)).toEqual([
            'PRODUCT_AMOUNT_UNITS_SHORT.G',
            'RECIPE_MANAGE.STEP_SERVINGS_UNIT',
            '',
        ]);
        expect(review['instructions']()).toHaveLength(1);
        expect(review['photos']()).toHaveLength(1);
        review.editSection.emit('ingredients');
        expect(component['section']()).toBe('ingredients');
    });
    it('keeps the last step and freezes changes during photo uploads', async () => {
        const { component } = await setupComponentAsync();
        component['removeStep'](0);
        expect(component['steps']).toHaveLength(1);
        component['addStep']();
        component['stepPhotosUploading'].set(true);
        component['removeStep'](0);
        component['changeSection']('ingredients');
        expect(component['steps']).toHaveLength(2);
        expect(component['section']()).toBe('main');
    });
    it('blocks review for invalid input even when the user switches sections before focus is restored', async () => {
        const { component, fixture } = await setupComponentAsync();
        component['changeSection']('review');
        expect(component['section']()).toBe('main');
        component['changeSection']('ingredients');
        fixture.detectChanges();
        expect(component['section']()).toBe('ingredients');
    });
    it('rejects nonfinite weights, marks the field after editing and restores whole servings', async () => {
        const { component, fixture } = await setupComponentAsync();
        const editor = fixture.debugElement.query(By.directive(RecipeYieldComponent)).injector.get(RecipeYieldComponent);
        const form = component['recipeSignalForm'];
        form.cookedWeightGrams().value.set(Number.NaN);
        expect(editor['weightError']()).toBeNull();
        form.cookedWeightGrams().markAsDirty();
        expect(editor['weightError']()).toBe('RECIPE_MANAGE.EDITOR.WEIGHT_ERROR');
        const fractionalServing = 1.5;
        form.servings().value.set(fractionalServing);
        editor['adjust'](1);
        expect(form.servings().value()).toBe(1);
        editor['adjust'](1);
        expect(form.servings().value()).toBe(2);
        expect(form.servings().touched()).toBe(true);
        expect(form.servings().dirty()).toBe(true);
    });
});

describe('Recipe editor validation during step changes', () => {
    it('blocks review until the first step is created in an empty draft', async () => {
        const { component, facade } = await setupComponentAsync();
        patchValidRecipeBase(component);
        patchRecipeSignalAndLegacyValues(component, { steps: [] });
        component['pickIngredient']();
        component['addTextIngredient']();
        component['changeSection']('review');
        expect(component['section']()).toBe('main');
        expect(component['steps']).toEqual([]);
        expect(facade.addRecipe).not.toHaveBeenCalled();
    });
    it.each([true, false])('skips focusing a removed ingredient input, removed step=%s', async removeStep => {
        const { component, fixture } = await setupComponentAsync();
        patchValidRecipeBase(component);
        component['addStep']();
        component['onStepDescriptionChange']({ stepIndex: 1, value: 'Serve' });
        component['addIngredientToStep'](1);
        component['changeSection']('review');
        expect(component['section']()).toBe('ingredients');
        if (removeStep) {
            component['removeStep'](1);
        } else {
            component['removeIngredientFromStep']({ stepIndex: 1, ingredientIndex: 0 });
        }
        const active = document.activeElement;
        fixture.detectChanges();
        expect(document.activeElement).toBe(active);
        // Removing a step reassigns its ingredients to the first step. Removing the ingredient itself clears the error.
        expect(component['steps'][0]?.ingredients).toHaveLength(removeStep ? 2 : 1);
        expect(component['areStepsValid']()).toBe(!removeStep);
    });
});

describe('Recipe editor ingredient picker', () => {
    it('adds a mixed selection once in order with the chosen product quantity and recipe servings', async () => {
        const milk = createProduct({ name: 'Milk', baseUnit: MeasurementUnit.ML });
        const sauce = createRecipe({ name: 'Sauce' });
        const items = [
            { type: 'Product', product: milk, amount: SELECTED_PRODUCT_DEFAULT_AMOUNT },
            { type: 'Recipe', recipe: sauce, amount: HALF_SERVING },
        ];
        const { component, facade } = await setupComponentAsync({
            openItemSelectionDialog: vi.fn().mockReturnValue(of({ type: 'Multiple', items })),
        });
        component['recipeSignalForm'].name().value.set(UPDATED_RECIPE_NAME);
        facade.calculateAutoSummary.mockClear();
        component['pickIngredient']();
        expect(facade.openItemSelectionDialog).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                multiple: true,
                contextName: UPDATED_RECIPE_NAME,
                maxAmount: RECIPE_INGREDIENT_AMOUNT_LIMIT,
            }),
        );
        expect(component['steps'][0]?.ingredients).toMatchObject([
            { productId: milk.id, food: milk, foodName: milk.name, amount: SELECTED_PRODUCT_DEFAULT_AMOUNT },
            { nestedRecipeId: sauce.id, nestedRecipe: sauce, foodName: sauce.name, amount: HALF_SERVING },
        ]);
        expect(component['recipeSignalForm']().dirty()).toBe(true);
        expect(facade.calculateAutoSummary).toHaveBeenCalledOnce();
    });

    it('seeds a text ingredient search with its name and a compatible unit without mutating the row on cancel', async () => {
        const { component, facade } = await setupComponentAsync({ openItemSelectionDialog: vi.fn().mockReturnValue(of(null)) });
        component['addTextIngredient']();
        const row = { stepIndex: 0, ingredientIndex: 0 };
        component['onIngredientTextChange']({ ...row, field: 'textName', value: 'Milk' });
        component['onIngredientTextChange']({ ...row, field: 'amountText', value: '150 ml' });
        component['onProductSelectClick']({ ...row, itemType: 'Product' });
        expect(facade.openItemSelectionDialog).toHaveBeenCalledWith(
            expect.objectContaining({
                initialTab: 'Product',
                lockInitialTab: true,
                initialQuery: 'Milk',
                requiredUnit: MeasurementUnit.ML,
                initialAmount: SELECTED_PRODUCT_DEFAULT_AMOUNT,
            }),
        );
        expect(component['steps'][0]?.ingredients).toMatchObject([{ textName: 'Milk', amountText: '150 ml' }]);
    });
});

describe('Recipe editor ingredient controls', () => {
    it('only appends a product on confirmed selection and moves it without changing other steps', async () => {
        const selection: ItemSelection = { type: 'Product', product: createProduct() };
        const { component, facade } = await setupComponentAsync({
            openItemSelectionDialog: vi.fn().mockReturnValueOnce(of(null)).mockReturnValueOnce(of(selection)),
        });
        component['pickIngredient']();
        expect(component['steps'][0]?.ingredients).toHaveLength(0);
        component['pickIngredient']();
        expect(component['steps'][0]?.ingredients).toHaveLength(1);
        expect(facade.applyItemSelection).toHaveBeenCalledWith(expect.anything(), selection, component['steps'][0]?.ingredients[0]);
        component['addStep']();
        component['addStep']();
        const before = component['steps'][2];
        component['assignIngredient']({ stepIndex: 0, ingredientIndex: 0, target: 1 });
        expect(component['steps'][0]?.ingredients).toHaveLength(0);
        expect(component['steps'][1]?.ingredients).toHaveLength(1);
        expect(component['steps'][2]).toBe(before);
        facade.calculateAutoSummary.mockClear();
        component['assignIngredient']({ stepIndex: 1, ingredientIndex: 0, target: 1 });
        expect(facade.calculateAutoSummary).not.toHaveBeenCalled();
    });
    it('adds a text row and reports an overlong imported amount on blur', async () => {
        const { component, facade } = await setupComponentAsync();
        component['addTextIngredient']();
        expect(facade.applyItemSelection).toHaveBeenCalledWith(
            expect.anything(),
            { type: 'Text', name: '' },
            component['steps'][0]?.ingredients[0],
        );
        const row = { stepIndex: 0, ingredientIndex: 0 };
        component['onIngredientTextChange']({ ...row, field: 'textName', value: 'Salt' });
        component['onIngredientTextChange']({ ...row, field: 'amountText', value: 'x'.repeat(RECIPE_TEXT_AMOUNT_MAX_LENGTH + 1) });
        component['onStepFieldBlur']({ ...row, field: 'amount' });
        expect(component['stepListItems']()[0]?.state.ingredients[0]?.amount.error).toBe('FORM_ERRORS.MAX_LENGTH');
    });
    it('opens at most one import preview at a time', async () => {
        const { component } = await setupComponentAsync();
        previewImport.mockClear();
        component['onImportTextChange']('Toast\nSteps:\nToast bread');
        const first = component['applyImportDraftAsync']();
        await component['applyImportDraftAsync']();
        await first;
        expect(previewImport).toHaveBeenCalledOnce();
    });
});

describe('RecipeManageComponent cooked weight', () => {
    it('accepts a private ingredient-only recipe and stores the measured yield without changing the ingredient amount', async () => {
        const { component, facade, fixture } = await setupComponentAsync();
        patchValidRecipeBase(component);
        patchFirstStep(component, { description: '' });
        patchRecipeSignalAndLegacyValues(component, { servings: 3, cookedWeightGrams: 420.5 });
        component['onSubmit']();
        await fixture.whenStable();
        expect(facade.addRecipe).toHaveBeenCalledWith(
            expect.objectContaining({
                cookedWeightGrams: 420.5,
                servings: 3,
                steps: [expect.objectContaining({ ingredients: [expect.objectContaining({ amount: PRODUCT_DEFAULT_AMOUNT })] })],
            }),
        );
    });

    it('hydrates and explicitly clears the cooked weight when editing', async () => {
        const { component, fixture } = await setupComponentAsync();
        const cookedWeightGrams = 420;
        fixture.componentRef.setInput('recipe', createRecipe({ cookedWeightGrams }));
        fixture.detectChanges();
        expect(component['recipeFormModel']().cookedWeightGrams).toBe(cookedWeightGrams);
        patchRecipeSignalAndLegacyValues(component, { cookedWeightGrams: null });
        expect(component['prepareRecipeDto']().cookedWeightGrams).toBeNull();
    });

    it.each([{ cookedWeightGrams: 0 }, { cookedWeightGrams: -5 }, { cookedWeightGrams: 0.01 }, { cookedWeightGrams: 1_000_001 }])(
        'rejects an invalid cooked weight of $cookedWeightGrams grams',
        async ({ cookedWeightGrams }) => {
            const { component, facade } = await setupComponentAsync();
            patchValidRecipeBase(component);
            patchRecipeSignalAndLegacyValues(component, { cookedWeightGrams });
            component['onSubmit']();
            expect(component['recipeSignalForm'].cookedWeightGrams().invalid()).toBe(true);
            expect(facade.addRecipe).not.toHaveBeenCalled();
        },
    );
});

describe('RecipeManageComponent preview validation', () => {
    it('blocks missing manual calories even if the other nutrients are present', async () => {
        const { component, facade } = await setupComponentAsync();
        patchValidManualRecipe(component);
        patchRecipeSignalAndLegacyValues(component, { manualCalories: null });
        component['onSubmit']();
        expect(component['recipeSignalForm'].manualCalories().invalid()).toBe(true);
        expect(component['prepareRecipeDto']().manualCalories).toBeNull();
        expect(facade.addRecipe).not.toHaveBeenCalled();
    });

    it('validates the submitted nutrition totals again when the number of servings changes', async () => {
        const { component, facade, fixture } = await setupComponentAsync();
        patchValidManualRecipe(component);
        component['onNutritionScaleModeChange']('portion');
        patchRecipeNutritionValues(component, {
            manualCalories: MANUAL_NUTRITION_MAX_CALORIES / DEFAULT_SERVINGS,
            manualProteins: MANUAL_NUTRITION_MAX_NUTRIENT / DEFAULT_SERVINGS,
            manualFiber: MANUAL_NUTRITION_MAX_NUTRIENT / DEFAULT_SERVINGS,
        });
        expect(component['recipeSignalForm']().valid()).toBe(true);
        patchRecipeBasicValues(component, { servings: DEFAULT_SERVINGS + 1 });
        component['onSubmit']();
        fixture.detectChanges();
        expect(component['recipeSignalForm'].manualCalories().invalid()).toBe(true);
        expect(component['recipeSignalForm'].manualProteins().invalid()).toBe(true);
        expect(component['recipeSignalForm'].manualFiber().invalid()).toBe(true);
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('RECIPE_MANAGE.MANUAL_TOTAL_MAX');
        expect(facade.addRecipe).not.toHaveBeenCalled();
        patchRecipeBasicValues(component, { servings: DEFAULT_SERVINGS });
        expect(component['recipeSignalForm']().valid()).toBe(true);
    });

    it('ignores large calculated values until the user enables manual nutrition', async () => {
        const { component } = await setupComponentAsync({
            calculateAutoSummary: vi.fn().mockReturnValue({ ...FILLED_SUMMARY, calories: MANUAL_NUTRITION_MAX_CALORIES + 1 }),
        });
        patchValidRecipeBase(component);
        component['updateSummaryFromCurrentForm']();
        expect(component['recipeFormModel']().manualCalories).toBeGreaterThan(MANUAL_NUTRITION_MAX_CALORIES);
        expect(component['recipeSignalForm']().valid()).toBe(true);
        expect(component['prepareRecipeDto']().manualCalories).toBeNull();
        component['onNutritionModeChange']('manual');
        expect(component['recipeSignalForm'].manualCalories().invalid()).toBe(true);
        component['onNutritionModeChange']('auto');
        expect(component['recipeSignalForm']().valid()).toBe(true);
    });

    it('identifies an overlong imported ingredient name in the ingredient editor', async () => {
        const { component, facade } = await setupComponentAsync();
        await component['applyRecognizedDraftAsync']({
            ...recognizedChicken,
            ingredients: [{ name: 'x'.repeat(RECIPE_NAME_LIMIT + 1), amount: '1 tsp' }],
        });
        component['onSubmit']();
        expect(component['section']()).toBe('ingredients');
        expect(component['stepListItems']()[0]?.state.ingredients[0]?.foodName.error).toBe('FORM_ERRORS.MAX_LENGTH');
        expect(facade.addRecipe).not.toHaveBeenCalled();
    });

    it('reveals a collapsed incomplete step when opening the preview', async () => {
        const { component } = await setupComponentAsync();
        patchValidRecipeBase(component);
        component['stepFormManager'].addStep();
        if (component['expandedStepsSet']().has(1)) {
            component['toggleStepExpanded'](1);
        }
        component['changeSection']('review');
        expect(component['section']()).toBe('steps');
        expect(component['expandedStepsSet']().has(1)).toBe(true);
    });
});

describe('RecipeManageComponent submission', () => {
    it('should prevent native form submit when saving', async () => {
        const { component, facade, fixture } = await setupComponentAsync();
        patchValidManualRecipe(component);
        fixture.detectChanges();

        const form = (fixture.nativeElement as HTMLElement).querySelector('form');
        expect(form).not.toBeNull();

        const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
        const wasNotCancelled = form?.dispatchEvent(submitEvent);
        await fixture.whenStable();

        expect(wasNotCancelled).toBe(false);
        expect(submitEvent.defaultPrevented).toBe(true);
        expect(facade.addRecipe).toHaveBeenCalledOnce();
    });

    it('should submit a create DTO when the form is valid and no recipe is provided', async () => {
        const { component, facade, fixture } = await setupComponentAsync();
        patchValidManualRecipe(component);

        component['onSubmit']();
        await fixture.whenStable();

        expect(facade.clearGlobalError).toHaveBeenCalledTimes(1);
        expect(facade.addRecipe).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'Manual recipe',
                calculateNutritionAutomatically: false,
                manualCalories: MANUAL_CALORIES,
                steps: [
                    expect.objectContaining({
                        description: 'Cook',
                        ingredients: [
                            expect.objectContaining({
                                productId: 'product-1',
                                amount: PRODUCT_DEFAULT_AMOUNT,
                            }),
                        ],
                    }),
                ],
            }),
        );
        expect(facade.updateRecipe).not.toHaveBeenCalled();
    });

    it('should submit an update DTO when editing an existing recipe', async () => {
        const { component, facade, fixture } = await setupComponentAsync();
        fixture.componentRef.setInput('recipe', createRecipe());
        fixture.detectChanges();
        patchRecipeBasicValues(component, { name: UPDATED_RECIPE_NAME });
        patchFirstIngredient(component, {
            food: createProduct(),
            foodName: 'Product',
            amount: PRODUCT_DEFAULT_AMOUNT,
        });

        component['onSubmit']();
        await fixture.whenStable();

        expect(facade.updateRecipe).toHaveBeenCalledWith(
            RECIPE_ID,
            expect.objectContaining({
                name: UPDATED_RECIPE_NAME,
            }),
            'seen',
        );
        expect(facade.addRecipe).not.toHaveBeenCalled();
    });
});

describe('RecipeManageComponent invalid submissions', () => {
    it('keeps the field and step validation visible without reporting a failed save', async () => {
        const { component, facade } = await setupComponentAsync();

        component['onSubmit']();

        expect(component['recipeSignalForm'].name().touched()).toBe(true);
        expect(component['stepsTouched']()).toBe(true);
        expect(facade.setGlobalError).not.toHaveBeenCalled();
        expect(facade.addRecipe).not.toHaveBeenCalled();
        expect(facade.updateRecipe).not.toHaveBeenCalled();
    });

    it('should block manual submit when all macros are empty', async () => {
        const { component, facade } = await setupComponentAsync();
        patchValidRecipeBase(component);
        component['onNutritionModeChange']('manual');
        patchRecipeNutritionValues(component, { manualCalories: MANUAL_CALORIES });

        component['onSubmit']();

        expect(facade.addRecipe).not.toHaveBeenCalled();
        expect(facade.updateRecipe).not.toHaveBeenCalled();
    });
});

describe('RecipeManageComponent integer transport fields', () => {
    it.each(['prepTime', 'cookTime', 'servings'] as const)('rejects fractional or oversized %s before making a request', async field => {
        const { component, facade, fixture } = await setupComponentAsync();
        patchValidManualRecipe(component);
        for (const value of [FRACTIONAL_RECIPE_MINUTES, RECIPE_INT_MAX + 1]) {
            component['patchRecipeFormModel']({ [field]: value });
            expect(component['recipeSignalForm']().invalid()).toBe(true);
            component['onSubmit']();
            await fixture.whenStable();
        }
        expect(facade.addRecipe).not.toHaveBeenCalled();
    });
});

describe('RecipeManageComponent navigation', () => {
    it('should stay on the form when discarding dirty changes is cancelled', async () => {
        const { component, facade } = await setupComponentAsync();
        component['recipeSignalForm'].name().markAsDirty();
        facade.confirmDiscardChangesAsync.mockResolvedValueOnce(false);

        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).toHaveBeenCalledOnce();
        expect(facade.cancelManageAsync).not.toHaveBeenCalled();
    });

    it('should leave the form when discarding dirty changes is confirmed', async () => {
        const { component, facade } = await setupComponentAsync();
        component['recipeSignalForm'].name().markAsDirty();

        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).toHaveBeenCalledOnce();
        expect(facade.cancelManageAsync).toHaveBeenCalledOnce();
    });
});

const manualRecipeEdits: Array<[string, (component: RecipeManageComponent) => void]> = [
    [
        'step description',
        (component): void => {
            component['onStepDescriptionChange']({ stepIndex: 0, value: 'Dice vegetables' });
        },
    ],
    [
        'step title',
        (component): void => {
            component['onStepTitleChange']({ stepIndex: 0, value: 'Chop' });
        },
    ],
    [
        'step photos',
        (component): void => {
            component['onStepPhotosChange']({ stepIndex: 0, value: [imageSelection('/third.jpg', 'third')] });
        },
    ],
    [
        'adding a step',
        (component): void => {
            component['addStep']();
        },
    ],
    [
        'removing a step',
        (component): void => {
            component['removeStep'](1);
        },
    ],
    [
        'adding an ingredient',
        (component): void => {
            component['addIngredientToStep'](0);
        },
    ],
    [
        'removing an ingredient',
        (component): void => {
            component['removeIngredientFromStep']({ stepIndex: 0, ingredientIndex: 0 });
        },
    ],
    [
        'ingredient amount',
        (component): void => {
            component['onIngredientAmountChange']({ stepIndex: 0, ingredientIndex: 0, amount: PRODUCT_DEFAULT_AMOUNT });
        },
    ],
    [
        'text ingredient name',
        (component): void => {
            component['onIngredientTextChange']({ stepIndex: 0, ingredientIndex: 0, field: 'textName', value: 'Salt' });
        },
    ],
    [
        'text ingredient amount',
        (component): void => {
            component['onIngredientTextChange']({ stepIndex: 0, ingredientIndex: 0, field: 'amountText', value: 'A pinch' });
        },
    ],
    [
        'step order',
        (component): void => {
            component['onStepDrop']({ previousIndex: 0, currentIndex: 1 });
        },
    ],
    [
        'nutrition mode',
        (component): void => {
            component['onNutritionModeChange'](component['recipeFormModel']().calculateNutritionAutomatically ? 'manual' : 'auto');
        },
    ],
];

function soupSuggestion(): RecipeSuggestion {
    return new RecipeSuggestion('owner', 'suggestion-action', {
        name: 'Tomato soup',
        description: null,
        cookMinutes: DEFAULT_COOK_TIME,
        prepMinutes: null,
        servings: 2,
        sourceUrl: null,
        authorNutrition: null,
        ingredients: [{ name: 'Tomato', amount: '150 g', stepIndex: 0 }],
        steps: ['Cook the tomato'],
    });
}

describe('RecipeManageComponent suggested recipes', () => {
    it('preserves local edits to an existing recipe when an unrelated suggestion arrives', async () => {
        const { fixture, facade } = await setupComponentAsync();
        fixture.componentRef.setInput('recipe', createRecipe());
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const name = host.querySelector('fd-recipe-basic-info fd-ui-input input');
        if (!(name instanceof HTMLInputElement)) {
            throw new Error('Expected an editable recipe name.');
        }
        name.value = 'Revised lunch';
        name.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        fixture.componentRef.setInput('suggestion', soupSuggestion());
        fixture.detectChanges();
        expect(name.isConnected).toBe(true);
        expect(name.value).toBe('Revised lunch');
        expect(facade.addRecipe).not.toHaveBeenCalled();
    });

    it('saves a reviewed suggestion privately with its original action key', async () => {
        const { fixture, facade } = await setupComponentAsync();
        const suggestion = soupSuggestion();
        fixture.componentRef.setInput('suggestion', suggestion);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const save = host.querySelector('button[type="submit"]');
        if (!(save instanceof HTMLButtonElement)) {
            throw new Error('Expected the recipe form submit button.');
        }
        expect(save.textContent).toContain('NUTRITION_ASSISTANT_ACTIONS.SAVE_RECIPE');
        expect(facade.addRecipe).not.toHaveBeenCalled();
        save.click();
        await fixture.whenStable();
        expect(facade.addRecipe).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                name: suggestion.draft.name,
                visibility: RecipeVisibility.Private,
                servings: suggestion.draft.servings,
            }),
            suggestion.key,
        );
        expect(facade.updateRecipe).not.toHaveBeenCalled();
    });
});

describe('RecipeManageComponent manual edit cancellation', () => {
    it('opens an unsaved private suggestion with literal ingredients and no manual AI nutrition', async () => {
        const { component, fixture, facade } = await setupComponentAsync();
        const draft = new RecipeSuggestion('owner', 'action-1', {
            name: 'Soup',
            description: null,
            cookMinutes: null,
            prepMinutes: null,
            servings: 2,
            sourceUrl: null,
            authorNutrition: null,
            ingredients: [{ name: 'Tomato', amount: '150 г', stepIndex: 1 }],
            steps: ['Heat', 'Add tomatoes'],
        });
        fixture.componentRef.setInput('suggestion', draft);
        fixture.detectChanges();
        const value = component['recipeFormModel']();
        expect(value.visibility).toBe(RecipeVisibility.Private);
        expect(value.servings).toBe(2);
        expect(value.steps[1]?.ingredients[0]).toMatchObject({ textName: 'Tomato', amountText: '150 г' });
        expect(value.calculateNutritionAutomatically).toBe(true);
        expect(value.manualCalories).toBeNull();
        expect(component['recipeSignalForm']().dirty()).toBe(true);
        expect(facade.addRecipe).not.toHaveBeenCalled();
    });
    it.each(manualRecipeEdits)('preserves %s after choosing to stay', async (_name, edit) => {
        const { component, facade, fixture } = await setupComponentAsync();
        prepareRecipeStepEdits(component);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component['recipeSignalForm']().dirty()).toBe(false);
        facade.confirmDiscardChangesAsync.mockResolvedValueOnce(false);

        edit(component);
        fixture.detectChanges();
        await fixture.whenStable();
        const editedDraft = component['recipeFormModel']();
        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).toHaveBeenCalledOnce();
        expect(facade.cancelManageAsync).not.toHaveBeenCalled();
        expect(component['recipeFormModel']()).toEqual(editedDraft);
    });

    it.each(['Product', 'Recipe', 'Text'] as const)('protects a selected %s ingredient', async itemType => {
        const selection: ItemSelection =
            itemType === 'Recipe' ? { type: 'Recipe', recipe: createRecipe() } : { type: 'Product', product: createProduct() };
        const { component, facade } = await setupComponentAsync({ openItemSelectionDialog: vi.fn().mockReturnValue(of(selection)) });
        prepareRecipeStepEdits(component);
        facade.applyItemSelection.mockImplementation((control: { patchValue: (value: Partial<IngredientFormValues>) => void }) => {
            control.patchValue({ foodName: 'Chosen ingredient' });
        });
        facade.confirmDiscardChangesAsync.mockResolvedValueOnce(false);

        component['onProductSelectClick']({ stepIndex: 0, ingredientIndex: 0, itemType });
        await component['onCancelAsync']();

        expect(component['steps'][0]?.ingredients[0]?.foodName).toBe('Chosen ingredient');
        expect(facade.confirmDiscardChangesAsync).toHaveBeenCalledOnce();
        expect(facade.cancelManageAsync).not.toHaveBeenCalled();
    });

    it('allows discarding an edited step only after confirmation', async () => {
        const { component, facade } = await setupComponentAsync();
        component['onStepDescriptionChange']({ stepIndex: 0, value: 'Dice vegetables' });

        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).toHaveBeenCalledOnce();
        expect(facade.cancelManageAsync).toHaveBeenCalledOnce();
    });
});

describe('RecipeManageComponent unchanged draft cancellation', () => {
    it('renders programmatic expansion changes without editing the step or clicking inside the list', async () => {
        const { component, fixture } = await setupComponentAsync();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const content = 'fd-recipe-step-card .recipe-step-card__content';
        expect(host.querySelector(content)).toBeInstanceOf(HTMLElement);

        component['toggleStepExpanded'](0);
        fixture.detectChanges();
        expect(host.querySelector(content)).toBeNull();
        expect(host.querySelector('fd-recipe-step-card .recipe-step-card__summary')).toBeInstanceOf(HTMLElement);

        component['toggleStepExpanded'](0);
        fixture.detectChanges();
        expect(host.querySelector(content)).toBeInstanceOf(HTMLElement);
        expect(component['recipeSignalForm']().dirty()).toBe(false);
    });

    it('does not treat expansion and validation touches as edits', async () => {
        const { component, facade } = await setupComponentAsync();
        prepareRecipeStepEdits(component);
        component['toggleStepExpanded'](0);
        component['onStepFieldBlur']({ stepIndex: 0, field: 'description' });
        component['onStepFieldBlur']({ stepIndex: 0, ingredientIndex: 0, field: 'amount' });
        component['onStepFieldBlur']({ stepIndex: 0, ingredientIndex: 0, field: 'foodName' });

        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).not.toHaveBeenCalled();
        expect(facade.cancelManageAsync).toHaveBeenCalledOnce();
    });

    it('does not treat dropping a step in its existing position as an edit', async () => {
        const { component, facade } = await setupComponentAsync();
        prepareRecipeStepEdits(component);
        component['onStepDrop']({ previousIndex: 0, currentIndex: 0 });

        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).not.toHaveBeenCalled();
        expect(facade.cancelManageAsync).toHaveBeenCalledOnce();
    });

    it('does not treat cancelling ingredient selection as an edit', async () => {
        const { component, facade } = await setupComponentAsync();
        prepareRecipeStepEdits(component);
        component['onProductSelectClick']({ stepIndex: 0, ingredientIndex: 0, itemType: 'Product' });

        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).not.toHaveBeenCalled();
        expect(facade.cancelManageAsync).toHaveBeenCalledOnce();
    });

    it('does not treat selecting the current nutrition mode as an edit', async () => {
        const { component, facade } = await setupComponentAsync();
        component['onNutritionModeChange'](component['recipeFormModel']().calculateNutritionAutomatically ? 'auto' : 'manual');

        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).not.toHaveBeenCalled();
        expect(facade.cancelManageAsync).toHaveBeenCalledOnce();
    });

    it('does not treat switching the nutrition display scale as an edit', async () => {
        const { component, facade } = await setupComponentAsync();
        component['onNutritionScaleModeChange']('portion');

        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).not.toHaveBeenCalled();
        expect(facade.cancelManageAsync).toHaveBeenCalledOnce();
    });
});

function prepareRecipeStepEdits(component: RecipeManageComponent): void {
    component['stepFormManager'].addStep({ title: 'Serve', imageUrl: null, description: 'Serve', ingredients: [] });
    component['stepFormManager'].addIngredientToStep(0);
    const first = imageSelection('/first.jpg', 'first');
    const second = imageSelection('/second.jpg', 'second');
    component['recipeFormModel'].update(value => ({
        ...value,
        steps: value.steps.map((step, index) =>
            index === 0 ? { ...step, title: 'Prep', description: 'Cook', images: [first, second], imageUrl: first } : step,
        ),
    }));
}

describe('RecipeManageComponent duplicate submit guard', () => {
    it('ignores a publication check failure after the editor has been destroyed', async () => {
        const { component, facade, fixture } = await setupComponentAsync();
        patchValidManualRecipe(component);
        let reject = (_reason: Error): void => {};
        const checking = new Promise<RecipeDto | null>((_resolve, rejectPending) => {
            reject = rejectPending;
        });
        facade.preparePublicationAsync.mockReturnValueOnce(checking);
        component['onSubmit']();
        expect(facade.preparePublicationAsync).toHaveBeenCalledOnce();

        fixture.destroy();
        reject(new Error('Publication unavailable'));
        await expect(checking).rejects.toThrow('Publication unavailable');

        expect(facade.setGlobalError).not.toHaveBeenCalled();
        expect(facade.addRecipe).not.toHaveBeenCalled();
        expect(facade.updateRecipe).not.toHaveBeenCalled();
    });

    it('should ignore repeated submit while recipe is submitting', async () => {
        const { component, facade } = await setupComponentAsync();
        patchValidManualRecipe(component);
        facade.isSubmitting.set(true);

        component['onSubmit']();

        expect(facade.addRecipe).not.toHaveBeenCalled();
        expect(facade.updateRecipe).not.toHaveBeenCalled();
    });
});

describe('RecipeManageComponent pending save', () => {
    it.each(['saving', 'publication', 'language'] as const)('locks edits during %s and restores the draft after failure', async phase => {
        const { component, facade, fixture } = await setupComponentAsync();
        component['recipeSignalForm'].name().value.set(UPDATED_RECIPE_NAME);
        const busy =
            phase === 'saving' ? facade.isSubmitting : component[phase === 'publication' ? 'checkingPublication' : 'checkingLanguage'];
        busy.set(true);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const name = host.querySelector<HTMLInputElement>('input[aria-label="RECIPE_MANAGE.NAME"]');
        const description = host.querySelector<HTMLTextAreaElement>('fd-recipe-step-card textarea');

        expect(name?.matches(':disabled')).toBe(true);
        expect(description?.matches(':disabled')).toBe(true);
        expect(host.querySelector('fieldset')?.hasAttribute('inert')).toBe(true);

        busy.set(false);
        facade.globalError.set('Save failed');
        fixture.detectChanges();

        expect(name?.matches(':disabled')).toBe(false);
        expect(description?.matches(':disabled')).toBe(false);
        expect(name?.value).toBe(UPDATED_RECIPE_NAME);
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('Save failed');
    });

    it.each(['saving', 'publication', 'language'] as const)('keeps the form open when cancel is requested during %s', async phase => {
        const { component, facade } = await setupComponentAsync();
        component['recipeSignalForm'].name().markAsDirty();
        const busy =
            phase === 'saving' ? facade.isSubmitting : component[phase === 'publication' ? 'checkingPublication' : 'checkingLanguage'];
        busy.set(true);

        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).not.toHaveBeenCalled();
        expect(facade.cancelManageAsync).not.toHaveBeenCalled();
    });
});

describe('RecipeManageComponent recognition preview', () => {
    it('resets a previous serving display and saves imported nutrition once through a basis round trip', async () => {
        const { component, fixture, facade } = await setupComponentAsync();
        component['onNutritionScaleModeChange']('portion');
        await component['applyRecognizedDraftAsync'](recognizedChicken);
        fixture.detectChanges();

        expect(component['nutritionMode']()).toBe('manual');
        expect(component['nutritionScaleMode']()).toBe('recipe');
        expect(component['recipeFormModel']().manualCalories).toBe(IMPORTED_RECIPE_CALORIES);
        expect(component['totalCalories']()).toBe(IMPORTED_RECIPE_CALORIES);
        expect(component['steps'][0]?.ingredients).toHaveLength(0);
        expect(component['steps'][1]?.ingredients).toHaveLength(1);
        component['onNutritionScaleModeChange']('portion');
        fixture.detectChanges();
        expect(component['recipeFormModel']().manualCalories).toBe(IMPORTED_SERVING_CALORIES);
        expect(component['prepareRecipeDto']()).toMatchObject({
            calculateNutritionAutomatically: false,
            manualCalories: 2525,
            manualProteins: 180,
            manualFats: 185,
            manualCarbs: 25,
        });
        component['onNutritionScaleModeChange']('recipe');
        expect(component['recipeFormModel']().manualCalories).toBe(IMPORTED_RECIPE_CALORIES);

        component['onSubmit']();
        await vi.waitFor(() => {
            expect(facade.addRecipe).toHaveBeenCalledWith(expect.objectContaining({ manualCalories: 2525, manualProteins: 180 }));
        });
    });

    it('keeps manual values and their scale when a new import omits nutrition and servings', async () => {
        const { component, fixture } = await setupComponentAsync();
        patchValidManualRecipe(component);
        component['onNutritionScaleModeChange']('portion');
        fixture.detectChanges();
        await component['applyRecognizedDraftAsync']({ ...recognizedChicken, servings: null, nutrition: null });
        fixture.detectChanges();
        expect(component['nutritionMode']()).toBe('manual');
        expect(component['nutritionScaleMode']()).toBe('portion');
        expect(component['recipeFormModel']().manualCalories).toBe(MANUAL_CALORIES / DEFAULT_SERVINGS);
        expect(component['prepareRecipeDto']()).toMatchObject({
            servings: DEFAULT_SERVINGS,
            manualCalories: MANUAL_CALORIES,
            manualProteins: MANUAL_PROTEINS,
        });
        expect(component['recipeFormModel']().comment).toContain('505 kcal');
        expect(component['recognitionReviewKeys']()).toContain('RECIPE_MANAGE.IMPORT.SERVINGS_HINT');
    });

    it('keeps the stored manual draft when importing ingredients in automatic mode', async () => {
        const { component } = await setupComponentAsync();
        patchValidManualRecipe(component);
        component['onNutritionModeChange']('auto');
        await component['applyRecognizedDraftAsync']({ ...recognizedChicken, nutrition: null });
        expect(component['nutritionMode']()).toBe('auto');
        component['onNutritionModeChange']('manual');
        expect(component['recipeFormModel']().manualCalories).toBe(MANUAL_CALORIES);
    });

    it('discards obsolete recognition hints if the next preview is cancelled', async () => {
        const { component } = await setupComponentAsync();
        await component['applyRecognizedDraftAsync']({ ...recognizedChicken, steps: [] });
        expect(component['recognitionReviewKeys']()).toContain('RECIPE_MANAGE.IMPORT.STEPS_HINT');
        previewImport.mockResolvedValueOnce(null);
        await component['applyRecognizedDraftAsync']({ ...recognizedChicken, servings: null });
        expect(component['recognitionReviewKeys']()).toEqual([]);
    });
});

describe('RecipeManageComponent pasted recipe draft', () => {
    it('keeps a step photo changed while the import preview is open and resumes blur validation', async () => {
        const { component } = await setupComponentAsync();
        const photo = imageSelection('/recent.jpg', 'recent');
        previewImport.mockClear();
        component['onImportTextChange']('Pancakes\nSteps:\n1. Cook on pan');
        const pending = component['applyImportDraftAsync']();
        expect(previewImport).toHaveBeenCalledOnce();
        component['onStepPhotosChange']({ stepIndex: 0, value: [photo] });
        await pending;

        expect(component['recipeFormModel']().name).not.toBe('Pancakes');
        expect(requiredItem(component['steps'], 0).images).toEqual([photo]);
        component['onStepFieldBlur']({ stepIndex: 0, field: 'description' });
        expect(requiredItem(component['steps'], 0).descriptionTouched).toBe(true);
    });

    it('applies pasted recipe text to draft fields', async () => {
        const { component } = await setupComponentAsync();

        component['onImportUrlChange']('https://example.test/recipe');
        component['onImportTextChange']('Pancakes\nIngredients:\nFlour\nMilk\nSteps:\n1. Mix batter\n2. Cook on pan');
        await component['applyImportDraftAsync']();

        expect(component['recipeFormModel']().name).toBe('Pancakes');
        expect(component['steps'][0]?.ingredients.map(item => item.textName)).toEqual(['Flour', 'Milk']);
        expect(component['recipeFormModel']().comment).toBe('RECIPE_MANAGE.IMPORT.SOURCE_LABEL: https://example.test/recipe');
        expect(component['steps']).toHaveLength(DEFAULT_SERVINGS);
        expect(component['steps'][0]?.description).toBe('Mix batter');
        expect(component['steps'][1]?.description).toBe('Cook on pan');
        expect(component['expandedStepsSet']().has(0)).toBe(true);
        expect(component['expandedStepsSet']().has(1)).toBe(true);
        expect(component['importErrorKey']()).toBeNull();
    });

    it('requires pasted text or source URL before applying an import draft', async () => {
        const { component, facade } = await setupComponentAsync();

        await component['applyImportDraftAsync']();

        expect(component['importErrorKey']()).toBe('RECIPE_MANAGE.IMPORT.EMPTY_ERROR');
        await component['onCancelAsync']();
        expect(facade.confirmDiscardChangesAsync).not.toHaveBeenCalled();
        expect(facade.cancelManageAsync).toHaveBeenCalledOnce();
    });
});

const recognizedChicken: RecipeImportResult = {
    name: 'Imported chicken',
    description: null,
    sourceUrl: 'https://example.test/chicken',
    ingredients: [{ name: 'Pepper', amount: '1/2 tsp', stepIndex: 1 }],
    steps: ['Preheat oven.', 'Mix seasoning.'],
    servings: 5,
    prepMinutes: 5,
    cookMinutes: 50,
    authorNutrition: '505 kcal; protein 36 g; fat 37 g; carbs 5 g per serving',
    nutrition: { basis: 'serving', calories: 505, proteins: 36, fats: 37, carbs: 5, fiber: 1, alcohol: null },
};

describe('RecipeManageComponent imported draft navigation', () => {
    it.each(['text', 'ai'] as const)('keeps previous steps and nutrition when a %s import is cancelled', async source => {
        const { component } = await setupComponentAsync();
        patchValidManualRecipe(component);
        const original = component['recipeFormModel']();
        previewImport.mockResolvedValueOnce(null);
        await applyImportedDraftAsync(component, source);
        expect(component['recipeFormModel']()).toBe(original);
    });

    it.each(['text', 'ai'] as const)('keeps the %s draft when discarding is declined', async source => {
        const { component, facade } = await setupComponentAsync();
        await applyImportedDraftAsync(component, source);
        facade.confirmDiscardChangesAsync.mockResolvedValueOnce(false);

        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).toHaveBeenCalledOnce();
        expect(facade.cancelManageAsync).not.toHaveBeenCalled();
        expect(component['recipeFormModel']().name).toBe('Imported salad');
        expect(component['steps'][0]?.description).toBe('Slice cucumber');
    });

    it.each(['text', 'ai'] as const)('leaves the %s draft only after confirming discard', async source => {
        const { component, facade } = await setupComponentAsync();
        await applyImportedDraftAsync(component, source);

        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).toHaveBeenCalledOnce();
        expect(facade.cancelManageAsync).toHaveBeenCalledOnce();
    });

    it('leaves an untouched loaded recipe without prompting', async () => {
        const { component, facade, fixture } = await setupComponentAsync();
        fixture.componentRef.setInput('recipe', createRecipe());
        fixture.detectChanges();

        await component['onCancelAsync']();

        expect(facade.confirmDiscardChangesAsync).not.toHaveBeenCalled();
        expect(facade.cancelManageAsync).toHaveBeenCalledOnce();
    });
});

describe('RecipeManageComponent nutrition state', () => {
    it('should copy current summary into manual controls when switching to manual mode', async () => {
        const { component, facade } = await setupComponentAsync({
            calculateAutoSummary: vi.fn().mockReturnValue(FILLED_SUMMARY),
        });
        facade.fromRecipeTotal.mockImplementation((value: number | null | undefined) => Number(value ?? 0));
        component['totalCalories'].set(SUMMARY_CALORIES);
        component['totalFiber'].set(SUMMARY_FIBER);
        component['totalAlcohol'].set(SUMMARY_ALCOHOL);
        component['nutrientChartData'].set({
            proteins: SUMMARY_PROTEINS,
            fats: SUMMARY_FATS,
            carbs: SUMMARY_CARBS,
        });

        component['onNutritionModeChange']('manual');

        expect(component['nutritionMode']()).toBe('manual');
        expect(component['recipeFormModel']().calculateNutritionAutomatically).toBe(false);
        expect(component['recipeFormModel']().manualCalories).toBe(SUMMARY_CALORIES);
        expect(component['recipeFormModel']().manualProteins).toBe(SUMMARY_PROTEINS);
    });

    it('should convert manual nutrition values when switching between recipe and portion scale', async () => {
        const { component, facade } = await setupComponentAsync();
        patchValidManualRecipe(component);

        component['onNutritionScaleModeChange']('portion');

        expect(component['nutritionScaleMode']()).toBe('portion');
        expect(component['recipeFormModel']().manualCalories).toBe(MANUAL_CALORIES / DEFAULT_SERVINGS);
        expect(component['recipeFormModel']().manualProteins).toBe(MANUAL_PROTEINS / DEFAULT_SERVINGS);

        component['onNutritionScaleModeChange']('recipe');

        expect(component['nutritionScaleMode']()).toBe('recipe');
        expect(component['recipeFormModel']().manualCalories).toBe(MANUAL_CALORIES);
        expect(facade.roundNutritionValue).toHaveBeenCalled();
    });
});

describe('RecipeManageComponent step imports', () => {
    it('preserves ingredients from every step through repeated plain-text imports', async () => {
        const { component } = await setupComponentAsync();
        const product = createProduct();
        const first = createRecipeIngredientValue({ food: product, amount: PRODUCT_DEFAULT_AMOUNT });
        const second = createRecipeIngredientValue({ food: product, amount: REIMPORT_SECOND_INGREDIENT_AMOUNT });
        patchRecipeSignalAndLegacyValues(component, {
            steps: [
                { ...createRecipeStepValue(), description: 'First step', ingredients: [first] },
                { ...createRecipeStepValue(), description: 'Second step', ingredients: [second] },
            ],
        });
        component['onImportTextChange']('Pancakes\nIngredients:\nFlour\nDirections:\n1. Mix\n2. Cook');

        for (let attempt = 0; attempt < REIMPORT_ATTEMPTS; attempt++) {
            await component['applyImportDraftAsync']();
            const products = component['steps'].flatMap(step => step.ingredients).filter(item => (item.productId?.length ?? 0) > 0);
            expect(component['steps'].map(step => step.description)).toEqual(['Mix', 'Cook']);
            expect(products.map(ingredient => ingredient.amount)).toEqual([PRODUCT_DEFAULT_AMOUNT, REIMPORT_SECOND_INGREDIENT_AMOUNT]);
            expect(products.map(ingredient => ingredient.productId)).toEqual([product.id, product.id]);
        }
    });
});

describe('RecipeManageComponent steps and ingredients', () => {
    it('keeps step identity and expansion with the edited step through reordering and deletion', async () => {
        const { component } = await setupComponentAsync();
        component['addStep']();
        component['toggleStepExpanded'](1);
        const [first, second] = component['stepListItems']();
        assert.isDefined(first);
        assert.isDefined(second);
        expect(first.key).not.toBe(second.key);

        component['onStepDescriptionChange']({ stepIndex: 0, value: 'Mix' });
        expect(requiredItem(component['stepListItems'](), 0).key).toBe(first.key);

        component['onStepDrop']({ previousIndex: 0, currentIndex: 1 });
        expect(requiredItem(component['stepListItems'](), 0).key).toBe(second.key);
        expect(requiredItem(component['stepListItems'](), 1).key).toBe(first.key);
        expect([...component['expandedStepsSet']()]).toEqual([1]);

        component['removeStep'](0);
        expect(requiredItem(component['stepListItems'](), 0).key).toBe(first.key);
        expect([...component['expandedStepsSet']()]).toEqual([0]);
    });

    it('should add and remove steps while keeping the first step expanded', async () => {
        const { component } = await setupComponentAsync();

        component['addStep']();
        expect(component['steps']).toHaveLength(DEFAULT_SERVINGS);
        expect(component['expandedStepsSet']().has(1)).toBe(true);

        component['removeStep'](0);

        expect(component['steps']).toHaveLength(1);
        expect(component['expandedStepsSet']().has(0)).toBe(true);
    });

    it('should add and remove ingredients in a step', async () => {
        const { component } = await setupComponentAsync();

        component['addIngredientToStep'](0);
        expect(component['steps'][0]?.ingredients.length).toBe(1);

        component['removeIngredientFromStep']({ stepIndex: 0, ingredientIndex: 0 });

        expect(component['steps'][0]?.ingredients.length).toBe(0);
    });

    it('passes the original quantity and product to the replacement operation', async () => {
        const selection: ItemSelection = { type: 'Product', product: createProduct() };
        const { component, facade } = await setupComponentAsync({
            openItemSelectionDialog: vi.fn().mockReturnValue(of(selection)),
        });
        patchValidRecipeBase(component);
        component['onIngredientAmountChange']({ stepIndex: 0, ingredientIndex: 0, amount: SELECTED_PRODUCT_DEFAULT_AMOUNT });
        const previous = requiredItem(requiredItem(component['steps'], 0).ingredients, 0);
        component['onProductSelectClick']({ stepIndex: 0, ingredientIndex: 0, itemType: 'Product' });
        expect(facade.applyItemSelection).toHaveBeenCalledWith(expect.anything(), selection, previous);
    });

    it('should apply selected product to an ingredient and recalculate automatic summary', async () => {
        const selectedProduct = createProduct({ defaultPortionAmount: SELECTED_PRODUCT_DEFAULT_AMOUNT });
        const selection: ItemSelection = { type: 'Product', product: selectedProduct };
        const { component, facade } = await setupComponentAsync({
            openItemSelectionDialog: vi.fn().mockReturnValue(of(selection)),
        });
        facade.applyItemSelection.mockImplementation((foodGroup: { patchValue: (value: Partial<IngredientFormValues>) => void }) => {
            foodGroup.patchValue({
                food: selectedProduct,
                productId: selectedProduct.id,
                foodName: selectedProduct.name,
                amount: selectedProduct.defaultPortionAmount,
            });
        });

        component['addIngredientToStep'](0);
        component['onProductSelectClick']({ stepIndex: 0, ingredientIndex: 0, itemType: 'Recipe' });

        expect(facade.openItemSelectionDialog).toHaveBeenCalledWith(
            expect.objectContaining({
                initialTab: 'Recipe',
                excludedRecipeId: null,
                lockInitialTab: false,
                multiple: false,
            }),
        );
        expect(facade.applyItemSelection).toHaveBeenCalledTimes(1);
        expect(facade.calculateAutoSummary).toHaveBeenCalled();
        expect(component['steps'][0]?.ingredients[0]?.foodName).toBe(selectedProduct.name);
        expect(component['steps'][0]?.ingredients[0]?.productId).toBe(selectedProduct.id);
    });
});

describe('Recipe editor route departure', () => {
    it('preserves a changed ingredient after stay and prevents leaving during save', async () => {
        const { component, facade } = await setupComponentAsync();
        component['recipeSignalForm']().markAsDirty();
        facade.confirmDiscardChangesAsync.mockResolvedValue(false);
        expect(await component.canLeaveAsync()).toBe(false);
        expect(component['recipeSignalForm']().dirty()).toBe(true);
        facade.isSubmitting.set(true);
        facade.confirmDiscardChangesAsync.mockClear();
        expect(await component.canLeaveAsync()).toBe(false);
        expect(facade.confirmDiscardChangesAsync).not.toHaveBeenCalled();
    });

    it('allows the successful redirect only after committing the current draft', async () => {
        const { component, facade } = await setupComponentAsync();
        component['recipeSignalForm']().markAsDirty();
        facade.isSubmitting.set(true);
        facade.committed$.next();
        expect(await component.canLeaveAsync()).toBe(true);
        expect(facade.confirmDiscardChangesAsync).not.toHaveBeenCalled();
    });
});

describe('recipe development capability', () => {
    it('preserves a nested recipe identity and fractional serving quantity without submitting', async () => {
        const screens: DevelopmentScreen[] = [];
        const { component, facade } = await setupComponentAsync(
            {},
            {
                attach: (screen: DevelopmentScreen): (() => void) => {
                    screens.push(screen);
                    return (): void => {};
                },
            },
        );
        const recipe = createRecipe();
        requiredItem(screens, 0).fillDraft?.(
            new RecipeDevelopmentDraft('Nested draft', 1, [{ description: 'Combine', ingredients: [{ recipe, amount: 0.5 }] }]),
        );
        expect(requiredItem(component['recipeFormModel']().steps, 0).ingredients[0]).toMatchObject({
            productId: null,
            nestedRecipeId: recipe.id,
            foodName: recipe.name,
            amount: 0.5,
        });
        expect(requiredItem(screens, 0).read()).toMatchObject({ valid: true, validation: { stepsValid: true } });
        expect(requiredItem(screens, 0).isDirty?.()).toBe(true);
        expect(facade.addRecipe).not.toHaveBeenCalled();
    });
    it('fills existing ingredient quantities into the live form without submitting', async () => {
        const screens: DevelopmentScreen[] = [];
        const { component, facade, fixture } = await setupComponentAsync(
            {},
            {
                attach: (screen: DevelopmentScreen): (() => void) => {
                    screens.push(screen);
                    return (): void => {};
                },
            },
        );
        const product = createProduct();
        const screen = requiredItem(screens, 0);
        screen.fillDraft?.(
            new RecipeDevelopmentDraft('Draft recipe', DEFAULT_SERVINGS, [
                { description: 'Slice', ingredients: [{ product, amount: SELECTED_PRODUCT_DEFAULT_AMOUNT }] },
            ]),
        );
        fixture.detectChanges();
        expect(component['recipeFormModel']().name).toBe('Draft recipe');
        expect(requiredItem(requiredItem(component['recipeFormModel']().steps, 0).ingredients, 0).productId).toBe(product.id);
        expect(requiredItem(requiredItem(component['recipeFormModel']().steps, 0).ingredients, 0).amount).toBe(
            SELECTED_PRODUCT_DEFAULT_AMOUNT,
        );
        expect(screen.isDirty?.()).toBe(true);
        expect(facade.addRecipe).not.toHaveBeenCalled();
        expect(() => screen.fillDraft?.({})).toThrow();
        screen.clearDraft?.();
        expect(component['recipeFormModel']().name).toBe('');
        expect(screen.isDirty?.()).toBe(false);
    });
});

async function setupComponentAsync(
    overrides: Partial<RecipeManageFacadeMock> = {},
    developmentScreens?: { attach: (screen: DevelopmentScreen) => () => void },
): Promise<RecipeManageSetup> {
    stubScrollIntoView();
    const facade = createRecipeManageFacadeMock(overrides);

    await TestBed.configureTestingModule({
        imports: [RecipeManageComponent],
        providers: [
            provideRouter([]),
            provideTranslateTesting(),
            provideHttpClient(),
            { provide: ImageUploadFacade, useValue: { getOwnerPreview: (): Observable<string> => of('data:image/webp;base64,UklGRg==') } },
            ...(developmentScreens === undefined ? [] : [{ provide: DEVELOPMENT_SCREENS, useValue: developmentScreens }]),
        ],
    })
        .overrideComponent(RecipeManageComponent, {
            remove: { providers: [RecipeManageFacade] },
            add: {
                providers: [
                    { provide: RECIPE_IMPORT_PREVIEW, useValue: previewImport },
                    {
                        provide: RecipeManageFacade,
                        useValue: facade,
                    },
                ],
            },
        })
        .compileComponents();

    const fixture = TestBed.createComponent(RecipeManageComponent);
    fixture.detectChanges();

    return {
        component: fixture.componentInstance,
        facade,
        fixture,
    };
}

function createRecipeManageFacadeMock(overrides: Partial<RecipeManageFacadeMock>): RecipeManageFacadeMock {
    const facade: RecipeManageFacadeMock = {
        committed$: new Subject<void>(),
        preferredLanguage: signal('en'),
        confirmRecipeLanguageAsync: vi.fn().mockResolvedValue(undefined),
        globalError: signal(null),
        isSubmitting: signal(false),
        preparePublicationAsync: vi
            .fn<(data: RecipeDto) => Promise<RecipeDto | null>>()
            .mockImplementation(async data => firstValueFrom(of(data))),
        addRecipe: vi.fn(),
        applyItemSelection: vi.fn(),
        calculateAutoSummary: vi.fn().mockReturnValue(EMPTY_SUMMARY),
        cancelManageAsync: vi.fn().mockResolvedValue(void 0),
        confirmDiscardChangesAsync: vi.fn().mockResolvedValue(true),
        clearGlobalError: vi.fn(),
        fromRecipeTotal: vi.fn((value: number | null | undefined) => Number(value ?? 0)),
        getSummaryFromRecipe: vi.fn((recipe: Recipe | null, fallback: RecipeNutritionSummary) =>
            recipe === null ? EMPTY_SUMMARY : fallback,
        ),
        openItemSelectionDialog: vi.fn().mockReturnValue(of(null)),
        roundNutritionValue: vi.fn((value: number) => value),
        setGlobalError: vi.fn(),
        toRecipeTotal: vi.fn((value: number | null | undefined, scaleMode: string, servings: number) =>
            scaleMode === 'portion' ? Number(value ?? 0) * servings : Number(value ?? 0),
        ),
        updateRecipe: vi.fn(),
        ...overrides,
    };

    return facade;
}

async function applyImportedDraftAsync(component: RecipeManageComponent, source: 'text' | 'ai'): Promise<void> {
    if (source === 'text') {
        component['onImportTextChange']('Imported salad\nIngredients:\nCucumber 100 g\nSteps:\n1. Slice cucumber');
        await component['applyImportDraftAsync']();
        return;
    }
    await component['applyRecognizedDraftAsync']({
        name: 'Imported salad',
        description: null,
        ingredients: [{ name: 'Cucumber', amount: '100 g' }],
        steps: ['Slice cucumber'],
        servings: 1,
        prepMinutes: 5,
        cookMinutes: null,
        authorNutrition: null,
        sourceUrl: null,
    });
}

function patchValidRecipeBase(component: RecipeManageComponent): void {
    patchRecipeBasicValues(component, {
        name: 'Manual recipe',
        cookTime: DEFAULT_COOK_TIME,
        servings: DEFAULT_SERVINGS,
    });
    patchFirstStep(component, {
        description: 'Cook',
    });
    patchFirstIngredient(component, {
        food: createProduct(),
        foodName: 'Product',
        amount: PRODUCT_DEFAULT_AMOUNT,
    });
}

function patchRecipeBasicValues(
    component: RecipeManageComponent,
    value: Partial<{ name: string; cookTime: number; servings: number }>,
): void {
    patchRecipeSignalAndLegacyValues(component, value);
}

function patchValidManualRecipe(component: RecipeManageComponent): void {
    patchValidRecipeBase(component);
    component['onNutritionModeChange']('manual');
    patchRecipeNutritionValues(component, {
        manualCalories: MANUAL_CALORIES,
        manualProteins: MANUAL_PROTEINS,
        manualFats: MANUAL_FATS,
        manualCarbs: MANUAL_CARBS,
        manualFiber: MANUAL_FIBER,
        manualAlcohol: SUMMARY_ALCOHOL,
    });
}

function patchRecipeNutritionValues(
    component: RecipeManageComponent,
    value: Partial<{
        manualCalories: number;
        manualProteins: number;
        manualFats: number;
        manualCarbs: number;
        manualFiber: number;
        manualAlcohol: number;
    }>,
): void {
    patchRecipeSignalAndLegacyValues(component, value);
}

function patchRecipeSignalAndLegacyValues(component: RecipeManageComponent, value: Partial<RecipeFormValues>): void {
    component['recipeFormModel'].update(current => ({
        ...current,
        ...value,
    }));
}

function patchFirstStep(component: RecipeManageComponent, value: Partial<RecipeFormValues['steps'][number]>): void {
    component['recipeFormModel'].update(current => ({
        ...current,
        steps: current.steps.map((step, index) =>
            index === 0
                ? {
                      ...step,
                      ...value,
                  }
                : step,
        ),
    }));
}

function patchFirstIngredient(component: RecipeManageComponent, value: Partial<IngredientFormValues>): void {
    if (requiredItem(component['steps'], 0).ingredients.length === 0) {
        component['addIngredientToStep'](0);
    }
    component['recipeFormModel'].update(current => ({
        ...current,
        steps: current.steps.map((step, stepIndex) =>
            stepIndex === 0
                ? {
                      ...step,
                      ingredients: step.ingredients.map((ingredient, ingredientIndex) =>
                          ingredientIndex === 0
                              ? {
                                    ...ingredient,
                                    ...value,
                                }
                              : ingredient,
                      ),
                  }
                : step,
        ),
    }));
}

function createRecipe(overrides: Partial<Recipe> = {}): Recipe {
    return {
        id: entityId<'recipe'>(RECIPE_ID),
        revision: 'seen',
        name: 'Initial recipe',
        description: 'Description',
        comment: null,
        category: null,
        imageUrl: null,
        imageAssetId: null,
        prepTime: 0,
        cookTime: DEFAULT_COOK_TIME,
        servings: DEFAULT_SERVINGS,
        visibility: RecipeVisibility.Public,
        usageCount: 0,
        createdAt: utcInstant('2026-01-01T00:00:00Z'),
        isOwnedByCurrentUser: true,
        totalCalories: SUMMARY_CALORIES,
        totalProteins: SUMMARY_PROTEINS,
        totalFats: SUMMARY_FATS,
        totalCarbs: SUMMARY_CARBS,
        totalFiber: SUMMARY_FIBER,
        totalAlcohol: SUMMARY_ALCOHOL,
        isNutritionAutoCalculated: false,
        manualCalories: MANUAL_CALORIES,
        manualProteins: MANUAL_PROTEINS,
        manualFats: MANUAL_FATS,
        manualCarbs: MANUAL_CARBS,
        manualFiber: MANUAL_FIBER,
        manualAlcohol: SUMMARY_ALCOHOL,
        steps: [
            {
                id: 'step-1',
                stepNumber: 1,
                title: null,
                instruction: 'Cook',
                imageUrl: null,
                imageAssetId: null,
                ingredients: [],
            },
        ],
        ...overrides,
    };
}

function createProduct(overrides: Partial<Product> = {}): Product {
    return {
        id: entityId<'product'>('product-1'),
        name: 'Product',
        baseUnit: MeasurementUnit.G,
        baseAmount: PRODUCT_DEFAULT_AMOUNT,
        defaultPortionAmount: PRODUCT_DEFAULT_AMOUNT,
        productType: ProductType.Unknown,
        barcode: null,
        brand: null,
        category: null,
        description: null,
        imageUrl: null,
        caloriesPerBase: PRODUCT_CALORIES,
        proteinsPerBase: MANUAL_PROTEINS,
        fatsPerBase: MANUAL_FATS,
        carbsPerBase: MANUAL_CARBS,
        fiberPerBase: MANUAL_FIBER,
        alcoholPerBase: SUMMARY_ALCOHOL,
        usageCount: 0,
        visibility: ProductVisibility.Private,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        isOwnedByCurrentUser: true,
        qualityScore: 50,
        qualityGrade: 'yellow',
        ...overrides,
    };
}

describe('Recipe ingredient amount limits', () => {
    it.each([0, -1, RECIPE_INGREDIENT_AMOUNT_LIMIT + 1, Number.POSITIVE_INFINITY, Number.NaN])(
        'blocks unsupported amount %s with manual nutrition',
        async amount => {
            const { component, facade, fixture } = await setupComponentAsync();
            patchValidManualRecipe(component);
            patchFirstIngredient(component, { amount });
            expect(component['areStepsValid']()).toBe(false);
            component['onSubmit']();
            await fixture.whenStable();
            expect(facade.addRecipe).not.toHaveBeenCalled();
            expect(requiredItem(requiredItem(component['stepListItems'](), 0).state.ingredients, 0).amount.error).not.toBeNull();
        },
    );

    it('accepts the domain maximum independently of manual nutrient totals', async () => {
        const { component } = await setupComponentAsync();
        patchValidManualRecipe(component);
        patchFirstIngredient(component, { amount: RECIPE_INGREDIENT_AMOUNT_LIMIT });
        expect(component['areStepsValid']()).toBe(true);
    });

    it('preserves a valid imported amount below 0.01 through submission', async () => {
        const { component, facade, fixture } = await setupComponentAsync();
        patchValidManualRecipe(component);
        patchFirstIngredient(component, { amount: SMALL_VALID_INGREDIENT_AMOUNT });

        component['onSubmit']();
        await fixture.whenStable();

        expect(component['areStepsValid']()).toBe(true);
        expect(facade.addRecipe).toHaveBeenCalledWith(
            expect.objectContaining({
                steps: [expect.objectContaining({ ingredients: [expect.objectContaining({ amount: SMALL_VALID_INGREDIENT_AMOUNT })] })],
            }),
        );
    });
});

describe('Recipe step validation timing', () => {
    it('keeps unrelated fields pristine and validates each field on blur', async () => {
        const { component } = await setupComponentAsync();
        component['addIngredientToStep'](0);
        component['addStep']();
        component['onStepPhotosChange']({ stepIndex: 0, value: [] });
        component['onStepDescriptionChange']({ stepIndex: 0, value: '' });
        expect(requiredItem(component['stepListItems'](), 0).state.description.error).toBeNull();
        component['onStepFieldBlur']({ stepIndex: 0, field: 'description' });
        expect(requiredItem(component['stepListItems'](), 0).state.description.error).not.toBeNull();
        expect(requiredItem(requiredItem(component['stepListItems'](), 0).state.ingredients, 0).foodName.error).toBeNull();
        expect(requiredItem(requiredItem(component['stepListItems'](), 0).state.ingredients, 0).amount.error).toBeNull();
        component['onStepFieldBlur']({ stepIndex: 0, field: 'amount', ingredientIndex: 0 });
        expect(requiredItem(requiredItem(component['stepListItems'](), 0).state.ingredients, 0).amount.error).not.toBeNull();
        component['onStepDescriptionChange']({ stepIndex: 0, value: 'Mix ingredients' });
        expect(requiredItem(component['stepListItems'](), 0).state.description.error).toBeNull();
        component['onSubmit']();
        expect(requiredItem(requiredItem(component['stepListItems'](), 0).state.ingredients, 0).foodName.error).not.toBeNull();
    });
});

describe('optional step ingredients', () => {
    it('accepts the title boundary and blocks an overlong title before saving', async () => {
        const { component, facade, fixture } = await setupComponentAsync();
        patchValidManualRecipe(component);
        component['onStepTitleChange']({ stepIndex: 0, value: 'T'.repeat(RECIPE_STEP_TITLE_LIMIT) });
        expect(component['areStepsValid']()).toBe(true);
        component['onStepTitleChange']({ stepIndex: 0, value: 'T'.repeat(RECIPE_STEP_TITLE_LIMIT + 1) });
        expect(component['areStepsValid']()).toBe(false);
        component['onSubmit']();
        await fixture.whenStable();
        expect(facade.addRecipe).not.toHaveBeenCalled();
    });

    it('accepts the instruction length limit and blocks an overlong imported instruction before saving', async () => {
        const { component, facade, fixture } = await setupComponentAsync();
        patchValidManualRecipe(component);
        component['onStepDescriptionChange']({ stepIndex: 0, value: 'S'.repeat(RECIPE_INSTRUCTION_LIMIT) });
        expect(component['areStepsValid']()).toBe(true);
        component['onStepDescriptionChange']({ stepIndex: 0, value: 'S'.repeat(RECIPE_INSTRUCTION_LIMIT + 1) });
        expect(component['areStepsValid']()).toBe(false);
        expect(requiredItem(component['stepListItems'](), 0).state.description.error).not.toBeNull();
        component['onSubmit']();
        await fixture.whenStable();
        expect(facade.addRecipe).not.toHaveBeenCalled();
    });

    it('accepts an instruction-only step but rejects an incomplete added ingredient', async () => {
        const { component } = await setupComponentAsync();
        component['onStepDescriptionChange']({ stepIndex: 0, value: 'Preheat oven' });
        expect(component['areStepsValid']()).toBe(true);
        component['addIngredientToStep'](0);
        expect(component['areStepsValid']()).toBe(false);
        component['removeIngredientFromStep']({ stepIndex: 0, ingredientIndex: 0 });
        expect(component['areStepsValid']()).toBe(true);
    });
});

it('ignores an empty multi-select result without adding blank ingredients or dirtying the recipe', async () => {
    const { component, facade } = await setupComponentAsync({
        openItemSelectionDialog: vi.fn().mockReturnValue(of({ type: 'Multiple', items: [] })),
    });
    const previous = component['recipeFormModel']();
    facade.calculateAutoSummary.mockClear();
    component['pickIngredient']();
    expect(component['recipeFormModel']()).toBe(previous);
    expect(component['recipeSignalForm']().dirty()).toBe(false);
    expect(facade.calculateAutoSummary).not.toHaveBeenCalled();
});
