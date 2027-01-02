import { type Signal, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../../services/auth.service';
import { UserService } from '../../../../../shared/api/user.service';
import { DAILY_NUTRITION } from '../../../../../shared/lib/daily-nutrition';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../../shared/models/product.data';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../../shared/models/semantics/meal-quantity';
import { QuickMealService } from '../../../../meals/contracts/quick-meal';
import { FavoriteProductService } from '../../../api/favorite-product.service';
import { ProductService } from '../../../api/product.service';
import { ProductDetailComponent } from './product-detail';

const product: Product = {
    id: entityId<'product'>('one'),
    name: 'Yogurt',
    isOwnedByCurrentUser: true,
    baseUnit: MeasurementUnit.G,
    baseAmount: 100,
    defaultPortionAmount: 200,
    caloriesPerBase: 74,
    proteinsPerBase: 10,
    fatsPerBase: 2,
    carbsPerBase: 4,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    visibility: ProductVisibility.Private,
    usageCount: 0,
    createdAt: new Date('2026-01-01T12:00:00Z'),
    qualityScore: 83,
    qualityGrade: 'green',
};
const savedAmount = 150;
const existing = 100;
const goals = { calories: 2000, proteins: 110, fats: 70, carbs: 230 };
const extraRemaining = 455;
const replacedRemaining = 529;
const smallAmount = 0.005;
const portionInPieces = 1.5;
const typedAmount = 42.75;
const portionCalories = 111;
const changedCalories = 25;
const originalCalories = 50;

type Spy = ReturnType<typeof vi.fn>;
type DetailTest = {
    root: HTMLElement;
    source: Subject<Product | null>;
    dialog: { close: Spy };
    input: HTMLInputElement;
    submit: HTMLButtonElement;
    component: ProductDetailComponent;
    service: { addProductWithUndo: Spy; setProductPortionWithUndo: Spy };
    fixture: ComponentFixture<ProductDetailComponent>;
    row: { product: Product };
    enter: (value: string) => void;
    readDay: Spy;
    getById: Spy;
};
async function setupAsync(overrides: Partial<Product> = {}, amount = 0, edit = false, loading = false): Promise<DetailTest> {
    const item = { ...product, ...overrides };
    const row = { key: 'product-one', type: 'product', product: item, amount };
    const source = new Subject<Product | null>();
    const getById = vi.fn().mockReturnValue(loading ? source : of(item));
    const service = {
        captureDraftSession: (): Signal<boolean> => signal(true),
        items: signal(amount > 0 ? [row] : []),
        hasItems: signal(amount > 0),
        isSaving: signal(false),
        details: signal({ date: '2026-12-21', time: '12:00' }),
        addProductWithUndo: vi.fn().mockReturnValue(true),
        setProductPortionWithUndo: vi.fn().mockReturnValue(true),
        removeItem: vi.fn(),
    };
    const dialog = { close: vi.fn(), acquireDismissalLock: (): Spy => vi.fn() };
    const readDay = vi.fn().mockReturnValue(of({ goals, calorieGoal: 2000, calories: 640, protein: 46, fat: 21, carbs: 67 }));
    TestBed.configureTestingModule({
        imports: [ProductDetailComponent],
        providers: [
            provideRouter([]),
            provideTranslateTesting(),
            { provide: AuthService, useValue: { getUserId: signal('user'), isAuthenticated: signal(true) } },
            { provide: UserService, useValue: { user: signal({ id: 'user', timeZoneId: null }) } },
            { provide: DAILY_NUTRITION, useValue: readDay },
            { provide: QuickMealService, useValue: service },
            { provide: FD_UI_DIALOG_DATA, useValue: edit ? { product: item, edit: true, preferredAmount: amount } : item },
            { provide: FdUiDialogRef, useValue: dialog },
            { provide: FdUiDialogService, useValue: { open: vi.fn() } },
            { provide: FdUiToastService, useValue: { error: vi.fn(), success: vi.fn() } },
            { provide: ProductService, useValue: { getById } },
            { provide: FavoriteProductService, useValue: {} },
        ],
    });
    const fixture = TestBed.createComponent(ProductDetailComponent);
    fixture.detectChanges();
    if (!loading) {
        await fixture.whenStable();
    }
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const input = requiredItem(root.querySelectorAll('input'), 0);
    const submit = requiredItem(root.querySelectorAll<HTMLButtonElement>('button[type="submit"]'), 0);
    const component = fixture.componentInstance;
    const enter = (value: string): void => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
    };
    return { root, source, dialog, input, submit, component, service, fixture, row, enter, readDay, getById };
}

describe('Product details and portion', () => {
    it('keeps both the previous amount and the new portion visible and changes the day preview only once', async () => {
        const { component, service, submit, fixture, root, input, row, readDay } = await setupAsync(
            { preferredPortionAmount: savedAmount, lastPortionAmount: 170 },
            existing,
        );
        expect(input.value).toBe('150');
        expect(component['draft'].totalAmount()).toBe(existing + savedAmount);
        expect(root.querySelector('.forecast strong')?.textContent).toContain(String(extraRemaining));
        expect(root.querySelector('.energy b')?.textContent).toContain(String(portionCalories));
        requiredItem(root.querySelectorAll<HTMLButtonElement>('fd-ui-segmented-toggle button'), 1).click();
        fixture.detectChanges();
        expect(component['draft'].totalAmount()).toBe(savedAmount);
        expect(root.querySelector('.forecast strong')?.textContent).toContain(String(replacedRemaining));
        submit.click();
        expect(service.setProductPortionWithUndo).toHaveBeenCalledExactlyOnceWith(row, row.product, savedAmount, 'replace');
        expect(service.addProductWithUndo).not.toHaveBeenCalled();
        expect(readDay).toHaveBeenCalledOnce();
    });
    it('prefers the last amount, offers the standard and accepts a typed decimal', async () => {
        const { root, input, enter, submit, service } = await setupAsync({ lastPortionAmount: 75 });
        expect(input.value).toBe('75');
        expect(root.querySelector('.portion__presets button[aria-pressed="true"]')?.textContent).toContain('75');
        expect(root.querySelector('.portion__presets')?.textContent).toContain('200');
        enter('42,75');
        submit.click();
        expect(service.addProductWithUndo).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: product.id }), typedAmount);
    });
    it('uses the exact original amount in edit mode, even below 0.01', async () => {
        const { input, submit, component } = await setupAsync({}, smallAmount, true);
        expect(component['mode']()).toBe('replace');
        expect(input.value).toBe('0.005');
        expect(submit.disabled).toBe(true);
    });
    it('scales the declared basis, distinguishing known zero and missing nutrients', async () => {
        const { root, input, enter } = await setupAsync({
            baseUnit: MeasurementUnit.ML,
            baseAmount: 250,
            defaultPortionAmount: 125,
            caloriesPerBase: 100,
            proteinsPerBase: 8,
            fatsPerBase: 4,
            carbsPerBase: 0,
            unknownNutrients: ['fiberPerBase'],
        });
        expect(input.value).toBe('125');
        expect(root.querySelector('.energy b')?.textContent).toContain(String(originalCalories));
        expect(Array.from(root.querySelectorAll('.portion__macros dd'), el => el.textContent.trim().split(/\s+/u)[0])).toEqual([
            '4',
            '2',
            '0',
            '—',
        ]);
        enter('62,5');
        expect(root.querySelector('.energy b')?.textContent).toContain(String(changedCalories));
        expect(root.querySelector('.proteins dd')?.textContent).toContain('2');
    });
    it('offers half piece adjustments without a conversion into grams', async () => {
        const { root, fixture, input, submit, service } = await setupAsync({
            baseUnit: MeasurementUnit.PCS,
            baseAmount: 2,
            defaultPortionAmount: 1,
        });
        requiredItem(root.querySelectorAll<HTMLButtonElement>('.portion__adjust button'), 1).click();
        fixture.detectChanges();
        expect(input.value).toBe('1.5');
        submit.click();
        expect(service.addProductWithUndo).toHaveBeenCalledWith(
            expect.objectContaining({ baseUnit: MeasurementUnit.PCS }),
            portionInPieces,
        );
    });
    it('deduplicates the cover and includes all the other photos', async () => {
        const { component } = await setupAsync({
            imageUrl: 'a',
            images: ['b', 'a', ' ', 'c', 'd', 'e'].map(imageUrl => ({ imageUrl, imageAssetId: null })),
        });
        expect(component['images']()).toEqual(['a', 'b', 'c', 'd', 'e']);
    });
});

describe('Product confirmation guards', () => {
    it.each(['', '0', '-1', '1,3,5', String(MAXIMUM_CONSUMED_QUANTITY + 1)])('rejects %j and recovers with a preset', async value => {
        const { root, enter, submit, service, fixture } = await setupAsync();
        enter(value);
        expect(submit.disabled).toBe(true);
        requiredItem(root.querySelectorAll('form'), 0).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        expect(service.addProductWithUndo).not.toHaveBeenCalled();
        requiredItem(root.querySelectorAll<HTMLButtonElement>('.portion__presets button'), 0).click();
        fixture.detectChanges();
        expect(submit.disabled).toBe(false);
    });
    it('stays open when a draft mutation fails', async () => {
        const { submit, dialog, service } = await setupAsync();
        service.addProductWithUndo.mockReturnValue(false);
        submit.click();
        expect(dialog.close).not.toHaveBeenCalled();
    });
    it('waits for fresh personal amounts and protects submission after a failed detail read', async () => {
        const { fixture, component, submit, source, getById, input } = await setupAsync({}, 0, false, true);
        expect(submit.disabled).toBe(true);
        source.next(null);
        source.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(submit.disabled).toBe(true);
        getById.mockReturnValue(of({ ...product, preferredPortionAmount: savedAmount }));
        component['detail'].retry();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(input.value).toBe('150');
        expect(submit.disabled).toBe(false);
    });
});
