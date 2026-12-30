import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { assert, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { MeasurementUnit, type Product, ProductType, ProductVisibility } from '../../../../../shared/models/product.data';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { PRODUCT_LIST_PAGE_SIZE } from '../product-list.config';
import { ProductCatalogComponent } from './product-catalog';

function createProduct(changes: Partial<Product> = {}): Product {
    return {
        id: entityId<'product'>('yogurt'),
        name: 'Yogurt',
        productType: ProductType.Dairy,
        baseUnit: MeasurementUnit.G,
        baseAmount: 200,
        defaultPortionAmount: 150,
        caloriesPerBase: 126,
        proteinsPerBase: 7,
        fatsPerBase: 0,
        carbsPerBase: 12,
        fiberPerBase: 0,
        alcoholPerBase: 0,
        usageCount: 1,
        visibility: ProductVisibility.Private,
        createdAt: new Date('2026-04-05T10:30:00Z'),
        isOwnedByCurrentUser: true,
        qualityScore: 80,
        qualityGrade: 'green',
        ...changes,
    };
}

function setup(
    product: Product,
    loading = false,
): {
    host: HTMLElement;
    fixture: ComponentFixture<ProductCatalogComponent>;
    component: ProductCatalogComponent;
    update: (product: Product) => void;
} {
    TestBed.configureTestingModule({ imports: [ProductCatalogComponent], providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(ProductCatalogComponent);
    const host = fixture.nativeElement as HTMLElement;
    const update = (next: Product): void => {
        fixture.componentRef.setInput('items', [{ product: next, imageUrl: next.imageUrl }]);
        fixture.detectChanges();
    };
    fixture.componentRef.setInput('favoriteLoadingIds', new Set<string>());
    fixture.componentRef.setInput('loading', loading);
    update(product);
    return { host, fixture, component: fixture.componentInstance, update };
}

function button(host: HTMLElement, selector: string): HTMLButtonElement {
    const element = host.querySelector(selector);
    assert.instanceOf(element, HTMLButtonElement);
    return element;
}

it('marks energy as unavailable when the stored basis is zero', () => {
    const { host } = setup(createProduct({ baseAmount: 0 }));
    expect(host.querySelector('.product-catalog__calories-value')?.textContent).toBe('—');
});

describe('ProductCatalog', () => {
    it.each([
        { baseUnit: MeasurementUnit.G, baseAmount: 200, basis: '100 GENERAL.UNITS.G', calories: '63' },
        { baseUnit: MeasurementUnit.ML, baseAmount: 150, basis: '100 GENERAL.UNITS.ML', calories: '84' },
        { baseUnit: MeasurementUnit.PCS, baseAmount: 3, basis: '1 GENERAL.UNITS.PCS', calories: '42' },
    ])('scales a nonstandard $baseUnit base for comparison', ({ baseUnit, baseAmount, basis, calories }) => {
        const { host } = setup(createProduct({ baseUnit, baseAmount }));
        expect(host.querySelector('.product-catalog__basis')?.textContent).toContain(basis);
        expect(host.querySelector('.product-catalog__calories-value')?.textContent).toBe(calories);
    });

    it('distinguishes missing nutrition from a known zero and updates separators when language changes', () => {
        const { host, fixture } = setup(createProduct({ unknownNutrients: ['fiberPerBase', 'caloriesPerBase'] }));
        const macros = host.querySelectorAll('.product-catalog__nutrient');
        const totalNutrients = 4;
        expect(macros).toHaveLength(totalNutrients);
        expect(macros[0]?.textContent).toContain('3.5');
        expect(macros[1]?.textContent).toContain('0');
        expect(macros[3]?.textContent).toContain('—');
        expect(host.querySelector('.product-catalog__calories-value')?.textContent).toBe('—');
        TestBed.inject(TranslateService).use('ru').subscribe();
        fixture.detectChanges();
        expect(macros[0]?.textContent).toContain('3,5');
    });

    it('keeps detail, serving and favorite actions independent and passes the original product', () => {
        const product = createProduct({ isFavorite: true, brand: 'Farm' });
        const { component, host, fixture } = setup(product);
        const opened = vi.fn();
        const added = vi.fn();
        const toggled = vi.fn();
        component.openProduct.subscribe(opened);
        component.addToMeal.subscribe(added);
        component.favoriteToggle.subscribe(toggled);
        const star = button(host, '.product-catalog__favorite button');
        expect(star.getAttribute('aria-pressed')).toBe('true');
        star.click();
        button(host, '.product-catalog__add button').click();
        expect(opened).not.toHaveBeenCalled();
        expect(added).toHaveBeenCalledExactlyOnceWith(product);
        expect(toggled).toHaveBeenCalledExactlyOnceWith(product);
        const details = button(host, '.product-catalog__open');
        expect(details.textContent).toContain('Farm');
        details.click();
        expect(opened).toHaveBeenCalledExactlyOnceWith(product);
        fixture.componentRef.setInput('favoriteLoadingIds', new Set([product.id]));
        fixture.detectChanges();
        expect(star.disabled).toBe(true);
        expect(details.disabled).toBe(false);
    });

    it('keeps the initial skeleton inert and replaces it with entries as soon as the data is ready', () => {
        const { fixture, host } = setup(createProduct(), true);
        expect(host.querySelectorAll('.product-catalog__placeholder')).toHaveLength(PRODUCT_LIST_PAGE_SIZE);
        expect(host.querySelector('button')).toBeNull();
        fixture.componentRef.setInput('loading', false);
        fixture.detectChanges();
        expect(host.querySelector('fd-skeleton')).toBeNull();
        expect(host.querySelectorAll('.product-catalog__row')).toHaveLength(1);
    });

    it('falls back from the cover to gallery, then to a category icon and retries changed URLs', () => {
        const { host, update, fixture } = setup(
            createProduct({
                imageUrl: '/cover.jpg',
                images: [{ imageAssetId: null, imageUrl: '/extra.jpg' }],
            }),
        );
        const fail = (path: string): void => {
            const img = host.querySelector('fd-product-thumbnail img');
            assert.instanceOf(img, HTMLImageElement);
            expect(img.getAttribute('src')).toBe(path);
            img.dispatchEvent(new Event('error'));
            fixture.detectChanges();
        };
        fail('/cover.jpg');
        fail('/extra.jpg');
        expect(host.querySelector('fd-product-thumbnail fd-ui-icon')).toBeInstanceOf(HTMLElement);
        update(createProduct({ imageUrl: '/replacement.jpg' }));
        expect(host.querySelector('fd-product-thumbnail img')?.getAttribute('src')).toBe('/replacement.jpg');
    });
});
