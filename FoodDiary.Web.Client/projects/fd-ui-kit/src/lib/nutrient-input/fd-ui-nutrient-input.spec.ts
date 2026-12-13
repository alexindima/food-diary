import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { FdUiNutrientInputComponent } from './fd-ui-nutrient-input';

const NUMERIC_VALUE = 100;
const INPUT_SIZE = 5;
const MAX_INPUT_SIZE = 8;
const INTEGER_INPUT_VALUE = 123;
const DECIMAL_INPUT_VALUE = 123.5;
const COMMA_INPUT_VALUE = 12.5;
const NEGATIVE_INPUT_VALUE = -1.5;
const FRACTIONAL_INPUT_VALUE = 0.5;
const INTERMEDIATE_INPUT_VALUE = 1.5;

type NutrientInputTestContext = {
    component: FdUiNutrientInputComponent;
    fixture: ComponentFixture<FdUiNutrientInputComponent>;
    host: () => HTMLElement;
    input: () => HTMLInputElement;
};

async function setupNutrientInputAsync(): Promise<NutrientInputTestContext> {
    await TestBed.configureTestingModule({
        imports: [FdUiNutrientInputComponent],
        providers: [],
    }).compileComponents();

    const fixture = TestBed.createComponent(FdUiNutrientInputComponent);
    const component = fixture.componentInstance;
    const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const input = (): HTMLInputElement => {
        const element = host().querySelector<HTMLInputElement>('input');
        if (element === null) {
            throw new Error('Expected nutrient input to exist.');
        }

        return element;
    };

    fixture.detectChanges();

    return { component, fixture, host, input };
}

describe('FdUiNutrientInputComponent', () => {
    it('should render unit label in the label line instead of value line', async () => {
        const { fixture } = await setupNutrientInputAsync();
        fixture.componentRef.setInput('label', 'Proteins');
        fixture.componentRef.setInput('unitLabel', 'g');
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;

        expect(host.querySelector('.fd-ui-nutrient-input__label-text')?.textContent.trim()).toBe('Proteins, g');
        expect(host.querySelector('.fd-ui-nutrient-input__unit')).toBeNull();
    });

    it.each([
        {
            title: 'should build the input accessible name from the label and unit',
            unit: 'g',
            ariaLabel: undefined,
            expected: 'Proteins, g',
        },
        {
            title: 'should prefer an explicit input accessible name',
            unit: undefined,
            ariaLabel: 'Protein amount in grams',
            expected: 'Protein amount in grams',
        },
        {
            title: 'should prefer the explicit name even when a unit is provided',
            unit: 'g',
            ariaLabel: 'Protein amount',
            expected: 'Protein amount',
        },
    ])('$title', async ({ unit, ariaLabel, expected }) => {
        const { fixture, input } = await setupNutrientInputAsync();
        fixture.componentRef.setInput('label', 'Proteins');
        fixture.componentRef.setInput('unitLabel', unit);
        fixture.componentRef.setInput('ariaLabel', ariaLabel);
        fixture.detectChanges();

        expect(input().getAttribute('aria-label')).toBe(expected);
    });

    it('should focus input when the card is pressed', async () => {
        const { host, input } = await setupNutrientInputAsync();

        host()
            .querySelector<HTMLElement>('.fd-ui-nutrient-input')
            ?.dispatchEvent(new Event('pointerdown', { bubbles: true }));

        expect(document.activeElement).toBe(input());
    });

    it.each([
        { state: 'disabled', disabled: true, readOnly: false },
        { state: 'readonly', disabled: false, readOnly: true },
        { state: 'controlReadonly', disabled: false, readOnly: true },
    ])('should not focus input from card press when $state', async ({ state, disabled, readOnly }) => {
        const { fixture, host, input } = await setupNutrientInputAsync();
        fixture.componentRef.setInput(state, true);
        fixture.detectChanges();
        const control = input();
        expect(control.disabled).toBe(disabled);
        expect(control.readOnly).toBe(readOnly);
        control.blur();

        const card = host().querySelector<HTMLElement>('.fd-ui-nutrient-input');
        if (card === null) {
            throw new Error('Expected a nutrient card to press.');
        }
        card.dispatchEvent(new Event('pointerdown', { bubbles: true }));

        expect(document.activeElement).not.toBe(control);
    });
});

describe('FdUiNutrientInputComponent signal form control', () => {
    it('should write value from model', async () => {
        const { component, fixture, input } = await setupNutrientInputAsync();
        component.value.set('42');
        fixture.detectChanges();
        expect(input().value).toBe('42');
    });

    it('should write numeric value from model and convert to string', async () => {
        const { component, fixture, input } = await setupNutrientInputAsync();
        component.value.set(NUMERIC_VALUE);
        fixture.detectChanges();
        expect(input().value).toBe(String(NUMERIC_VALUE));
    });

    it('should write null value as empty string', async () => {
        const { component, fixture, input } = await setupNutrientInputAsync();
        component.value.set('50');
        fixture.detectChanges();
        expect(input().value).toBe('50');

        component.value.set(null);
        fixture.detectChanges();
        expect(input().value).toBe('');
    });

    it('should set disabled state', async () => {
        const { fixture, input } = await setupNutrientInputAsync();

        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();

        expect(input().disabled).toBe(true);
    });

    it('should mark touched on blur', async () => {
        const { component, input } = await setupNutrientInputAsync();

        input().dispatchEvent(new Event('blur'));

        expect(component.touched()).toBe(true);
    });

    it('should hide placeholder while focused', async () => {
        const { fixture, input } = await setupNutrientInputAsync();
        fixture.componentRef.setInput('placeholder', '0');
        fixture.detectChanges();

        input().dispatchEvent(new Event('focus'));
        fixture.detectChanges();
        expect(input().getAttribute('placeholder')).toBeNull();

        input().dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        expect(input().getAttribute('placeholder')).toBe('0');
    });
});

describe('FdUiNutrientInputComponent input handling', () => {
    it('should update value on input', async () => {
        const { component, input } = await setupNutrientInputAsync();

        const inputEl = input();
        inputEl.value = '123';
        inputEl.dispatchEvent(new Event('input'));

        expect(component.value()).toBe(INTEGER_INPUT_VALUE);
    });

    it('should sanitize non-numeric characters for number type', async () => {
        const { component, fixture, input } = await setupNutrientInputAsync();
        fixture.componentRef.setInput('type', 'number');

        const inputEl = input();
        inputEl.value = '12abc3.5';
        inputEl.dispatchEvent(new Event('input'));

        expect(component.value()).toBe(DECIMAL_INPUT_VALUE);
        expect(input().value).toBe('123.5');
    });

    it('should replace comma with dot in number type', async () => {
        const { component, fixture, input } = await setupNutrientInputAsync();
        fixture.componentRef.setInput('type', 'number');

        const inputEl = input();
        inputEl.value = '12,5';
        inputEl.dispatchEvent(new Event('input'));

        expect(component.value()).toBe(COMMA_INPUT_VALUE);
    });

    it('should preserve negative values for form validation', async () => {
        const { component, fixture, input } = await setupNutrientInputAsync();
        input().value = '-1.5';
        input().dispatchEvent(new Event('input'));
        fixture.detectChanges();

        expect(component.value()).toBe(NEGATIVE_INPUT_VALUE);
        expect(input().value).toBe('-1.5');
    });

    it('should emit null for an empty number input', async () => {
        const { component, input } = await setupNutrientInputAsync();
        component.value.set(INTEGER_INPUT_VALUE);
        input().value = '';
        input().dispatchEvent(new Event('input'));

        expect(component.value()).toBeNull();
    });

    it('should retain intermediate decimal text while emitting numeric values', async () => {
        const { component, fixture, input } = await setupNutrientInputAsync();
        for (const [text, value] of [
            ['.', Number.NaN],
            ['.5', FRACTIONAL_INPUT_VALUE],
            ['1.', 1],
            ['1.5', INTERMEDIATE_INPUT_VALUE],
        ] as const) {
            input().value = text;
            input().dispatchEvent(new Event('input'));
            fixture.detectChanges();

            expect(component.value()).toBe(value);
            expect(input().value).toBe(text);
        }
    });

    it('replaces a decimal draft when the model receives a different value', async () => {
        const { component, fixture, input } = await setupNutrientInputAsync();
        input().value = '1.';
        input().dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(input().value).toBe('1.');

        component.value.set(NUMERIC_VALUE);
        fixture.detectChanges();

        expect(input().value).toBe(String(NUMERIC_VALUE));
        expect(input().style.width).toBe(`${String(NUMERIC_VALUE).length}ch`);
    });

    it('should not sanitize text type input', async () => {
        const { component, fixture, input } = await setupNutrientInputAsync();
        fixture.componentRef.setInput('type', 'text');

        const inputEl = input();
        inputEl.value = 'abc123';
        inputEl.dispatchEvent(new Event('input'));

        expect(component.value()).toBe('abc123');
        expect(input().value).toBe('abc123');
    });
});

describe('FdUiNutrientInputComponent dynamic width', () => {
    it('should update inputWidth based on value length', async () => {
        const { component, fixture, input } = await setupNutrientInputAsync();
        component.value.set('12345');
        fixture.detectChanges();
        expect(input().style.width).toBe(`${INPUT_SIZE}ch`);
        expect(input().size).toBe(INPUT_SIZE);
    });

    it('should clamp inputWidth to maxInputChars', async () => {
        const { component, fixture, input } = await setupNutrientInputAsync();
        component.value.set('1234567890');
        fixture.detectChanges();
        expect(input().size).toBe(MAX_INPUT_SIZE);
        expect(input().style.width).toBe(`${MAX_INPUT_SIZE}ch`);
    });

    it('should default inputWidth to 1ch for empty value', async () => {
        const { component, fixture, input } = await setupNutrientInputAsync();
        component.value.set('');
        fixture.detectChanges();
        expect(input().style.width).toBe('1ch');
        expect(input().size).toBe(1);
    });

    it.each([
        { value: '123456', density: 'compact' },
        { value: '1234567', density: 'dense' },
        { value: '12345678', density: 'x-dense' },
    ])('renders $value with $density density', async ({ value, density }) => {
        const { fixture, host, input } = await setupNutrientInputAsync();
        fixture.componentRef.setInput('value', value);
        fixture.detectChanges();
        expect(input().value).toBe(value);
        expect(host().querySelector('.fd-ui-nutrient-input')?.classList).toContain(`fd-ui-nutrient-input--value-${density}`);
    });
});

describe('FdUiNutrientInputComponent concrete field validation', () => {
    it('uses the nutrient label alone without a unit and toggles the rendered error for programmatic validation', async () => {
        const { fixture, input, host } = await setupNutrientInputAsync();
        fixture.componentRef.setInput('label', 'Protein');
        fixture.componentRef.setInput('unitLabel', ' ');
        fixture.componentRef.setInput('ariaLabel', ' ');
        const explanation = 'Enter the amount consumed';
        fixture.componentRef.setInput('error', explanation);
        fixture.detectChanges();

        expect(input().getAttribute('aria-label')).toBe('Protein');
        expect(host().querySelector('.fd-ui-nutrient-input--error')).not.toBeNull();
        expect(host().querySelector('.fd-ui-nutrient-input__error')?.textContent).toContain(explanation);

        fixture.componentRef.setInput('error', '');
        fixture.detectChanges();
        expect(host().querySelector('.fd-ui-nutrient-input--error')).toBeNull();
        expect(host().querySelector('.fd-ui-nutrient-input__error')).toBeNull();
        expect(input().getAttribute('aria-label')).toBe('Protein');
    });
});
