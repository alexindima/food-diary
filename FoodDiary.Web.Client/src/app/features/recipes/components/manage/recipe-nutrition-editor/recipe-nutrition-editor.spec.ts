import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form, max, min } from '@angular/forms/signals';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { MANUAL_NUTRITION_MAX_CALORIES, MANUAL_NUTRITION_MAX_NUTRIENT } from '../../../../../shared/lib/nutrition.constants';
import type { NutritionMode, RecipeFormValues } from '../recipe-manage-lib/recipe-manage.types';
import { createRecipeFormValue } from '../recipe-manage-lib/recipe-manage-form.mapper';
import { RecipeNutritionEditorComponent } from './recipe-nutrition-editor';

type RecipeNutritionEditorSetup = {
    component: RecipeNutritionEditorComponent;
    fixture: ComponentFixture<RecipeNutritionEditorComponent>;
    formModel: ReturnType<typeof signal<RecipeFormValues>>;
    recipeForm: ReturnType<typeof form<RecipeFormValues>>;
};

describe('RecipeNutritionEditorComponent reactive state', () => {
    it('derives the warning from current values and clears it in automatic mode', async () => {
        const { component, formModel, fixture } = await setupComponentAsync('manual');
        formModel.update(value => ({ ...value, manualCalories: 10, manualProteins: 20, manualFats: 10, manualCarbs: 30 }));

        expect(component['nutritionWarning']()).toEqual({ kind: 'caloriesMismatch', expectedCalories: 290, actualCalories: 10 });

        fixture.componentRef.setInput('nutritionMode', 'auto');
        expect(component['nutritionWarning']()).toBeNull();
    });

    it('keeps both option lists translated after a language change', async () => {
        const { component } = await setupComponentAsync();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', {
            RECIPE_MANAGE: {
                NUTRITION_MODE: { AUTO: 'Automatic', MANUAL: 'Manual' },
                NUTRITION_SCALE_MODE: { RECIPE: 'Recipe', PORTION: 'Portion' },
            },
        });
        translate.setTranslation('ru', {
            RECIPE_MANAGE: {
                NUTRITION_MODE: { AUTO: 'Автоматически', MANUAL: 'Вручную' },
                NUTRITION_SCALE_MODE: { RECIPE: 'Рецепт', PORTION: 'Порция' },
            },
        });
        await firstValueFrom(translate.use('en'));
        expect(component['nutritionModeOptions']().map(option => option.label)).toEqual(['Automatic', 'Manual']);

        await firstValueFrom(translate.use('ru'));

        expect(component['nutritionModeOptions']().map(option => option.label)).toEqual(['Автоматически', 'Вручную']);
        expect(component['nutritionScaleModeOptions']().map(option => option.label)).toEqual(['Рецепт', 'Порция']);
    });
});

describe('RecipeNutritionEditorComponent', () => {
    it('should render automatic nutrition state without manual validation errors', async () => {
        const { component } = await setupComponentAsync();

        expect(component['nutritionFieldErrors']()).toEqual({});
        expect(component['isNutritionReadonly']()).toBe(true);
        expect(component['showManualNutritionHint']()).toBe(false);
        expect(component['caloriesError']()).toBeNull();
        expect(component['macrosError']()).toBeNull();
        expect(component['nutritionWarning']()).toBeNull();
    });

    it('should expose manual validation errors when manual nutrition is incomplete', async () => {
        const { component, recipeForm, fixture } = await setupComponentAsync('manual');

        recipeForm.manualCalories().markAsTouched();
        recipeForm.manualProteins().markAsTouched();
        fixture.detectChanges();

        expect(component['isNutritionReadonly']()).toBe(false);
        expect(component['showManualNutritionHint']()).toBe(true);
        expect(component['caloriesError']()).toBe('PRODUCT_MANAGE.NUTRITION_ERRORS.CALORIES_REQUIRED');
        expect(component['macrosError']()).toBe('PRODUCT_MANAGE.NUTRITION_ERRORS.MACROS_REQUIRED');
    });

    it('should calculate macro state from summary data supplied by the parent', async () => {
        const { component, formModel, fixture } = await setupComponentAsync();

        formModel.update(value => ({
            ...value,
            manualProteins: 10,
            manualFats: 5,
            manualCarbs: 35,
        }));
        fixture.detectChanges();

        expect(component['macroBarState']()).toEqual({
            isEmpty: false,
            segments: [
                { key: 'proteins', percent: 20 },
                { key: 'fats', percent: 10 },
                { key: 'carbs', percent: 70 },
            ],
        });
    });

    it('should expose manual nutrition max field errors', async () => {
        const { component, formModel, recipeForm, fixture } = await setupComponentAsync('manual');

        formModel.update(value => ({
            ...value,
            manualCalories: MANUAL_NUTRITION_MAX_CALORIES + 1,
            manualProteins: MANUAL_NUTRITION_MAX_NUTRIENT + 1,
        }));
        recipeForm.manualCalories().markAsTouched();
        recipeForm.manualProteins().markAsTouched();
        fixture.detectChanges();

        expect(component['maxCalories']).toBe(MANUAL_NUTRITION_MAX_CALORIES);
        expect(component['maxNutrient']).toBe(MANUAL_NUTRITION_MAX_NUTRIENT);
        expect(component['caloriesError']()).toBeNull();
        expect(component['nutritionFieldErrors']().calories).toContain('FORM_ERRORS.INVALID_MAX_AMOUNT');
        expect(component['nutritionFieldErrors']().proteins).toContain('FORM_ERRORS.INVALID_MAX_AMOUNT');
    });

    it('should emit nutrition calculation mode changes', async () => {
        const { component } = await setupComponentAsync();
        let nextMode: string | null = null;
        component['nutritionModeChange'].subscribe(value => {
            nextMode = value;
        });

        component['nutritionModeChange'].emit('manual');

        expect(nextMode).toBe('manual');
    });
});

describe('Recipe nutrition preview', () => {
    it('scales total nutrition by servings and cooked yield without mutating the edited totals', async () => {
        const { formModel, fixture } = await setupComponentAsync();
        const total = 619;
        const weight = 420;
        const proteins = 60;
        const scaleOptions = 3;
        formModel.update(value => ({ ...value, servings: 2, manualCalories: total, manualProteins: proteins, manualFiber: 3 }));
        fixture.componentRef.setInput('cookedWeightGrams', weight);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('fd-nutrition-editor')).toBeNull();
        expect(root.querySelector('.nutrition-summary__center strong')?.textContent).toBe('310');
        expect(root.querySelector('dd')?.textContent).toContain('30 ');
        const controls = root.querySelectorAll<HTMLButtonElement>('fd-recipe-nutrition-breakdown button');
        expect(controls).toHaveLength(scaleOptions);
        requiredItem(controls, 1).click();
        fixture.detectChanges();
        expect(root.querySelector('.nutrition-summary__center strong')?.textContent).toBe('147');
        fixture.componentRef.setInput('cookedWeightGrams', weight / 2);
        fixture.detectChanges();
        expect(root.querySelector('.nutrition-summary__center strong')?.textContent).toBe('295');
        requiredItem(controls, 2).click();
        fixture.detectChanges();
        expect(root.querySelector('.nutrition-summary__center strong')?.textContent).toBe(String(total));
        expect(formModel().manualCalories).toBe(total);
        expect(formModel().manualProteins).toBe(proteins);
    });

    it('explains a missing cooked weight instead of estimating it from ingredient mass', async () => {
        const { fixture } = await setupComponentAsync('manual');
        fixture.componentRef.setInput('preview', true);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('fd-nutrition-editor')).toBeNull();
        expect(root.querySelector('fd-ui-menu')).toBeNull();
        requiredItem(root.querySelectorAll<HTMLButtonElement>('fd-recipe-nutrition-breakdown button'), 1).click();
        fixture.detectChanges();
        expect(root.textContent).toContain('RECIPE_MANAGE.NUTRITION_VIEW.WEIGHT_NEEDED');
        expect(root.querySelector('.nutrition-summary')).toBeNull();
        const tooLight = 0.01;
        const tooHeavy = 1_000_001;
        for (const invalid of [0, tooLight, tooHeavy]) {
            fixture.componentRef.setInput('cookedWeightGrams', invalid);
            fixture.detectChanges();
            expect(root.textContent).toContain('RECIPE_MANAGE.NUTRITION_VIEW.WEIGHT_NEEDED');
            expect(root.querySelector('.nutrition-summary')).toBeNull();
        }
    });

    it('distinguishes blank calories from an explicit zero and handles per-serving manual inputs', async () => {
        const { fixture, formModel } = await setupComponentAsync('manual');
        fixture.componentRef.setInput('nutritionScaleMode', 'portion');
        const servings = 3;
        const perServing = 120;
        formModel.update(value => ({ ...value, servings, manualCalories: null, manualProteins: 20 }));
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('.nutrition-summary__center strong')?.textContent).toBe('—');
        formModel.update(value => ({ ...value, manualCalories: 0 }));
        fixture.detectChanges();
        expect(root.querySelector('.nutrition-summary__center strong')?.textContent).toBe('0');
        formModel.update(value => ({ ...value, manualCalories: perServing }));
        fixture.detectChanges();
        expect(root.querySelector('.nutrition-summary__center strong')?.textContent).toBe(String(perServing));
        requiredItem(root.querySelectorAll<HTMLButtonElement>('fd-recipe-nutrition-breakdown button'), 2).click();
        fixture.detectChanges();
        expect(root.querySelector('.nutrition-summary__center strong')?.textContent).toBe(String(perServing * servings));
    });
});

it('shows an alcohol row only when its amount is positive', async () => {
    const { fixture, recipeForm } = await setupComponentAsync();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-nutrient="ALCOHOL"]')).toBeNull();
    recipeForm.manualAlcohol().value.set(1);
    fixture.detectChanges();
    expect(host.querySelector('[data-nutrient="ALCOHOL"]')).not.toBeNull();
});

async function setupComponentAsync(nutritionMode: NutritionMode = 'auto'): Promise<RecipeNutritionEditorSetup> {
    await TestBed.configureTestingModule({
        imports: [RecipeNutritionEditorComponent],
        providers: [provideTranslateTesting(), provideRouter([])],
    }).compileComponents();

    const fixture = TestBed.createComponent(RecipeNutritionEditorComponent);
    const formModel = signal(createRecipeFormValue());
    const recipeForm = TestBed.runInInjectionContext(() =>
        form(formModel, path => {
            min(path.manualCalories, 0);
            max(path.manualCalories, MANUAL_NUTRITION_MAX_CALORIES);
            min(path.manualProteins, 0);
            max(path.manualProteins, MANUAL_NUTRITION_MAX_NUTRIENT);
            min(path.manualFats, 0);
            max(path.manualFats, MANUAL_NUTRITION_MAX_NUTRIENT);
            min(path.manualCarbs, 0);
            max(path.manualCarbs, MANUAL_NUTRITION_MAX_NUTRIENT);
            min(path.manualFiber, 0);
            max(path.manualFiber, MANUAL_NUTRITION_MAX_NUTRIENT);
            min(path.manualAlcohol, 0);
            max(path.manualAlcohol, MANUAL_NUTRITION_MAX_NUTRIENT);
        }),
    );
    setRequiredInputs(fixture, recipeForm, nutritionMode);
    fixture.detectChanges();

    return {
        component: fixture.componentInstance,
        fixture,
        formModel,
        recipeForm,
    };
}

function setRequiredInputs(
    fixture: ComponentFixture<RecipeNutritionEditorComponent>,
    formTree: ReturnType<typeof form<RecipeFormValues>>,
    nutritionMode: NutritionMode,
): void {
    fixture.componentRef.setInput('form', formTree);
    fixture.componentRef.setInput('nutritionMode', nutritionMode);
    fixture.componentRef.setInput('nutritionScaleMode', 'recipe');
}
