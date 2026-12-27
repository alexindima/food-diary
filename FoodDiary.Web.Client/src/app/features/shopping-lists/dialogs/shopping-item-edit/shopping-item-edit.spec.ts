import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { ShoppingItemEditComponent, type ShoppingItemEditData } from './shopping-item-edit';

async function expectQuantityErrorAsync(fixture: ComponentFixture<ShoppingItemEditComponent>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('SHOPPING_LIST.AMOUNT_ERROR');
    expect(editorInput(element, 'SHOPPING_LIST.ADD_ITEM_AMOUNT').getAttribute('aria-invalid')).toBe('true');
}

describe('shopping item editing', () => {
    it.each([
        ['Ml', 'ML'],
        ['Pcs', 'PCS'],
        [' g ', 'G'],
    ])('displays and retains persisted unit %s when saving another field', async (persistedUnit, selectedUnit) => {
        const ref = { close: vi.fn() };
        await TestBed.configureTestingModule({
            imports: [ShoppingItemEditComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FdUiDialogRef, useValue: ref },
                {
                    provide: FD_UI_DIALOG_DATA,
                    useValue: {
                        initial: { name: 'Oats', amount: 150, unit: persistedUnit, category: null, note: null },
                        productId: null,
                        saveBlocked: signal(false),
                    } satisfies ShoppingItemEditData,
                },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(ShoppingItemEditComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('fd-ui-select button')?.textContent).toContain(`GENERAL.UNITS.${selectedUnit}`);
        fixture.componentInstance['draft'].update(value => ({ ...value, note: 'Keep the original unit' }));
        fixture.componentInstance['save'](new Event('submit'));
        expect(ref.close).toHaveBeenCalledWith(expect.objectContaining({ unit: selectedUnit, note: 'Keep the original unit' }));
    });

    it.each([null, 'product-1'])('keeps product identity fixed only for linked items (%s)', async productId => {
        const ref = { close: vi.fn() };
        await TestBed.configureTestingModule({
            imports: [ShoppingItemEditComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FdUiDialogRef, useValue: ref },
                {
                    provide: FD_UI_DIALOG_DATA,
                    useValue: {
                        initial: { name: 'Oats', amount: 150, unit: 'G', category: null, note: null },
                        productId,
                        saveBlocked: signal(false),
                    } satisfies ShoppingItemEditData,
                },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(ShoppingItemEditComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector<HTMLInputElement>('fd-ui-input input')?.readOnly).toBe(productId !== null);
        expect(element.querySelector<HTMLButtonElement>('fd-ui-select button')?.disabled).toBe(productId !== null);
        expect(element.textContent.includes('SHOPPING_LIST.PRODUCT_IDENTITY_HINT')).toBe(productId !== null);
        expect(editorInput(element, 'SHOPPING_LIST.ADD_ITEM_AMOUNT').disabled).toBe(false);
        expect(element.querySelector('.item-edit__sources')).toBeNull();
        fixture.componentInstance['draft'].update(value => ({ ...value, amount: 200, note: 'For breakfast' }));
        fixture.componentInstance['save'](new Event('submit'));
        expect(ref.close).toHaveBeenCalledWith(expect.objectContaining({ name: 'Oats', unit: 'G', amount: 200, note: 'For breakfast' }));
    });
});

describe('Shopping item sources', () => {
    it('keeps source labels without an assigned day or a translation for a legacy meal code', () => {
        const data: ShoppingItemEditData = {
            productId: null,
            initial: { name: 'Tomatoes', amount: 3, unit: 'G', category: null, note: null },
            sources: [
                { id: 'a', sourceType: 'Recipe', label: 'Soup', amount: 1 },
                { id: 'b', sourceType: 'MealPlan', label: 'Salad', amount: 2, mealType: 'legacy' },
            ],
            saveBlocked: signal(false),
        };
        TestBed.configureTestingModule({
            imports: [ShoppingItemEditComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FdUiDialogRef, useValue: { close: vi.fn() } },
                { provide: FD_UI_DIALOG_DATA, useValue: data },
            ],
        });
        const fixture = TestBed.createComponent(ShoppingItemEditComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const rows = host.querySelector('.item-edit__sources')?.textContent;
        expect(rows).toContain('Soup');
        expect(rows).toContain('Salad');
        expect(rows).not.toContain('MEAL_PLANS.');
    });
});

describe('Shopping item original quantities', () => {
    it('shows original quantities for each meal while editing the purchase amount and changing language', async () => {
        const ref = { close: vi.fn() };
        const data: ShoppingItemEditData = {
            initial: { name: 'Tomatoes', amount: 450, unit: 'G', category: null, note: null },
            productId: 'tomatoes',
            sources: [
                { id: 'a', sourceType: 'MealPlan', label: 'Salad', amount: 250.25, unit: 'g', dayNumber: 1, mealType: 'Lunch' },
                { id: 'b', sourceType: 'MealPlan', label: 'Bruschetta', amount: 199.75, unit: 'G', dayNumber: 2, mealType: 'Dinner' },
            ],
            saveBlocked: signal(false),
        };
        TestBed.configureTestingModule({
            imports: [ShoppingItemEditComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FdUiDialogRef, useValue: ref },
                { provide: FD_UI_DIALOG_DATA, useValue: data },
            ],
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', {
            GENERAL: { UNITS: { G: 'g' } },
            MEAL_PLANS: { DAY: 'Day {{number}}', MEAL_TYPE: { LUNCH: 'Lunch', DINNER: 'Dinner' } },
        });
        translate.setTranslation('ru', {
            GENERAL: { UNITS: { G: 'г' } },
            MEAL_PLANS: { DAY: 'День {{number}}', MEAL_TYPE: { LUNCH: 'Обед', DINNER: 'Ужин' } },
        });
        await firstValueFrom(translate.use('en'));
        const fixture = TestBed.createComponent(ShoppingItemEditComponent);
        const host = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();
        await fixture.whenStable();

        const rows = host.querySelectorAll('.item-edit__sources li');
        expect(rows).toHaveLength(2);
        expect(rows.item(0).textContent).toContain('Salad');
        expect(rows.item(0).textContent).toContain('Day 1 · Lunch');
        expect(rows.item(0).textContent).toContain('250.25 g');
        expect(rows.item(1).textContent).toContain('Bruschetta');
        expect(rows.item(1).textContent).toContain('199.75 g');
        const amount = editorInput(host, 'SHOPPING_LIST.ADD_ITEM_AMOUNT');
        const submit = host.querySelector('footer button[type="submit"]');
        if (!(submit instanceof HTMLButtonElement)) {
            throw new Error('Expected the save button in the editor footer');
        }

        enterValue(amount, '4,5,2');
        submit.click();
        await expectQuantityErrorAsync(fixture);
        expect(ref.close).not.toHaveBeenCalled();
        enterValue(amount, '500,125');
        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();
        await fixture.whenStable();

        expect(rows.item(0).textContent).toContain('250,25 г');
        expect(rows.item(1).textContent).toContain('День 2 · Ужин');
        expect(rows.item(1).textContent).toContain('199,75 г');
        submit.click();
        expect(ref.close).toHaveBeenCalledExactlyOnceWith({ ...data.initial, amount: 500.125, note: '' });
    });
});

describe('Shopping item editor language changes', () => {
    it.each([null, 'Custom category'])('refreshes unit and default category without losing edits (%s)', async customCategory => {
        const ref = { close: vi.fn() };
        TestBed.configureTestingModule({
            imports: [ShoppingItemEditComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FdUiDialogRef, useValue: ref },
                {
                    provide: FD_UI_DIALOG_DATA,
                    useValue: {
                        initial: { name: 'Milk', amount: 150, unit: 'ML', category: 'Dairy', note: null },
                        productId: 'milk',
                        saveBlocked: signal(false),
                    } satisfies ShoppingItemEditData,
                },
            ],
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', {
            GENERAL: { UNITS: { ML: 'ml' } },
            PRODUCT_MANAGE: { PRODUCT_TYPE_OPTIONS: { DAIRY: 'Dairy foods' } },
        });
        translate.setTranslation('ru', {
            GENERAL: { UNITS: { ML: 'мл' } },
            PRODUCT_MANAGE: { PRODUCT_TYPE_OPTIONS: { DAIRY: 'Молочные продукты' } },
        });
        await firstValueFrom(translate.use('en'));
        const fixture = TestBed.createComponent(ShoppingItemEditComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const host = fixture.nativeElement as HTMLElement;
        const category = editorInput(host, 'SHOPPING_LIST.ADD_ITEM_CATEGORY');
        expect(category.value).toBe('Dairy foods');
        expect(host.querySelector('fd-ui-select button')?.textContent).toContain('ml');
        if (customCategory !== null) {
            enterValue(category, customCategory);
        }
        enterValue(editorInput(host, 'SHOPPING_LIST.ADD_ITEM_NOTE'), 'For breakfast');
        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();
        await fixture.whenStable();

        expect(host.querySelector('fd-ui-select button')?.textContent).toContain('мл');
        expect(category.value).toBe(customCategory ?? 'Молочные продукты');
        fixture.componentInstance['save'](new Event('submit'));
        expect(ref.close).toHaveBeenCalledExactlyOnceWith({
            name: 'Milk',
            amount: 150,
            unit: 'ML',
            category: customCategory ?? 'Dairy',
            note: 'For breakfast',
        });
    });
});

describe('Shopping item editor native validation', () => {
    it('guides correction of an invalid row and saves the new name and category', async () => {
        const ref = { close: vi.fn() };
        await TestBed.configureTestingModule({
            imports: [ShoppingItemEditComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FdUiDialogRef, useValue: ref },
                {
                    provide: FD_UI_DIALOG_DATA,
                    useValue: {
                        initial: { name: 'Salt', amount: null, unit: null, category: 'Pantry', note: 'to taste' },
                        productId: null,
                        saveBlocked: signal(false),
                    } satisfies ShoppingItemEditData,
                },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(ShoppingItemEditComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        const name = editorInput(element, 'SHOPPING_LIST.ADD_ITEM_NAME');
        const amount = editorInput(element, 'SHOPPING_LIST.ADD_ITEM_AMOUNT');
        const submit = element.querySelector<HTMLButtonElement>('button[type="submit"]');
        if (submit === null) {
            throw new Error('Expected the shopping item save button');
        }

        enterValue(name, '  ');
        submit.click();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(ref.close).not.toHaveBeenCalled();
        expect(element.ownerDocument.activeElement).toBe(name);

        const correctedName = 'Sea salt flakes';
        enterValue(name, correctedName);
        enterValue(amount, '-1');
        submit.click();
        await expectQuantityErrorAsync(fixture);
        expect(ref.close).not.toHaveBeenCalled();
        expect(element.ownerDocument.activeElement).toBe(amount);

        const category = 'Seasonings';
        enterValue(amount, '');
        enterValue(editorInput(element, 'SHOPPING_LIST.ADD_ITEM_CATEGORY'), category);
        enterValue(editorInput(element, 'SHOPPING_LIST.ADD_ITEM_NOTE'), 'optional');
        submit.click();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(element.querySelector('[role="alert"]')).toBeNull();
        expect(ref.close).toHaveBeenCalledExactlyOnceWith({ name: correctedName, amount: null, unit: null, category, note: 'optional' });
    });
});

function editorInput(element: HTMLElement, label: string): HTMLInputElement {
    const input = Array.from(element.querySelectorAll('input')).find(field => field.getAttribute('aria-label') === label);
    if (input === undefined) {
        throw new Error(`Expected the shopping item editor field ${label}`);
    }
    return input;
}

function enterValue(input: HTMLInputElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
}
