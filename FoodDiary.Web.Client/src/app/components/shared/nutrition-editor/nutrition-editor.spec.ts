import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form, min, validate } from '@angular/forms/signals';
import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { NutritionEditorComponent, type NutritionFormModel } from './nutrition-editor';
import { NutritionEditorMessagesComponent } from './nutrition-editor-messages';
const MANUAL_DECIMAL_VALUE = 123.5;

type NutritionEditorTestContext = {
    fixture: ComponentFixture<NutritionEditorComponent>;
    el: HTMLElement;
    formModel: ReturnType<typeof signal<NutritionFormModel>>;
    nutritionForm: ReturnType<typeof form<NutritionFormModel>>;
};

async function setupNutritionEditorAsync(): Promise<NutritionEditorTestContext> {
    await TestBed.configureTestingModule({
        imports: [NutritionEditorComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(NutritionEditorComponent);
    const formModel = signal<NutritionFormModel>({
        calories: 0,
        proteins: 0,
        fats: 0,
        carbs: 0,
        fiber: 0,
        alcohol: 0,
    });
    const nutritionForm = TestBed.runInInjectionContext(() =>
        form(formModel, path => {
            min(path.calories, 0);
            validate(path.calories, ({ value }) => (Number.isFinite(value()) ? undefined : { kind: 'invalidNumber' }));
        }),
    );
    fixture.componentRef.setInput('form', {
        calories: nutritionForm.calories,
        proteins: nutritionForm.proteins,
        fats: nutritionForm.fats,
        carbs: nutritionForm.carbs,
        fiber: nutritionForm.fiber,
        alcohol: nutritionForm.alcohol,
    });
    fixture.componentRef.setInput('macroState', {
        isEmpty: true,
        segments: [],
    });

    return {
        fixture,
        el: fixture.nativeElement as HTMLElement,
        formModel,
        nutritionForm,
    };
}

describe('NutritionEditorComponent numeric form binding', () => {
    it('opts into smaller calorie, macro and secondary fields without replacing the editable inputs', async () => {
        const { fixture, el, formModel } = await setupNutritionEditorAsync();
        const macroCount = 3;
        const secondaryCount = 2;
        fixture.detectChanges();
        expect(el.querySelector('.nutrition-editor__input--calories .fd-ui-nutrient-input--lg')).toBeInstanceOf(HTMLElement);
        expect(el.querySelectorAll('.nutrition-editor__grid .fd-ui-nutrient-input--md')).toHaveLength(macroCount + secondaryCount);
        const protein = el.querySelector<HTMLInputElement>('.nutrition-editor__input--proteins input');
        if (protein === null) {
            throw new Error('Expected a protein input.');
        }

        fixture.componentRef.setInput('compact', true);
        fixture.detectChanges();
        expect(el.querySelector('.nutrition-editor--compact .nutrition-editor__input--calories .fd-ui-nutrient-input--sm')).toBeInstanceOf(
            HTMLElement,
        );
        expect(
            el.querySelectorAll('.nutrition-editor__grid:not(.nutrition-editor__grid--secondary) .fd-ui-nutrient-input--sm'),
        ).toHaveLength(macroCount);
        expect(el.querySelectorAll('.nutrition-editor__grid--secondary .fd-ui-nutrient-input--sm')).toHaveLength(secondaryCount);
        expect(el.querySelector('.nutrition-editor__input--proteins input')).toBe(protein);
        protein.value = '123,5';
        protein.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(formModel().proteins).toBe(MANUAL_DECIMAL_VALUE);
    });

    it('should bind typed calories as numbers and reject negative values', async () => {
        const { fixture, el, formModel, nutritionForm } = await setupNutritionEditorAsync();
        fixture.detectChanges();
        const input = el.querySelector<HTMLInputElement>('.nutrition-editor__input--calories input');
        if (input === null) {
            throw new Error('Expected calories input.');
        }

        input.value = '123,5';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(formModel().calories).toBe(MANUAL_DECIMAL_VALUE);
        expect(nutritionForm.calories().valid()).toBe(true);

        input.value = '-1';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(formModel().calories).toBe(-1);
        expect(
            nutritionForm
                .calories()
                .errors()
                .map(error => error.kind),
        ).toEqual(['min']);
        expect(input.value).toBe('-1');
    });
});

describe('NutritionEditorComponent', () => {
    it('should not render error containers when errors are absent', async () => {
        const { el, fixture } = await setupNutritionEditorAsync();

        fixture.detectChanges();

        expect(el.querySelectorAll('.nutrition-editor__errors')).toHaveLength(0);
    });

    it('should not render error containers for blank error text', async () => {
        const { el, fixture } = await setupNutritionEditorAsync();
        fixture.componentRef.setInput('caloriesError', '   ');
        fixture.componentRef.setInput('macrosError', '');

        fixture.detectChanges();

        expect(el.querySelectorAll('.nutrition-editor__errors')).toHaveLength(0);
    });

    it('should render error containers when error text is provided', async () => {
        const { el, fixture } = await setupNutritionEditorAsync();
        fixture.componentRef.setInput('caloriesError', 'Calories are required.');
        fixture.componentRef.setInput('macrosError', 'Macros do not match.');

        fixture.detectChanges();

        const caloriesErrors = el.querySelectorAll('.nutrition-editor__errors');
        expect(caloriesErrors).toHaveLength(1);
        expect(requiredItem(caloriesErrors, 0).textContent).toContain('Calories are required.');

        const macrosErrors = el.querySelectorAll('.nutrition-editor-messages__errors');
        expect(macrosErrors).toHaveLength(1);
        expect(requiredItem(macrosErrors, 0).textContent).toContain('Macros do not match.');
    });

    it('should render field errors below the nutrient cards', async () => {
        const { el, fixture } = await setupNutritionEditorAsync();
        fixture.componentRef.setInput('fieldErrors', {
            proteins: 'Value must be at most 100.',
            fats: 'Value must be at most 100.',
        });

        fixture.detectChanges();

        expect(el.querySelector('.fd-ui-nutrient-input__error')).toBeNull();

        const messagesErrors = el.querySelectorAll('.nutrition-editor-messages__errors');
        expect(messagesErrors).toHaveLength(1);
        const errors = requiredItem(messagesErrors, 0).textContent;
        expect(errors).toContain('NUTRITION_EDITOR.FIELD_LABELS.PROTEINS');
        expect(errors).toContain('NUTRITION_EDITOR.FIELD_LABELS.FATS');
        expect(errors).toContain('Value must be at most 100.');
    });

    it('should use contrast-safe text tokens for nutrient inputs', async () => {
        const { el, fixture } = await setupNutritionEditorAsync();

        fixture.detectChanges();

        const expectedTokens: Record<string, string> = {
            calories: 'var(--fd-color-nutrition-calories-text)',
            proteins: 'var(--fd-color-nutrition-proteins-text)',
            fats: 'var(--fd-color-nutrition-fats-text)',
            carbs: 'var(--fd-color-nutrition-carbs-text)',
            fiber: 'var(--fd-color-nutrition-fiber-text)',
            alcohol: 'var(--fd-color-nutrition-alcohol-text)',
        };

        for (const [nutrient, token] of Object.entries(expectedTokens)) {
            const card = el.querySelector<HTMLElement>(`.nutrition-editor__input--${nutrient} .fd-ui-nutrient-input`);
            expect(card?.style.getPropertyValue('--fd-nutrient-text-color')).toBe(token);
        }
    });

    it('should keep macro bar segments on saturated nutrition colors', async () => {
        const { el, fixture } = await setupNutritionEditorAsync();
        fixture.componentRef.setInput('macroState', {
            isEmpty: false,
            segments: [
                { key: 'proteins', percent: 40 },
                { key: 'fats', percent: 30 },
                { key: 'carbs', percent: 30 },
            ],
        });

        fixture.detectChanges();

        const segments = [...el.querySelectorAll<HTMLElement>('.nutrition-editor__macro-bar-segment')];
        expect(segments.map(segment => segment.style.backgroundColor)).toEqual([
            'var(--fd-color-nutrition-proteins)',
            'var(--fd-color-nutrition-fats)',
            'var(--fd-color-nutrition-carbs)',
        ]);
    });
});

describe('Nutrition editor outline appearance', () => {
    it('hides an empty macro bar and reveals it when nutrients are entered', async () => {
        const { el, fixture } = await setupNutritionEditorAsync();
        fixture.componentRef.setInput('appearance', 'plain');
        fixture.componentRef.setInput('hideEmptyMacroBar', true);
        fixture.detectChanges();
        expect(el.querySelector('.nutrition-editor__macro-bar')?.hasAttribute('hidden')).toBe(true);
        expect(el.querySelectorAll('fd-ui-input')).toHaveLength(
            Object.keys({ calories: 0, proteins: 0, fats: 0, carbs: 0, fiber: 0, alcohol: 0 }).length,
        );
        fixture.componentRef.setInput('macroState', { isEmpty: false, segments: [{ key: 'proteins', percent: 100 }] });
        fixture.detectChanges();
        expect(el.querySelector('.nutrition-editor__macro-bar')).not.toBeNull();
    });
});

describe('plain nutrition read-only mode', () => {
    it('keeps compact inputs read-only in auto mode and editable in manual mode', async () => {
        const { fixture, el } = await setupNutritionEditorAsync();
        fixture.componentRef.setInput('appearance', 'plain');
        fixture.componentRef.setInput('readonly', true);
        fixture.detectChanges();
        const inputs = Array.from(el.querySelectorAll<HTMLInputElement>('fd-ui-input input'));
        expect(inputs.length).toBeGreaterThan(0);
        expect(inputs.every(input => input.readOnly)).toBe(true);
        fixture.componentRef.setInput('readonly', false);
        fixture.detectChanges();
        expect(inputs.every(input => !input.readOnly)).toBe(true);
    });
});

it('preserves the supplied translation parameters for a text warning', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(NutritionEditorMessagesComponent);
    const text = { messageKey: 'NUTRITION_EDITOR.PARTIAL', params: { count: 2 } };
    fixture.componentRef.setInput('warning', { kind: 'text', ...text });
    expect(fixture.componentInstance['warningMessage']()).toEqual(text);
});
