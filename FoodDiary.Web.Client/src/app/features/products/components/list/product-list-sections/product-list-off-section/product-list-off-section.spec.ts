import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import type { OpenFoodFactsProduct } from '../../../../models/open-food-facts.data';
import { ProductListOffSectionComponent } from './product-list-off-section';

describe('ProductListOffSectionComponent', () => {
    it('should render open food facts products', async () => {
        const product = createOffProduct();
        const { fixture } = await setupComponentAsync({ products: [product] });
        const element = fixture.nativeElement as HTMLElement;

        expect(element.textContent).toContain('PRODUCT_LIST.OFF_RESULTS');
        expect(element.textContent).toContain(product.name);
        expect(element.textContent).toContain(product.brand);
    });

    it('should emit opened open food facts products', async () => {
        const product = createOffProduct();
        const { component, fixture } = await setupComponentAsync({ products: [product] });
        const handler = vi.fn();
        component['productOpen'].subscribe(handler);

        const row = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.product-list__off-card');
        expect(row).toBeInstanceOf(HTMLButtonElement);
        expect(row?.classList.contains('fd-ui-card-surface')).toBe(true);
        row?.click();

        expect(handler).toHaveBeenCalledWith(product);
        expect(handler).toHaveBeenCalledOnce();
    });

    it('should render loading state without products', async () => {
        const { fixture } = await setupComponentAsync({ isLoading: true });
        const element = fixture.nativeElement as HTMLElement;

        expect(element.textContent).toContain('PRODUCT_LIST.OFF_RESULTS');
        expect(element.querySelector('fd-ui-card [aria-busy="true"] fd-skeleton-card')).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('.product-list__off-card')).toBeNull();
    });

    it('keeps the current results mounted when refreshing that search', async () => {
        const { fixture } = await setupComponentAsync({ products: [createOffProduct()] });
        const element = fixture.nativeElement as HTMLElement;
        const row = element.querySelector('.product-list__off-card');
        expect(row).toBeInstanceOf(HTMLButtonElement);
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        expect(element.querySelector('.product-list__off-card')).toBe(row);
        expect(element.querySelector('fd-skeleton-card')).toBeNull();
        expect(element.querySelectorAll('fd-ui-loader')).toHaveLength(1);
    });
});

type ProductListOffSectionSetupOptions = {
    isLoading?: boolean;
    products?: OpenFoodFactsProduct[];
};

async function setupComponentAsync(
    options: ProductListOffSectionSetupOptions = {},
): Promise<{ component: ProductListOffSectionComponent; fixture: ComponentFixture<ProductListOffSectionComponent> }> {
    await TestBed.configureTestingModule({
        imports: [ProductListOffSectionComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(ProductListOffSectionComponent);
    fixture.componentRef.setInput('products', options.products ?? []);
    fixture.componentRef.setInput('isLoading', options.isLoading ?? false);
    fixture.detectChanges();

    return {
        component: fixture.componentInstance,
        fixture,
    };
}

function createOffProduct(): OpenFoodFactsProduct {
    return {
        barcode: '123456789',
        name: 'Chocolate',
        brand: 'Sweet',
        imageUrl: 'https://example.test/chocolate.jpg',
        caloriesPer100G: 540,
    };
}
