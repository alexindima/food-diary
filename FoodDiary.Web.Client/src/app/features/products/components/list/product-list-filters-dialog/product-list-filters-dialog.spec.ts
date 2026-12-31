import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { ProductType } from '../../../../../shared/models/product.data';
import { ProductListFiltersDialogComponent } from './product-list-filters-dialog';
import type { ProductListFiltersDialogData } from './product-list-filters-dialog.types';

const FILTER_MIN = 50;
const FILTER_MAX = 100;
const REVERSED_MIN = 200;
const FRACTIONAL_BOUND = 50.5;
type CalorieValue = number | string | null;
const INVALID = 'PRODUCT_LIST.FILTER_CALORIES_INVALID';
const REVERSED = 'PRODUCT_LIST.FILTER_CALORIES_ORDER';
const INVALID_BOUNDS: Array<[CalorieValue, CalorieValue, string | null, string | null]> = [
    [-1, null, INVALID, null],
    ['invalid', null, INVALID, null],
    [Infinity, null, INVALID, null],
    [0, -1, null, INVALID],
    [null, 'invalid', null, INVALID],
    [-1, Infinity, INVALID, INVALID],
    [REVERSED_MIN, FILTER_MAX, null, REVERSED],
];
const VALID_BOUNDS: Array<[CalorieValue, CalorieValue, number | null, number | null]> = [
    [0, 0, 0, 0],
    [null, FILTER_MAX, null, FILTER_MAX],
    [FILTER_MAX, null, FILTER_MAX, null],
    ['', ' ', null, null],
    ['0', String(FILTER_MAX), 0, FILTER_MAX],
    [FRACTIONAL_BOUND, FRACTIONAL_BOUND, FRACTIONAL_BOUND, FRACTIONAL_BOUND],
];

let component: ProductListFiltersDialogComponent;
let dialogRefSpy: { close: ReturnType<typeof vi.fn> };

const defaultData: ProductListFiltersDialogData = {
    onlyMine: false,
    productTypes: [ProductType.Meat, ProductType.Fruit],
    caloriesFrom: null,
    caloriesTo: null,
    hasImage: null,
};

function createComponent(data: ProductListFiltersDialogData = defaultData): ComponentFixture<ProductListFiltersDialogComponent> {
    dialogRefSpy = { close: vi.fn() };

    TestBed.configureTestingModule({
        imports: [ProductListFiltersDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FdUiDialogRef, useValue: dialogRefSpy as Partial<FdUiDialogRef<ProductListFiltersDialogComponent>> },
            { provide: FD_UI_DIALOG_DATA, useValue: data },
        ],
    });

    const fixture = TestBed.createComponent(ProductListFiltersDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    return fixture;
}

describe('ProductListFiltersDialogComponent', () => {
    it('should initialize with provided filter data', () => {
        createComponent({ ...defaultData, onlyMine: true, productTypes: [ProductType.Dairy] });

        expect(component['visibilityValue']).toBe('mine');
        expect(component['selectedTypeValues']()).toEqual([ProductType.Dairy]);
    });

    it('should update product type selection', () => {
        createComponent();

        component['onSelectedTypesChange']([ProductType.Fruit, ProductType.Grain]);

        expect(component['selectedTypeValues']()).toEqual([ProductType.Fruit, ProductType.Grain]);
    });

    it('should apply filters on submit', () => {
        createComponent({ ...defaultData, onlyMine: false, productTypes: [] });

        component['onVisibilityChange']('mine');
        component['onSelectedTypesChange']([ProductType.Seafood]);
        component['onApply']();

        const result = dialogRefSpy.close.mock.calls[0]?.[0] as ProductListFiltersDialogData | undefined;

        expect(result?.onlyMine).toBe(true);
        expect(result?.productTypes).toContain(ProductType.Seafood);
    });

    it.each(INVALID_BOUNDS)('retains an invalid calories draft %s/%s and permits correction', (from, to, fromError, toError) => {
        createComponent();
        component['caloriesFromValue'] = from;
        component['caloriesToValue'] = to;
        component['onApply']();
        expect(dialogRefSpy.close).not.toHaveBeenCalled();
        expect(component['caloriesFromError']()).toBe(fromError);
        expect(component['caloriesToError']()).toBe(toError);
        expect(component['caloriesFromValue']).toBe(from);
        expect(component['caloriesToValue']).toBe(to);
        component['caloriesFromValue'] = FILTER_MIN;
        component['caloriesToValue'] = FILTER_MAX;
        component['onApply']();
        expect(component['caloriesFromError']()).toBeNull();
        expect(component['caloriesToError']()).toBeNull();
        expect(dialogRefSpy.close).toHaveBeenCalledWith(expect.objectContaining({ caloriesFrom: FILTER_MIN, caloriesTo: FILTER_MAX }));
    });

    it.each(VALID_BOUNDS)('accepts valid inclusive or open bounds %s/%s', (from, to, caloriesFrom, caloriesTo) => {
        createComponent();
        component['caloriesFromValue'] = from;
        component['caloriesToValue'] = to;
        component['onApply']();
        expect(dialogRefSpy.close).toHaveBeenCalledExactlyOnceWith({ ...defaultData, caloriesFrom, caloriesTo });
    });

    it('should cancel without applying', () => {
        createComponent();

        component['onCancel']();

        expect(dialogRefSpy.close).toHaveBeenCalledWith(null);
    });
});

describe('ProductListFiltersDialogComponent rendered filters', () => {
    it('sets both native minimums and reports a reversed range only at the upper bound', () => {
        const fixture = createComponent({ ...defaultData, caloriesFrom: REVERSED_MIN, caloriesTo: FILTER_MAX });
        const host = fixture.nativeElement as HTMLElement;
        const inputs = Array.from(host.querySelectorAll<HTMLInputElement>('.product-list-filters-dialog__range input'));
        expect(inputs.map(input => input.min)).toEqual(['0', '0']);

        filterButton(host, 'PRODUCT_LIST.FILTER_APPLY_BUTTON').click();
        fixture.detectChanges();

        expect(dialogRefSpy.close).not.toHaveBeenCalled();
        expect(inputs.map(input => input.getAttribute('aria-invalid'))).toEqual([null, 'true']);
        expect(Array.from(host.querySelectorAll('[role="alert"]'), alert => alert.textContent.trim())).toEqual([REVERSED]);
    });

    it.each([
        { option: 'PRODUCT_LIST.FILTER_IMAGE_WITHOUT', expectedImage: false },
        { option: 'PRODUCT_LIST.FILTER_IMAGE_ANY', expectedImage: null },
    ])('applies all products and $option using the dialog controls', ({ option, expectedImage }) => {
        const initial = { ...defaultData, onlyMine: true, caloriesTo: FILTER_MAX, hasImage: true };
        const fixture = createComponent(initial);
        const host = fixture.nativeElement as HTMLElement;
        const all = filterButton(host, 'PRODUCT_LIST.FILTER_ALL_PRODUCTS');
        const mine = filterButton(host, 'PRODUCT_LIST.FILTER_MY_PRODUCTS');
        const withPhoto = filterButton(host, 'PRODUCT_LIST.FILTER_IMAGE_WITH');
        const photoChoice = filterButton(host, option);
        expect(mine.getAttribute('aria-checked')).toBe('true');
        expect(withPhoto.getAttribute('aria-checked')).toBe('true');

        all.click();
        photoChoice.click();
        fixture.detectChanges();
        expect(all.getAttribute('aria-checked')).toBe('true');
        expect(photoChoice.getAttribute('aria-checked')).toBe('true');
        expect(mine.getAttribute('aria-checked')).toBe('false');
        expect(withPhoto.getAttribute('aria-checked')).toBe('false');
        expect(dialogRefSpy.close).not.toHaveBeenCalled();

        filterButton(host, 'PRODUCT_LIST.FILTER_APPLY_BUTTON').click();
        expect(dialogRefSpy.close).toHaveBeenCalledExactlyOnceWith({ ...initial, onlyMine: false, hasImage: expectedImage });
    });
});

function filterButton(host: HTMLElement, label: string): HTMLButtonElement {
    const button = [...host.querySelectorAll('button')].find(candidate => candidate.textContent.trim() === label);
    if (button === undefined) {
        throw new Error(`Expected product filter control ${label}`);
    }
    return button;
}
