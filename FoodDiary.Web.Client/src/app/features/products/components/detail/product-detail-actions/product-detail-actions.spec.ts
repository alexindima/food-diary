import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { ProductDetailFacade } from '../../../lib/detail/product-detail.facade';
import { ProductDetailActionsComponent } from './product-detail-actions';

const serving = 100;
function setup(
    owned: boolean,
    usageCount: number,
): {
    fixture: ComponentFixture<ProductDetailActionsComponent>;
    actions: ProductDetailActionsComponent;
    detail: { rememberPortion: ReturnType<typeof vi.fn> };
} {
    const product = signal({ isOwnedByCurrentUser: owned, usageCount, preferredPortionAmount: null, baseUnit: 'G' });
    const detail = { product, isFavorite: signal(false), failed: signal(false), rememberPortion: vi.fn(), toggleFavorite: vi.fn() };
    TestBed.configureTestingModule({
        imports: [ProductDetailActionsComponent],
        providers: [provideRouter([]), provideTranslateTesting(), { provide: ProductDetailFacade, useValue: detail }],
    });
    const fixture = TestBed.createComponent(ProductDetailActionsComponent);
    fixture.componentRef.setInput('catalog', true);
    fixture.componentRef.setInput('inDraft', true);
    fixture.componentRef.setInput('amount', serving);
    fixture.componentRef.setInput('busy', false);
    fixture.detectChanges();
    return { fixture, detail, actions: fixture.componentInstance };
}

describe('Product detail menu', () => {
    it('keeps the portion menu available outside the catalog only for eligible actions', () => {
        const { fixture, actions } = setup(false, 0);
        fixture.componentRef.setInput('catalog', false);
        fixture.componentRef.setInput('inDraft', false);
        expect(actions['hasMenu']()).toBe(true);
        fixture.componentRef.setInput('amount', null);
        expect(actions['hasMenu']()).toBe(false);
        fixture.componentRef.setInput('inDraft', true);
        expect(actions['hasMenu']()).toBe(true);
    });
    it.each([
        [true, 0, true],
        [false, 0, false],
        [true, 1, false],
    ])('checks owner and usage for %s, %i', (owned, usageCount, canDelete) => {
        const { actions } = setup(owned, usageCount);
        expect(actions['canDelete']()).toBe(canDelete);
        expect(actions['editLabel']()).toBe(canDelete ? 'PRODUCT_DETAIL.EDIT_BUTTON' : 'PRODUCT_MANAGE.VISIBILITY');
    });
    it('can remember a valid amount only while ready', () => {
        const { fixture, detail, actions } = setup(true, 0);
        actions['remember']();
        fixture.componentRef.setInput('busy', true);
        actions['remember']();
        fixture.componentRef.setInput('busy', false);
        fixture.componentRef.setInput('amount', null);
        actions['remember']();
        expect(detail.rememberPortion).toHaveBeenCalledExactlyOnceWith(serving);
    });
});
