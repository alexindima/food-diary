import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type FieldTree, form, max, min, required } from '@angular/forms/signals';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { DEFAULT_NUTRITION_BASE_AMOUNT } from '../../../../../shared/lib/nutrition.constants';
import { MeasurementUnit } from '../../../../../shared/models/product.data';
import {
    PRODUCT_MAX_PIECE_CALORIES_PER_BASE,
    PRODUCT_MAX_PIECE_NUTRIENT_PER_BASE,
    PRODUCT_MAX_WEIGHT_OR_VOLUME_AMOUNT,
    PRODUCT_MAX_WEIGHT_OR_VOLUME_CALORIES_PER_BASE,
    PRODUCT_MAX_WEIGHT_OR_VOLUME_NUTRIENT_PER_BASE,
} from '../../../lib/product-manage.constants';
import { createProductForm } from '../product-manage-lib/product-manage-form.mapper';
import type { ProductFormValues } from '../product-manage-lib/product-manage-form.types';
import { ProductNutritionEditorComponent } from './product-nutrition-editor';

const FAT_KCAL = 90;
const CARB_KCAL = 20;
const PIECE_BASE_AMOUNT = 1;
const PRODUCT_CALORIES = 10;
const PRODUCT_PROTEINS = 20;
const PRODUCT_FATS = 10;
const PRODUCT_CARBS = 30;
const PORTION_AMOUNT = 250;
const PORTION_WARNING_CALORIES = PRODUCT_MAX_WEIGHT_OR_VOLUME_CALORIES_PER_BASE * (PORTION_AMOUNT / DEFAULT_NUTRITION_BASE_AMOUNT) + 1;
const MAX_PORTION_CALORIES =
    PRODUCT_MAX_WEIGHT_OR_VOLUME_CALORIES_PER_BASE * (PRODUCT_MAX_WEIGHT_OR_VOLUME_AMOUNT / DEFAULT_NUTRITION_BASE_AMOUNT);
const MAX_PORTION_NUTRIENT =
    PRODUCT_MAX_WEIGHT_OR_VOLUME_NUTRIENT_PER_BASE * (PRODUCT_MAX_WEIGHT_OR_VOLUME_AMOUNT / DEFAULT_NUTRITION_BASE_AMOUNT);

let fixture: ComponentFixture<ProductNutritionEditorComponent>;
let component: ProductNutritionEditorComponent;

beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ProductNutritionEditorComponent], providers: [provideTranslateTesting()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
        PRODUCT_MANAGE: { NUTRITION_MODE: { BASE: 'PRODUCT_MANAGE.NUTRITION_MODE.BASE:{{amount}}:{{unit}}' } },
        FORM_ERRORS: { INVALID_MAX_AMOUNT: 'FORM_ERRORS.INVALID_MAX_AMOUNT:{{max}}' },
    });
    translate.use('en');
    fixture = TestBed.createComponent(ProductNutritionEditorComponent);
    component = fixture.componentInstance;
});

it('emits only an explicit serving change', () => {
    const amounts: number[] = [];
    component.amountChange.subscribe(value => amounts.push(value));
    component['adjustServing'](null);
    component['adjustServing'](PORTION_AMOUNT);
    expect(amounts).toEqual([PORTION_AMOUNT]);
});

describe('ProductNutritionEditorComponent options', () => {
    it('refreshes translated options when the language changes', () => {
        setRequiredInputs();
        fixture.detectChanges();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('ru', {
            PRODUCT_MANAGE: { NUTRITION_MODE: { BASE: 'На {{amount}} {{unit}}', PORTION: 'На порцию' } },
            GENERAL: { UNITS: { G: 'г' } },
        });
        translate.use('ru');
        fixture.detectChanges();

        expect(component['nutritionModeOptions']().map(option => option.label)).toEqual(['На 100 г', 'На порцию 100 г']);
        const toggle = (fixture.nativeElement as HTMLElement).querySelector('fd-ui-segmented-toggle');
        expect(toggle?.textContent).toContain('На 100 г');
        expect(toggle?.textContent).toContain('На порцию');
    });

    it('builds base and portion mode options from current base unit', () => {
        const productForm = createProductSignalForm();
        setRequiredInputs(productForm);
        fixture.detectChanges();

        expect(component['nutritionModeOptions']()).toEqual([
            {
                value: 'base',
                label: `PRODUCT_MANAGE.NUTRITION_MODE.BASE:${DEFAULT_NUTRITION_BASE_AMOUNT}:GENERAL.UNITS.G`,
            },
            {
                value: 'portion',
                label: 'PRODUCT_MANAGE.NUTRITION_MODE.PORTION 100 GENERAL.UNITS.G',
            },
        ]);
    });

    it('updates base amount label when base unit changes to pieces', () => {
        const productForm = createProductSignalForm();
        setRequiredInputs(productForm);
        fixture.detectChanges();

        productForm.baseUnit().value.set(MeasurementUnit.PCS);
        fixture.detectChanges();

        expect(component['nutritionModeOptions']()[0]).toEqual({
            value: 'base',
            label: `PRODUCT_MANAGE.NUTRITION_MODE.BASE:${PIECE_BASE_AMOUNT}:GENERAL.UNITS.PCS`,
        });
    });
});

describe('ProductNutritionEditorComponent preview', () => {
    it('scales the calories once and does not treat missing macros as zero', () => {
        const fields = createProductSignalForm({
            ...createProductForm(),
            defaultPortionAmount: 50,
            caloriesPerBase: 200,
            proteinsPerBase: 0,
            fatsPerBase: 10,
            carbsPerBase: null,
        });
        setRequiredInputs(fields);
        fixture.detectChanges();
        expect(component['preview']()).toMatchObject({ calories: 100, macros: [{ amount: 0 }, { amount: 5 }, { amount: null }] });
        expect(component['segments']()).toEqual([]);
        const perPortion = createProductSignalForm({ ...fields().value(), caloriesPerBase: 100, carbsPerBase: 5 });
        setRequiredInputs(perPortion, 'portion');
        fixture.detectChanges();
        expect(component['preview']()).toMatchObject({ calories: 100, less: 45, more: 55 });
        expect(component['segments']().map(row => row.value)).toEqual([0, FAT_KCAL, CARB_KCAL]);
    });
});
describe('ProductNutritionEditorComponent nutrition signals', () => {
    it('derives current warnings and macro distribution before another render', () => {
        const productForm = createProductSignalForm({
            ...createProductForm(),
            caloriesPerBase: 10,
            proteinsPerBase: 20,
            fatsPerBase: 10,
            carbsPerBase: 30,
        });
        setRequiredInputs(productForm);
        fixture.detectChanges();
        expect(component['nutritionWarning']()).toMatchObject({ expectedCalories: 290 });

        productForm.proteinsPerBase().value.set(0);

        expect(component['nutritionWarning']()).toEqual({ kind: 'caloriesMismatch', expectedCalories: 210, actualCalories: 10 });
        expect(component['macroBarState']().segments.map(segment => segment.key)).toEqual(['fats', 'carbs']);
    });

    it('calculates macro distribution and calorie mismatch warning from form values', () => {
        const productForm = createProductSignalForm({
            ...createProductForm(),
            caloriesPerBase: PRODUCT_CALORIES,
            proteinsPerBase: PRODUCT_PROTEINS,
            fatsPerBase: PRODUCT_FATS,
            carbsPerBase: PRODUCT_CARBS,
        });
        setRequiredInputs(productForm);
        fixture.detectChanges();

        expect(component['macroBarState']().isEmpty).toBe(false);
        expect(component['macroBarState']().segments.map(segment => segment.key)).toEqual(['proteins', 'fats', 'carbs']);
        expect(component['nutritionWarning']()).toEqual({
            kind: 'caloriesMismatch',
            expectedCalories: 290,
            actualCalories: PRODUCT_CALORIES,
        });
    });

    it('updates macro distribution when nutrition values change', () => {
        const productForm = createProductSignalForm();
        setRequiredInputs(productForm);
        fixture.detectChanges();

        expect(component['macroBarState']().isEmpty).toBe(true);

        productForm.proteinsPerBase().value.set(PRODUCT_PROTEINS);
        fixture.detectChanges();

        expect(component['macroBarState']()).toEqual({
            isEmpty: false,
            segments: [{ key: 'proteins', percent: 100 }],
        });
    });
});

describe('ProductNutritionEditorComponent validation messages', () => {
    it('returns calories required error when calories control is invalid and touched', () => {
        const productForm = createProductSignalForm();
        setRequiredInputs(productForm);
        fixture.detectChanges();

        productForm.caloriesPerBase().markAsTouched();

        expect(component['caloriesError']()).toBe('PRODUCT_MANAGE.NUTRITION_ERRORS.CALORIES_REQUIRED');
    });

    it('allows zero calories and empty optional macros', () => {
        const productForm = createProductSignalForm();
        setRequiredInputs(productForm);
        fixture.detectChanges();

        productForm.proteinsPerBase().markAsTouched();
        productForm.fatsPerBase().markAsTouched();
        productForm.carbsPerBase().markAsTouched();
        productForm.alcoholPerBase().markAsTouched();

        productForm.caloriesPerBase().value.set(0);
        productForm.caloriesPerBase().markAsTouched();
        expect(component['caloriesError']()).toBeNull();
        expect(component['nutritionFieldErrors']().proteins).toBeNull();
    });

    it('returns nutrition max errors for individual nutrient fields', () => {
        const productForm = createProductSignalForm();
        setRequiredInputs(productForm);
        fixture.detectChanges();

        productForm.caloriesPerBase().value.set(PRODUCT_MAX_WEIGHT_OR_VOLUME_CALORIES_PER_BASE + 1);
        productForm.caloriesPerBase().markAsTouched();
        productForm.proteinsPerBase().value.set(PRODUCT_MAX_WEIGHT_OR_VOLUME_NUTRIENT_PER_BASE + 1);
        productForm.proteinsPerBase().markAsTouched();

        expect(component['nutritionFieldErrors']().calories).toBe(
            `FORM_ERRORS.INVALID_MAX_AMOUNT:${PRODUCT_MAX_WEIGHT_OR_VOLUME_CALORIES_PER_BASE}`,
        );
        expect(component['nutritionFieldErrors']().proteins).toBe(
            `FORM_ERRORS.INVALID_MAX_AMOUNT:${PRODUCT_MAX_WEIGHT_OR_VOLUME_NUTRIENT_PER_BASE}`,
        );
        expect(component['caloriesError']()).toBeNull();
    });

    it('scales max values for the maximum allowed portion amount', () => {
        const productForm = createProductSignalForm({
            ...createProductForm(),
            defaultPortionAmount: PORTION_AMOUNT,
        });
        setRequiredInputs(productForm, 'portion');
        fixture.detectChanges();

        expect(component['maxCalories']()).toBe(MAX_PORTION_CALORIES);
        expect(component['maxNutrient']()).toBe(MAX_PORTION_NUTRIENT);
    });

    it('shows only a field error when nutrition exceeds the current portion range', () => {
        const productForm = createProductSignalForm({
            ...createProductForm(),
            defaultPortionAmount: PORTION_AMOUNT,
            caloriesPerBase: PORTION_WARNING_CALORIES,
            proteinsPerBase: 0,
        });
        setRequiredInputs(productForm, 'portion');
        fixture.detectChanges();

        expect(component['nutritionWarning']()).toBeNull();
        expect(component['nutritionFieldErrors']().calories).toContain('PRODUCT_MANAGE.LIMIT');
    });

    it('uses wider per-piece nutrition limits', () => {
        const productForm = createProductSignalForm({
            ...createProductForm(),
            baseUnit: MeasurementUnit.PCS,
            baseAmount: 1,
            defaultPortionAmount: 1,
        });
        setRequiredInputs(productForm);
        fixture.detectChanges();

        expect(component['maxCalories']()).toBe(PRODUCT_MAX_PIECE_CALORIES_PER_BASE);
        expect(component['maxNutrient']()).toBe(PRODUCT_MAX_PIECE_NUTRIENT_PER_BASE);
    });
});

function setRequiredInputs(productForm = createProductSignalForm(), nutritionMode: 'base' | 'portion' = 'base'): void {
    fixture.componentRef.setInput('form', productForm);
    fixture.componentRef.setInput('nutritionMode', nutritionMode);
}

function createProductSignalForm(model = createProductForm()): FieldTree<ProductFormValues> {
    const formModel = signal(model);
    return TestBed.runInInjectionContext(() =>
        form(formModel, path => {
            required(path.caloriesPerBase);
            min(path.caloriesPerBase, 0);
            max(path.caloriesPerBase, PRODUCT_MAX_WEIGHT_OR_VOLUME_CALORIES_PER_BASE);
            min(path.proteinsPerBase, 0);
            max(path.proteinsPerBase, PRODUCT_MAX_WEIGHT_OR_VOLUME_NUTRIENT_PER_BASE);
            min(path.fatsPerBase, 0);
            max(path.fatsPerBase, PRODUCT_MAX_WEIGHT_OR_VOLUME_NUTRIENT_PER_BASE);
            min(path.carbsPerBase, 0);
            max(path.carbsPerBase, PRODUCT_MAX_WEIGHT_OR_VOLUME_NUTRIENT_PER_BASE);
            min(path.fiberPerBase, 0);
            max(path.fiberPerBase, PRODUCT_MAX_WEIGHT_OR_VOLUME_NUTRIENT_PER_BASE);
            min(path.alcoholPerBase, 0);
            max(path.alcoholPerBase, PRODUCT_MAX_WEIGHT_OR_VOLUME_NUTRIENT_PER_BASE);
        }),
    );
}
