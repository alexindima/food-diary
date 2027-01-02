import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { BehaviorSubject, type Observable, of } from 'rxjs';
import { beforeEach, describe, expect, it, type Mock, onTestFinished, vi } from 'vitest';

import { stubScrollIntoView } from '../../../../../../testing/dom-testing';
import { APP_SEARCH_DEBOUNCE_MS } from '../../../../../config/runtime-ui.tokens';
import { AuthService } from '../../../../../services/auth.service';
import { UserService } from '../../../../../shared/api/user.service';
import type { PageOf } from '../../../../../shared/models/page-of.data';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../../shared/models/product.data';
import { type Recipe, RecipeVisibility } from '../../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../../shared/models/semantics/meal-quantity';
import { EXTERNAL_BARCODE_LOOKUP, PRODUCT_PICKER } from '../../../../products/contracts/product-lookup';
import { RECIPE_PICKER } from '../../../../recipes/contracts/recipe-lookup';
import { DAILY_NUTRITION, type DailyNutritionResult } from '../../../../statistics/contracts/daily-nutrition';
import { productPickerEntry } from '../../../lib/meal-picker/meal-picker-catalog.facade';
import type { MealPickerContext } from '../../../lib/meal-picker/meal-picker-selection.facade';
import { MealPickerComponent } from './meal-picker';

const code = '0012345678905';
const milk: Product = {
    id: entityId<'product'>('milk'),
    name: 'Milk',
    brand: ' Dairy ',
    barcode: code,
    baseAmount: 100,
    baseUnit: MeasurementUnit.ML,
    defaultPortionAmount: 200,
    preferredPortionAmount: 150,
    caloriesPerBase: 60,
    proteinsPerBase: 3,
    carbsPerBase: 5,
    fatsPerBase: 3,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    usageCount: 1,
    qualityScore: 80,
    qualityGrade: 'green',
    isOwnedByCurrentUser: true,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-12-30'),
};
const dish: Recipe = {
    id: entityId<'recipe'>('pudding'),
    name: 'Pudding',
    servings: 2,
    totalCalories: 300,
    steps: [],
    usageCount: 1,
    visibility: RecipeVisibility.Public,
    isOwnedByCurrentUser: false,
    isNutritionAutoCalculated: true,
    createdAt: utcInstant('2026-12-30T00:00:00Z'),
};
const context: MealPickerContext = { date: '2026-12-30', time: '12:00', mealType: 'LUNCH', calorieOffset: 10 };
const daily = { calorieGoal: 2000, calories: 200, protein: 20, fat: 10, carbs: 15 };
const accept = '.actions fd-ui-button:last-child button';
const cancel = '.actions fd-ui-button:first-child button';
const scan = '.search fd-ui-button button';
const add = '.commands fd-ui-button:last-child button';
const camera = 'fd-barcode-camera';
const search = '.search fd-ui-input';
const summary = 'fd-meal-picker-summary';

function page<T>(data: T[]): PageOf<T> {
    return { page: 1, totalPages: 1, totalItems: data.length, limit: 10, data };
}

type Picker = {
    host: HTMLElement;
    result: BehaviorSubject<DailyNutritionResult>;
    readyAsync: () => Promise<void>;
    close: Mock;
    open: Mock;
    byBarcode: Mock;
    scroll: Mock;
    click: (selector: string) => void;
    emit: (selector: string, event: string, value?: unknown) => void;
    render: () => void;
    delayedClear: () => void;
};

beforeEach(() => {
    stubScrollIntoView();
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
});

function setup(details: MealPickerContext = context): Picker {
    const result = new BehaviorSubject<DailyNutritionResult>(daily);
    const close = vi.fn();
    const open = vi.fn().mockReturnValue({ afterClosed: () => of(null), close: vi.fn() });
    const byBarcode = vi.fn().mockReturnValue(of(page([milk])));
    const emptyProducts = (): Observable<PageOf<Product>> => of(page([]));
    const products = {
        recentPortions: (): Observable<Product[]> => of([milk]),
        products: emptyProducts,
        favorites: emptyProducts,
        byBarcode,
    };
    const recipes = {
        scoped: (tab: string): Observable<PageOf<Recipe>> => of(page(tab === 'recent' ? [dish] : [])),
        recipes: (): Observable<PageOf<Recipe>> => of(page([])),
    };
    TestBed.configureTestingModule({
        imports: [MealPickerComponent],
        providers: [
            provideRouter([]),
            { provide: AuthService, useValue: { isAuthenticated: (): boolean => true, getUserId: (): string => 'owner' } },
            { provide: UserService, useValue: { user: signal({ id: 'owner', timeZoneId: 'UTC' }) } },
            { provide: DAILY_NUTRITION, useValue: (): Observable<DailyNutritionResult> => result },
            provideTranslateService({ lang: 'en' }),
            { provide: FdUiDialogRef, useValue: { close } },
            { provide: FdUiDialogService, useValue: { open } },
            { provide: PRODUCT_PICKER, useValue: products },
            { provide: RECIPE_PICKER, useValue: recipes },
            { provide: EXTERNAL_BARCODE_LOOKUP, useValue: (): Observable<null> => of(null) },
            { provide: APP_SEARCH_DEBOUNCE_MS, useValue: 0 },
        ],
    });
    const fixture = TestBed.createComponent(MealPickerComponent);
    fixture.componentRef.setInput('context', details);
    const host = fixture.nativeElement as HTMLElement;
    const render = (): void => {
        fixture.detectChanges();
    };
    render();
    const scroll = vi.fn();
    const previousScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo');
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scroll });
    onTestFinished(() => {
        if (previousScroll === undefined) {
            Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
        } else {
            Object.defineProperty(HTMLElement.prototype, 'scrollTo', previousScroll);
        }
    });
    function click(selector: string): void {
        const button = host.querySelector(selector);
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error(`Missing picker button ${selector}`);
        }
        button.click();
        render();
    }
    function emit(selector: string, event: string, value?: unknown): void {
        fixture.debugElement.query(By.css(selector)).triggerEventHandler(event, value);
        render();
    }
    async function readyAsync(): Promise<void> {
        await fixture.whenStable();
        render();
    }
    const clear = fixture.debugElement.query(By.css(search)).listeners.find(event => event.name === 'suffixButtonClicked');
    if (clear === undefined) {
        throw new Error('Missing search clear listener');
    }
    const delayedClear = (): void => {
        const clearSearch = clear.callback as () => void;
        clearSearch();
        render();
    };
    return { host, result, readyAsync, close, open, byBarcode, scroll, click, emit, render, delayedClear };
}

describe('Meal picker composition', () => {
    it('shows the meal time and suggested portions and blocks confirmation before selecting food', () => {
        const { host, click, emit, close } = setup();
        expect(host.querySelector('.when')?.textContent).toContain(context.time);
        expect(host.querySelector('.mobile-time')?.textContent).toContain('MEAL_TYPES.LUNCH');
        emit(summary, 'confirm');
        expect(close).not.toHaveBeenCalled();
        click('.list .details');
        expect(host.querySelector(accept)?.textContent).toContain('MEAL_PICKER.SELECT');
        const labels = Array.from(host.querySelectorAll('.portions button'), button => button.textContent.trim().split(' ')[0]);
        expect(labels).toEqual(['100', '150', '200']);
        click('.list .details');
        expect(host.querySelector('.portions')).toBeNull();
        click('.list .toggle');
        expect(host.querySelector('.list .toggle')?.getAttribute('aria-pressed')).toBe('true');
        click('.list .toggle');
        expect(host.querySelector('.list .toggle')?.getAttribute('aria-pressed')).toBe('false');
        expect(host.querySelector('.contents .item')).toBeNull();
    });
    it('edits portions, reviews a mixed selection and returns foods in the chosen order', async () => {
        const { host, click, close, readyAsync } = setup();
        await readyAsync();
        click('.list .toggle');
        expect(host.querySelector('.balance')?.textContent).toContain('MEAL_PICKER.LEFT');
        expect(host.querySelector('.balance strong')?.textContent).toContain('100');
        click('.preview');
        expect(host.querySelector('.picker.review')).not.toBeNull();
        click('.contents .details');
        expect(host.querySelector(accept)?.textContent).toContain('MEAL_PICKER.APPLY');
        click('.portions button:first-child');
        click(accept);
        expect(host.querySelector('.total span strong')?.textContent).toBe('60');
        click('.preview');
        click('.list .item:nth-child(2) .details');
        click('.portions button:last-of-type');
        click(accept);
        expect(host.querySelectorAll('.preview img')).toHaveLength(2);
        expect(host.querySelector('.balance')?.textContent).toContain('MEAL_PICKER.OVER');
        expect(host.querySelector('.balance strong')?.textContent).toContain('170');
        expect(host.querySelector<HTMLElement>('.track div')?.style.width).toBe('100%');
        click('.bottom button');
        expect(close).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ product: milk, amount: 100, additional: [expect.objectContaining({ recipe: dish, amount: 2 })] }),
        );
    });

    it('hides the estimate when the daily goal, logged calories or selected nutrients cannot be used', async () => {
        const { host, click, result, open, readyAsync } = setup();
        await readyAsync();
        expect(host.querySelector('.balance')).not.toBeNull();
        for (const value of [null, 'incomplete', { ...daily, calorieGoal: 0 }] as const) {
            result.next(value);
            await readyAsync();
            expect(host.querySelector('.balance')).toBeNull();
        }
        result.next(daily);
        await readyAsync();
        expect(host.querySelector('.balance')).not.toBeNull();
        open.mockReturnValueOnce({ afterClosed: () => of({ ...milk, unknownNutrients: ['caloriesPerBase'] }), close: vi.fn() });
        click(add);
        click(accept);
        expect(host.querySelector('.total span strong')?.textContent).toBe('—');
        expect(host.querySelector('.balance')).toBeNull();
    });

    it('keeps an invalid day and an unknown meal total editable without displaying a misleading balance', () => {
        const { host, close, click } = setup({ ...context, date: 'invalid', calorieOffset: null, mealType: null });
        expect(host.querySelector('.when')?.textContent).toContain('invalid');
        expect(host.querySelector('.mobile-time')?.textContent).toContain('MEAL_TYPES.OTHER');
        click('.list .toggle');
        expect(host.querySelector('.balance')).toBeNull();
        click('.heading button');
        expect(close).toHaveBeenCalledExactlyOnceWith(null);
    });
});

describe('Meal picker browsing', () => {
    it('restores each list position after switching tabs or clearing a search', async () => {
        const { host, emit, scroll, render } = setup();
        const list = host.querySelector<HTMLElement>('.list');
        if (list === null) {
            throw new Error('Missing catalog');
        }
        const top = 75;
        list.scrollTop = top;
        emit('fd-ui-tabs', 'selectedValueChange', 'invalid');
        expect(scroll).not.toHaveBeenCalled();
        emit('fd-ui-tabs', 'selectedValueChange', 'favorites');
        expect(host.querySelector('.list .empty')?.textContent).toContain('MEAL_PICKER.EMPTY.FAVORITES');
        expect(scroll).toHaveBeenLastCalledWith({ top: 0 });
        list.scrollTop = 0;
        emit(search, 'valueChange', 'missing');
        await vi.waitFor(() => {
            render();
            expect(host.querySelector('.list .empty')?.textContent).toContain('MEAL_PICKER.EMPTY_SEARCH');
        });
        emit(search, 'valueChange', null);
        expect(host.querySelector('.list .empty')?.textContent).toContain('MEAL_PICKER.EMPTY.FAVORITES');
        emit('fd-ui-tabs', 'selectedValueChange', 'recent');
        expect(scroll).toHaveBeenLastCalledWith({ top });
        expect(host.querySelector('.list .details')?.textContent).toContain(milk.name);
    });

    it('ignores late clear events from the search field while the camera replaces the list', () => {
        const { host, click, delayedClear, scroll } = setup();
        click(scan);
        delayedClear();
        expect(host.querySelector(camera)).not.toBeNull();
        expect(scroll).not.toHaveBeenCalled();
        click('.scan .back button');
        expect(host.querySelector('.list .details')?.textContent).toContain(milk.name);
        expect(scroll).toHaveBeenLastCalledWith({ top: 0 });
    });

    it('retains the search after cancelling product creation and only adds the confirmed portion', async () => {
        const { host, click, emit, close, open, render } = setup();
        emit(search, 'valueChange', ' Milk ');
        await vi.waitFor(() => {
            render();
            expect(host.querySelector('.list .empty')?.textContent).toContain('MEAL_PICKER.EMPTY_SEARCH');
        });
        click(add);
        expect(open.mock.lastCall?.[1]).toMatchObject({ data: { initialName: milk.name } });
        expect(host.querySelector('.match')).toBeNull();
        open.mockReturnValueOnce({ afterClosed: () => of(milk), close: vi.fn() });
        click(add);
        expect(host.querySelector('.match strong')?.textContent).toBe(milk.name);
        expect(host.querySelector('.contents .item')).toBeNull();
        click(accept);
        click('.bottom button');
        expect(close).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ product: milk, amount: milk.preferredPortionAmount, additional: [] }),
        );
    });
});

describe('Meal picker barcode review', () => {
    it('sums duplicate scans, blocks a premature confirmation and undoes only the last portion', () => {
        const { host, click, emit, close } = setup();
        click(scan);
        emit(camera, 'scanned', code);
        expect(host.querySelector('.match strong')?.textContent).toBe(milk.name);
        expect(host.querySelector(accept)?.textContent).toContain('MEAL_PICKER.ACCEPT_NEXT');
        click(accept);
        expect(host.querySelector('.notice')).not.toBeNull();
        emit(camera, 'scanned', code);
        expect(host.querySelector(accept)?.textContent).toContain('MEAL_PICKER.ADD_MORE');
        emit(summary, 'confirm');
        expect(close).not.toHaveBeenCalled();
        emit('fd-meal-picker-portion', 'accept', { ...productPickerEntry(milk), amount: Number.NaN });
        expect(host.querySelector('.match')).not.toBeNull();
        click(accept);
        expect(host.querySelector('.contents .quantity')?.textContent).toContain('300');
        click('.notice button');
        expect(host.querySelector('.contents .quantity')?.textContent).toContain('150');
        click('.scan .back button');
        expect(host.querySelector('.list .item.added')).not.toBeNull();
        click('.bottom button');
        expect(close).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ product: milk, amount: milk.preferredPortionAmount, additional: [] }),
        );
    });

    it('supports both match buttons and returning to the catalog after accepting one of several candidates', () => {
        const { host, click, emit, byBarcode, close } = setup();
        const other = { ...milk, id: entityId<'product'>('second'), name: 'Other milk' };
        byBarcode.mockReturnValue(of(page([milk, other])));
        emit(search, 'valueChange', code);
        click(scan);
        expect(host.querySelector('.match')).toBeNull();
        emit(camera, 'scanned', code);
        click('.scan .details');
        expect(host.querySelector('.match strong')?.textContent).toBe(milk.name);
        click(cancel);
        expect(host.querySelector('.contents .item')).toBeNull();
        emit(camera, 'scanned', code);
        click('.scan .item:nth-child(2) .toggle');
        expect(host.querySelector('.match strong')?.textContent).toBe(other.name);
        emit('fd-ui-checkbox', 'checkedChange', false);
        expect(host.querySelector(accept)?.textContent).toContain('MEAL_PICKER.ACCEPT_RETURN');
        click(accept);
        expect(host.querySelector(camera)).toBeNull();
        click('.bottom button');
        expect(close).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ product: other, additional: [] }));
    });

    it('rejects blank, zero and overflowing quantities even on Enter when a draft already contains the item', () => {
        const remaining = 50;
        const existing = new Map([[productPickerEntry(milk).key, MAXIMUM_CONSUMED_QUANTITY - remaining]]);
        const { host, click, emit, render, close } = setup({ ...context, existing });
        click(scan);
        emit(camera, 'scanned', code);
        const input = host.querySelector<HTMLInputElement>('.portions input');
        if (input === null) {
            throw new Error('Missing portion quantity');
        }
        function enter(field: HTMLInputElement, value: string): void {
            field.value = value;
            field.dispatchEvent(new Event('input', { bubbles: true }));
            render();
            field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            render();
        }
        for (const value of ['', '0', String(remaining + 1)]) {
            enter(input, value);
            expect(host.querySelector('fd-meal-picker-portion [role=alert]')?.textContent).toContain('MEAL_PICKER.RANGE');
            expect(host.querySelector('.contents .item')).toBeNull();
        }
        enter(input, String(remaining));
        expect(host.querySelector('.contents .quantity')?.textContent).toContain(String(remaining));
        click('.scan .back button');
        click('.bottom button');
        expect(close).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ product: milk, amount: remaining, additional: [] }));
    });
});
