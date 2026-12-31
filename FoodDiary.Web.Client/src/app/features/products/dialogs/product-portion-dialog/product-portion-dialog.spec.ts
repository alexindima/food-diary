import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../shared/models/product.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../shared/models/semantics/meal-quantity';
import { ProductPortionDialogComponent } from './product-portion-dialog';

const RECENT_AMOUNT = 75;
const TYPED_AMOUNT = 42.75;

const product: Product = {
    id: entityId<'product'>('product'),
    name: 'Milk',
    baseAmount: 250,
    baseUnit: MeasurementUnit.ML,
    defaultPortionAmount: 125,
    caloriesPerBase: 100,
    proteinsPerBase: 8,
    fatsPerBase: 4,
    carbsPerBase: 0,
    fiberPerBase: 0,
    unknownNutrients: ['fiberPerBase'],
    alcoholPerBase: 0,
    usageCount: 0,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    isOwnedByCurrentUser: true,
    qualityScore: 90,
    qualityGrade: 'green',
};

function setup(
    overrides: Partial<Product> = {},
    preferredAmount?: number,
): {
    fixture: ComponentFixture<ProductPortionDialogComponent>;
    input: HTMLInputElement;
    host: HTMLElement;
    enter: (value: string) => void;
    submit: () => void;
    press: (index: number) => void;
    close: ReturnType<typeof vi.fn>;
} {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [ProductPortionDialogComponent],
        providers: [
            provideTranslateTesting({ lang: 'en' }),
            { provide: FdUiDialogRef, useValue: { close } },
            { provide: FD_UI_DIALOG_DATA, useValue: { product: { ...product, ...overrides }, preferredAmount } },
        ],
    });
    const fixture = TestBed.createComponent(ProductPortionDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const input = requiredItem(host.querySelectorAll('input'), 0);
    const form = requiredItem(host.querySelectorAll('form'), 0);
    const enter = (value: string): void => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
    };
    const submit = (): void => {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        fixture.detectChanges();
    };
    const press = (index: number): void => {
        requiredItem(host.querySelectorAll<HTMLButtonElement>('.portion__adjust button'), index).click();
        fixture.detectChanges();
    };
    return { fixture, input, host, enter, submit, press, close };
}

it('falls back to a single unit without a usable preset and ignores adjustments during invalid input', () => {
    const { input, fixture, enter, close } = setup({ baseAmount: 0, defaultPortionAmount: NaN }, -1);
    expect(input.value).toBe('1');
    for (const amount of ['', '0']) {
        enter(amount);
        const dialog = fixture.componentInstance;
        const previous = dialog['amount']();
        dialog['adjust'](1);
        expect(dialog['amount']()).toBe(previous);
        expect(dialog['increaseDisabled']()).toBe(true);
        expect(dialog['decreaseDisabled']()).toBe(true);
    }
    expect(close).not.toHaveBeenCalled();
});

describe('ProductPortionDialogComponent', () => {
    it('scales the declared basis, distinguishing known zero and missing nutrients', () => {
        const { input, host, enter } = setup();
        expect(input.value).toBe('125');
        const summary = requiredItem(host.querySelectorAll('.portion__summary > strong'), 0);
        expect(summary.textContent.trim()).toMatch(/^50 /u);
        const macros = host.querySelectorAll('dd');
        expect(Array.from(macros, macro => macro.textContent.trim().split(/\s+/u)[0])).toEqual(['4', '2', '0', '—']);
        enter('62,5');
        expect(summary.textContent.trim()).toMatch(/^25 /u);
        expect(requiredItem(macros, 0).textContent.trim()).toMatch(/^2 /u);
    });

    it('prefers the last amount, offers the product default and returns the decimal exactly', () => {
        const { host, input, enter, submit, close } = setup({}, RECENT_AMOUNT);
        expect(input.value).toBe('75');
        expect(host.querySelector('button[aria-pressed="true"]')?.textContent).toContain('75');
        expect(host.querySelector('button[aria-pressed="false"]')?.textContent).toContain('100');
        expect(host.textContent).toContain('125');
        enter('42,75');
        submit();
        expect(close).toHaveBeenCalledWith(TYPED_AMOUNT);
    });

    it('uses piece presets and fractional piece steps instead of grams', () => {
        const { host, input, press, submit, close } = setup({ baseUnit: MeasurementUnit.PCS, baseAmount: 2, defaultPortionAmount: 1 });
        press(1);
        expect(input.value).toBe('1.5');
        press(0);
        expect(input.value).toBe('1');
        expect(host.textContent).not.toContain('100 PRODUCT_AMOUNT_UNITS_SHORT.PCS');
        submit();
        expect(close).toHaveBeenCalledWith(1);
    });

    it.each(['', '0', '-1', '1,3,5', String(MAXIMUM_CONSUMED_QUANTITY + 1)])(
        'rejects %j for both keyboard and button submission',
        value => {
            const { host, close, enter, submit } = setup();
            enter(value);
            const button = requiredItem(host.querySelectorAll<HTMLButtonElement>('button[type="submit"]'), 0);
            expect(button.disabled).toBe(true);
            submit();
            expect(close).not.toHaveBeenCalled();
            expect(host.querySelector('.portion__summary > strong')?.textContent).toContain('—');
        },
    );

    it('restores valid input with a preset and cancels without adding', () => {
        const { host, fixture, input, close, enter } = setup();
        enter('bad');
        requiredItem(host.querySelectorAll<HTMLButtonElement>('button[aria-pressed="false"]'), 0).click();
        fixture.detectChanges();
        expect(input.value).toBe('100');
        requiredItem(host.querySelectorAll<HTMLButtonElement>('.fd-ui-dialog__footer button'), 0).click();
        expect(close).toHaveBeenCalledWith();
    });
});
