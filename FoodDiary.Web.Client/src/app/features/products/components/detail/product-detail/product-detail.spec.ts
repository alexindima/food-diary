import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../../shared/models/product.data';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { QuickMealService } from '../../../../meals/contracts/quick-meal';
import { FavoriteProductService } from '../../../api/favorite-product.service';
import { ProductService } from '../../../api/product.service';
import { ProductDetailComponent } from './product-detail';

const PRODUCT_CALORIES = 165;
const PRODUCT_PROTEINS = 31;
const PRODUCT_FATS = 3.6;
const USED_PRODUCT_USAGE_COUNT = 5;
const MACRO_SUMMARY_BLOCK_COUNT = 3;
const FAVORITE_ID = 'favorite-1';

const mockProduct: Product = {
    id: entityId<'product'>('1'),
    name: 'Test Product',
    isOwnedByCurrentUser: true,
    baseUnit: MeasurementUnit.G,
    baseAmount: 100,
    defaultPortionAmount: 100,
    caloriesPerBase: PRODUCT_CALORIES,
    proteinsPerBase: PRODUCT_PROTEINS,
    fatsPerBase: PRODUCT_FATS,
    carbsPerBase: 0,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    visibility: ProductVisibility.Private,
    usageCount: 0,
    createdAt: new Date('2024-01-01'),
    qualityScore: 80,
    qualityGrade: 'green',
};

const mockFavoriteProduct = {
    id: FAVORITE_ID,
    productId: mockProduct.id,
    createdAtUtc: '2024-01-01T00:00:00Z',
    productName: mockProduct.name,
    brand: null,
    barcode: null,
    comment: null,
    imageUrl: null,
    caloriesPerBase: PRODUCT_CALORIES,
    proteinsPerBase: PRODUCT_PROTEINS,
    fatsPerBase: PRODUCT_FATS,
    carbsPerBase: 0,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    qualityScore: mockProduct.qualityScore,
    qualityGrade: mockProduct.qualityGrade,
    isOwnedByCurrentUser: true,
    baseUnit: MeasurementUnit.G,
    preferredPortionAmount: 100,
    defaultPortionAmount: 100,
};

let component: ProductDetailComponent;
let fixture: ComponentFixture<ProductDetailComponent>;

const mockDialogRef = {
    close: vi.fn(),
};

const mockConfirmDialogRef = {
    afterClosed: vi.fn().mockReturnValue(of(true)),
};

const mockFdDialogService = {
    open: vi.fn().mockReturnValue(mockConfirmDialogRef),
};

const mockProductService = {
    getById: vi.fn().mockReturnValue(of({ ...mockProduct, id: entityId<'product'>('2'), name: 'Test Product (Copy)' })),
};

const mockFavoriteProductService = {
    isFavorite: vi.fn().mockReturnValue(of(false)),
    add: vi.fn().mockReturnValue(of(mockFavoriteProduct)),
    remove: vi.fn().mockReturnValue(of(void 0)),
    getLookupPage: vi.fn().mockReturnValue(of([mockFavoriteProduct])),
};

async function createComponentAsync(product: Product = mockProduct): Promise<ProductDetailComponent> {
    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [ProductDetailComponent],
            providers: [
                provideTranslateTesting(),
                { provide: QuickMealService, useValue: { addProduct: vi.fn().mockReturnValue(true) } },
                { provide: FD_UI_DIALOG_DATA, useValue: product },
                { provide: FdUiDialogRef, useValue: mockDialogRef },
                { provide: FdUiDialogService, useValue: mockFdDialogService },
                { provide: ProductService, useValue: mockProductService },
                { provide: FavoriteProductService, useValue: mockFavoriteProductService },
            ],
        })
        .compileComponents();

    fixture = TestBed.createComponent(ProductDetailComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    return component;
}

beforeEach(async () => {
    vi.clearAllMocks();
    mockConfirmDialogRef.afterClosed.mockReturnValue(of(true));
    mockProductService.getById.mockReturnValue(of({ ...mockProduct, id: entityId<'product'>('2'), name: 'Test Product (Copy)' }));
    mockFavoriteProductService.isFavorite.mockReturnValue(of(false));
    mockFavoriteProductService.add.mockReturnValue(of(mockFavoriteProduct));
    mockFavoriteProductService.remove.mockReturnValue(of(void 0));
    mockFavoriteProductService.getLookupPage.mockReturnValue(of([mockFavoriteProduct]));
    await createComponentAsync();
});

describe('ProductDetailComponent summary state', () => {
    it('should display product nutrition', () => {
        expect(component['calories']).toBe(PRODUCT_CALORIES);
        expect(component['nutritionForm'].proteins().value()).toBe(PRODUCT_PROTEINS);
        expect(component['nutritionForm'].fats().value()).toBe(PRODUCT_FATS);
        expect(component['nutritionForm'].carbs().value()).toBe(0);
    });

    it('should build macro blocks and macro bar state with positive segments only', () => {
        expect(component['macroBlocks']).toHaveLength(USED_PRODUCT_USAGE_COUNT);
        expect(component['macroSummaryBlocks']).toHaveLength(MACRO_SUMMARY_BLOCK_COUNT);
        expect(requiredItem(component['macroBlocks'], 0).value).toBe(PRODUCT_PROTEINS);
        expect(requiredItem(component['macroBlocks'], 1).value).toBe(PRODUCT_FATS);
        expect(requiredItem(component['macroBlocks'], 2).value).toBe(0);
        expect(component['macroBarState'].isEmpty).toBe(false);
        expect(component['macroBarState'].segments.map(segment => segment.key)).toEqual(['proteins', 'fats']);
    });

    it('shows all nutrients without duplicate tabs and adds the product to the diary', () => {
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-ui-tabs')).toBeNull();
        expect((fixture.nativeElement as HTMLElement).querySelectorAll('.product-detail__macro-summary dd')).toHaveLength(
            USED_PRODUCT_USAGE_COUNT,
        );
        const add = vi.spyOn(TestBed.inject(QuickMealService), 'addProduct');
        component['addToMeal']();
        expect(add).toHaveBeenCalledWith(mockProduct);
        expect(mockDialogRef.close).toHaveBeenCalled();
    });
});

describe('Product detail dialog layout', () => {
    it('shows the cover once before other non-empty images', async () => {
        const cover = '/cdn/cover.webp';
        const photo = '/cdn/second.webp';
        await createComponentAsync({
            ...mockProduct,
            imageUrl: cover,
            images: [cover, ' ', photo].map(imageUrl => ({ imageAssetId: null, imageUrl })),
        });
        const root = fixture.nativeElement as HTMLElement;
        const images = root.querySelectorAll('fd-public-product-gallery .thumbnails img');
        expect(Array.from(images, image => image.getAttribute('src'))).toEqual([cover, photo]);
    });

    it('moves actions between slots as the dialog resizes and stops observing on close', async () => {
        type Notify = (entries: Array<{ contentRect: DOMRect }>) => void;
        const observers = new Map<Element, Notify>();
        class DialogObserver {
            public constructor(private readonly notify: Notify) {}
            public observe(element: Element): void {
                observers.set(element, this.notify);
            }
            public disconnect(): void {
                for (const [element, notify] of observers) {
                    if (notify === this.notify) {
                        observers.delete(element);
                    }
                }
            }
        }
        vi.stubGlobal('ResizeObserver', DialogObserver);
        try {
            await createComponentAsync();
            const root = fixture.nativeElement as HTMLElement;
            const dialog = requiredItem(Array.from(root.querySelectorAll('.product-detail')), 0);
            const notify = observers.get(dialog);
            if (notify === undefined) {
                throw new Error('The product layout is not observed');
            }
            const footerActions = '.product-detail__footer fd-product-detail-actions';
            const splitWidth = 608;
            notify([{ contentRect: new DOMRect(0, 0, splitWidth) }]);
            fixture.detectChanges();
            expect(root.querySelector(footerActions)).toBeInstanceOf(HTMLElement);
            notify([]);
            fixture.detectChanges();
            expect(root.querySelector(footerActions)).toBeInstanceOf(HTMLElement);
            notify([{ contentRect: new DOMRect(0, 0, splitWidth - 1) }]);
            fixture.detectChanges();
            expect(root.querySelector(footerActions)).toBeNull();
            expect(root.querySelectorAll('fd-product-detail-actions')).toHaveLength(1);
            fixture.destroy();
            expect(observers.has(dialog)).toBe(false);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('retains a usable footer without ResizeObserver', async () => {
        vi.stubGlobal('ResizeObserver', undefined);
        try {
            await createComponentAsync();
            const root = fixture.nativeElement as HTMLElement;
            expect(root.querySelector('.product-detail__footer fd-product-detail-actions')).toBeInstanceOf(HTMLElement);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('ProductDetailComponent actions', () => {
    it.each([true, false])('renders one working add button in the pinned footer when compact is %s', compact => {
        component['compact'].set(compact);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const add = vi.spyOn(TestBed.inject(QuickMealService), 'addProduct');
        const footer = requiredItem(Array.from(root.querySelectorAll('.fd-ui-dialog__footer')), 0);
        expect(root.querySelectorAll('fd-product-detail-actions')).toHaveLength(1);
        expect(footer.querySelectorAll('fd-product-detail-actions')).toHaveLength(compact ? 0 : 1);
        const buttons = Array.from(root.querySelectorAll('button')).filter(button =>
            button.textContent.includes('PRODUCT_CARD.ADD_TO_MEAL'),
        );
        expect(buttons).toHaveLength(1);
        const button = requiredItem(buttons, 0);
        expect(footer.contains(button)).toBe(true);
        button.click();
        expect(add).toHaveBeenCalledExactlyOnceWith(mockProduct);
    });

    it('keeps the product open if its amount cannot be added to the draft', () => {
        const add = vi.spyOn(TestBed.inject(QuickMealService), 'addProduct').mockReturnValue(false);
        component['addToMeal']();
        expect(add).toHaveBeenCalledExactlyOnceWith(mockProduct);
        expect(mockDialogRef.close).not.toHaveBeenCalled();
    });

    it('should emit edit action', () => {
        component['onEdit']();

        expect(mockDialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ id: '1', action: 'Edit' }));
    });

    it('should emit delete action after confirmation', () => {
        component['onDelete']();

        expect(mockFdDialogService.open).toHaveBeenCalled();
        expect(mockDialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ id: '1', action: 'Delete' }));
    });

    it('should not emit delete action when confirmation is cancelled', () => {
        mockConfirmDialogRef.afterClosed.mockReturnValueOnce(of(false));

        component['onDelete']();

        expect(mockFdDialogService.open).toHaveBeenCalled();
        expect(mockDialogRef.close).not.toHaveBeenCalled();
    });

    it('should detect if user can modify (owned, no usage)', () => {
        expect(component['canModify']).toBe(true);
    });
});

describe('ProductDetailComponent disabled states', () => {
    it('should disable edit and delete when not owned by current user', async () => {
        const notOwnedProduct: Product = { ...mockProduct, isOwnedByCurrentUser: false };

        const notOwnedComponent = await createComponentAsync(notOwnedProduct);

        expect(notOwnedComponent['canModify']).toBe(false);
        notOwnedComponent['onEdit']();
        notOwnedComponent['onDelete']();
        expect(mockDialogRef.close).not.toHaveBeenCalled();
        expect(mockFdDialogService.open).not.toHaveBeenCalled();
    });

    it('should disable edit and delete when product has usage', async () => {
        const usedProduct: Product = { ...mockProduct, usageCount: USED_PRODUCT_USAGE_COUNT };

        const usedComponent = await createComponentAsync(usedProduct);

        expect(usedComponent['canModify']).toBe(false);
        expect(usedComponent['warningMessage']).toBe('PRODUCT_DETAIL.WARNING_MESSAGE');
    });

    it('allows the owner of a used product to edit visibility', async () => {
        const usedProduct: Product = { ...mockProduct, usageCount: USED_PRODUCT_USAGE_COUNT };

        vi.clearAllMocks();
        const usedComponent = await createComponentAsync(usedProduct);

        usedComponent['onEdit']();
        expect(mockDialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ action: 'Edit' }));
    });

    it('should not emit delete when delete is disabled', async () => {
        const usedProduct: Product = { ...mockProduct, usageCount: USED_PRODUCT_USAGE_COUNT };

        vi.clearAllMocks();
        const usedComponent = await createComponentAsync(usedProduct);

        usedComponent['onDelete']();
        expect(mockFdDialogService.open).not.toHaveBeenCalled();
    });
});

describe('ProductDetailComponent duplicate flow', () => {
    it('should handle duplicate', () => {
        component['onDuplicate']();

        expect(mockProductService.getById).toHaveBeenCalledWith('1');
        expect(mockDialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ id: '2', action: 'Duplicate' }));
    });

    it('should ignore duplicate while request is in progress', () => {
        mockProductService.getById.mockReturnValueOnce(throwError(() => new Error('duplicate failed')));

        component['onDuplicate']();
        expect(component['isDuplicateInProgress']()).toBe(false);

        component['isDuplicateInProgress'].set(true);
        component['onDuplicate']();

        expect(mockProductService.getById).toHaveBeenCalledTimes(1);
    });
});

describe('ProductDetailComponent favorite flow', () => {
    it('should add product to favorites', () => {
        component['toggleFavorite']();

        expect(mockFavoriteProductService.add).toHaveBeenCalledWith(mockProduct.id, undefined, mockProduct.defaultPortionAmount);
        expect(component['isFavorite']()).toBe(true);
        expect(component['isFavoriteLoading']()).toBe(false);
    });

    it('should remove product from favorites by known favorite id', async () => {
        mockFavoriteProductService.isFavorite.mockReturnValue(of(true));
        const favoriteProduct: Product = { ...mockProduct, isFavorite: true, favoriteProductId: entityId<'favorite-product'>(FAVORITE_ID) };
        const favoriteComponent = await createComponentAsync(favoriteProduct);

        favoriteComponent['toggleFavorite']();

        expect(mockFavoriteProductService.remove).toHaveBeenCalledWith(FAVORITE_ID);
        expect(favoriteComponent['isFavorite']()).toBe(false);
        expect(favoriteComponent['isFavoriteLoading']()).toBe(false);
    });

    it('should remove product from favorites through fallback lookup when favorite id is missing', async () => {
        mockFavoriteProductService.isFavorite.mockReturnValue(of(true));
        const favoriteProduct: Product = { ...mockProduct, isFavorite: true, favoriteProductId: null };
        const favoriteComponent = await createComponentAsync(favoriteProduct);

        favoriteComponent['toggleFavorite']();

        expect(mockFavoriteProductService.getLookupPage).toHaveBeenCalled();
        expect(mockFavoriteProductService.remove).toHaveBeenCalledWith(FAVORITE_ID);
        expect(favoriteComponent['isFavorite']()).toBe(false);
    });

    it('should reset favorite loading after add error', () => {
        mockFavoriteProductService.add.mockReturnValueOnce(throwError(() => new Error('favorite failed')));

        component['toggleFavorite']();

        expect(component['isFavorite']()).toBe(false);
        expect(component['isFavoriteLoading']()).toBe(false);
    });

    it('should close with favorite changed result', () => {
        component['toggleFavorite']();
        vi.clearAllMocks();

        component['close']();

        expect(mockDialogRef.close).toHaveBeenCalledWith(
            expect.objectContaining({ id: mockProduct.id, action: 'FavoriteChanged', favoriteChanged: true }),
        );
    });
});

describe('ProductDetailComponent metadata', () => {
    it('should show warning message when product is not owned', async () => {
        const notOwnedProduct: Product = { ...mockProduct, isOwnedByCurrentUser: false };

        const notOwnedComponent = await createComponentAsync(notOwnedProduct);

        expect(notOwnedComponent['warningMessage']).toBe('PRODUCT_DETAIL.WARNING_NOT_OWNER');
    });

    it('should have no warning message when product can be modified', () => {
        expect(component['warningMessage']).toBeNull();
    });
});
