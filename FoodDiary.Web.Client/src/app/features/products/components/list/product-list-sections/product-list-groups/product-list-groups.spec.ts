import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../../../shared/models/product.data';
import { entityId } from '../../../../../../shared/models/semantics/entity-id';
import { ProductListGroupsComponent } from './product-list-groups';

const previewCount = 4;
const historyCount = 5;
const caloriesPerBase = 160;
const lastPortionAmount = 75;

function createProduct(index: number): Product {
    return {
        id: entityId<'product'>(String(index)),
        name: `Avocado ${index}`,
        baseUnit: MeasurementUnit.G,
        baseAmount: 100,
        defaultPortionAmount: 150,
        lastPortionAmount,
        caloriesPerBase,
        proteinsPerBase: 1,
        fatsPerBase: 1,
        carbsPerBase: 1,
        fiberPerBase: 1,
        alcoholPerBase: 0,
        usageCount: 1,
        visibility: ProductVisibility.Private,
        createdAt: new Date('2026-01-01'),
        isOwnedByCurrentUser: true,
        qualityScore: 1,
        qualityGrade: 'green',
    };
}

it('retains a repeatable portion when its energy is unknown', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(ProductListGroupsComponent);
    fixture.componentRef.setInput('recentItems', [{ product: { ...createProduct(0), unknownNutrients: ['caloriesPerBase'] } }]);
    fixture.detectChanges();
    expect(fixture.componentInstance['portions']()).toMatchObject([{ amount: lastPortionAmount, calories: null }]);
});

describe('ProductListGroupsComponent', () => {
    it('previews four recent portions, opens the whole history and repeats the real amount', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
        const fixture = TestBed.createComponent(ProductListGroupsComponent);
        const items = Array.from({ length: historyCount }, (_, i) => ({ product: createProduct(i) }));
        fixture.componentRef.setInput('recentItems', [{ product: { ...createProduct(-1), lastPortionAmount: null } }, ...items]);
        const onRepeat = vi.fn();
        fixture.componentInstance.repeat.subscribe(onRepeat);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('button')).toHaveLength(previewCount);
        const first = host.querySelector('button');
        expect(first).toBeInstanceOf(HTMLButtonElement);
        expect(first?.textContent).toContain('120');
        first?.click();
        expect(onRepeat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Avocado 0', lastPortionAmount }));
        fixture.componentRef.setInput('history', true);
        fixture.detectChanges();
        expect(host.querySelectorAll('button')).toHaveLength(historyCount);
    });
});
