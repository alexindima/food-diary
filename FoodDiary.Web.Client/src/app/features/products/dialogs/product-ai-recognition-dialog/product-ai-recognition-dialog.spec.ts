import { HttpStatusCode } from '@angular/common/http';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FdUiButtonComponent, FdUiDialogService } from 'fd-ui-kit';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { FrontendLoggerService } from '../../../../services/frontend-logger.service';
import { AiFoodFacade } from '../../../../shared/lib/ai-food.facade';
import type { FoodNutritionResponse, FoodVisionItem } from '../../../../shared/models/ai.data';
import type { ImageSelection } from '../../../../shared/models/image-upload.data';
import { imageSelection } from '../../../../shared/models/image-upload.data';
import { MeasurementUnit } from '../../../../shared/models/product.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { publicImageUrl } from '../../../../shared/models/semantics/image-location';
import { ProductAiRecognitionFacade } from '../../lib/product-ai-recognition.facade';
import { ProductAiRecognitionDialogComponent } from './product-ai-recognition-dialog';
import { ProductRecognitionReviewComponent } from './product-recognition-review';

const PRODUCT_CALORIES = 150;
const PRODUCT_PROTEINS = 4;
const PRODUCT_FATS = 2;
const PRODUCT_CARBS = 25;
const PRODUCT_FIBER = 3;
const RECOGNIZED_AMOUNT = 120;
const CONFIDENCE = 0.95;

let fixture: ComponentFixture<ProductAiRecognitionDialogComponent>;
let component: ProductAiRecognitionDialogComponent;
let productAiRecognitionFacade: {
    recognitionCount: ReturnType<typeof vi.fn>;
    resumeRecognition: ReturnType<typeof vi.fn>;
    analyzeFoodImage: ReturnType<typeof vi.fn>;
    calculateNutrition: ReturnType<typeof vi.fn>;
};
let dialogRef: { close: ReturnType<typeof vi.fn> };
let logger: { warn: ReturnType<typeof vi.fn> };

beforeEach(() => {
    productAiRecognitionFacade = {
        recognitionCount: vi.fn().mockReturnValue(of(0)),
        resumeRecognition: vi.fn(),
        analyzeFoodImage: vi.fn(),
        calculateNutrition: vi.fn(),
    };
    dialogRef = {
        close: vi.fn(),
    };
    logger = {
        warn: vi.fn(),
    };
    productAiRecognitionFacade.analyzeFoodImage.mockReturnValue(of({ items: [createVisionItem()] }));
    productAiRecognitionFacade.calculateNutrition.mockReturnValue(of(createNutrition()));

    TestBed.configureTestingModule({
        imports: [ProductAiRecognitionDialogComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            {
                provide: AiFoodFacade,
                useValue: { listRecognitions: vi.fn().mockReturnValue(of({ data: [], totalItems: 0, totalPages: 0, page: 1, limit: 10 })) },
            },
            { provide: ProductAiRecognitionFacade, useValue: productAiRecognitionFacade },
            { provide: FrontendLoggerService, useValue: logger },
            { provide: FdUiDialogRef, useValue: dialogRef },
            { provide: FD_UI_DIALOG_DATA, useValue: { initialDescription: ' fresh apple ' } },
        ],
    });

    fixture = TestBed.createComponent(ProductAiRecognitionDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
});

describe('ProductAiRecognitionDialogComponent state', () => {
    it('initializes description and disables analysis until image is selected', () => {
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('textarea')?.value).toBe(' fresh apple ');
        const analyze = [...host.querySelectorAll('button')].find(button => button.textContent.includes('PRODUCT_AI_DIALOG.ANALYZE'));
        expect(analyze?.disabled).toBe(true);
        expect(component['statusKey']()).toBeNull();
        expect(component['canApply']()).toBe(false);
        expect(component['isAnalyzeDisabled']()).toBe(true);
    });

    it('resets previous analysis state when image changes', () => {
        component['results'].set([createVisionItem()]);
        component['nutrition'].set(createNutrition());
        component['errorKey'].set('ERROR');
        component['nutritionErrorKey'].set('NUTRITION_ERROR');
        component['hasAnalyzed'].set(true);

        component['onPhotosChanged']([createImageSelection()]);

        expect(component['photos']()[0]).toEqual(createImageSelection());
        expect(component['results']()).toEqual([]);
        expect(component['nutrition']()).toBeNull();
        expect(component['errorKey']()).toBeNull();
        expect(component['nutritionErrorKey']()).toBeNull();
        expect(component['hasAnalyzed']()).toBe(false);
        expect(component['isAnalyzeDisabled']()).toBe(false);
    });
});

describe('ProductAiRecognitionDialogComponent analysis', () => {
    it('runs image analysis, calculates nutrition, and applies dialog result', () => {
        component['onPhotosChanged']([createImageSelection()]);

        component['startAnalysis']();
        component['apply']();

        expect(productAiRecognitionFacade.analyzeFoodImage).toHaveBeenCalledWith({
            imageAssetId: 'asset-1',
            isProductLabel: true,
            additionalImageAssetIds: [],
            description: 'fresh apple',
        });
        expect(productAiRecognitionFacade.calculateNutrition).toHaveBeenCalledWith({
            items: [{ ...createVisionItem(), unit: 'g' }],
        });
        expect(component['statusKey']()).toBe('PRODUCT_AI_DIALOG.STATUS_DONE');
        expect(component['canApply']()).toBe(true);
        expect(component['resultFormModel']().name).toBe('Apple local');
        expect(dialogRef.close).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'Apple local',
                image: null,
                description: null,
                baseUnit: MeasurementUnit.G,
                caloriesPerBase: PRODUCT_CALORIES,
                proteinsPerBase: PRODUCT_PROTEINS,
                fatsPerBase: PRODUCT_FATS,
                carbsPerBase: PRODUCT_CARBS,
                fiberPerBase: PRODUCT_FIBER,
            }),
        );
    });

    it('maps recognition API errors and skips nutrition calculation', () => {
        productAiRecognitionFacade.analyzeFoodImage.mockReturnValueOnce(throwError(() => ({ status: HttpStatusCode.Forbidden })));
        component['onPhotosChanged']([createImageSelection()]);

        component['startAnalysis']();

        expect(component['errorKey']()).toBe('PRODUCT_AI_DIALOG.ERROR_PREMIUM');
        expect(component['hasAnalyzed']()).toBe(true);
        expect(productAiRecognitionFacade.calculateNutrition).not.toHaveBeenCalled();
    });

    it('maps nutrition API errors while keeping recognized items visible', () => {
        productAiRecognitionFacade.calculateNutrition.mockReturnValueOnce(
            throwError(() => ({ status: HttpStatusCode.InternalServerError })),
        );
        component['onPhotosChanged']([createImageSelection()]);

        component['startAnalysis']();

        expect(component['results']()).toEqual([createVisionItem()]);
        expect(component['nutrition']()).toBeNull();
        expect(component['nutritionErrorKey']()).toBe('PRODUCT_AI_DIALOG.NUTRITION_ERROR');
        expect(component['canApply']()).toBe(false);
    });
});

describe('ProductAiRecognitionDialogComponent close', () => {
    it('closes without applying the selected photo', () => {
        component['onPhotosChanged']([createImageSelection()]);

        component['close']();

        expect(dialogRef.close).toHaveBeenCalledWith(null);
    });

    it('recovers saved nutrition without repeating recognition or nutrition calls', () => {
        productAiRecognitionFacade.resumeRecognition.mockReturnValue(
            of({
                items: [createVisionItem()],
                recognition: { id: 'job-1', nutrition: createNutrition(), errorCode: null },
            }),
        );
        component['onResumeRecognition']({
            id: entityId<'food-recognition'>('job-1'),
            imageAssetId: entityId<'image-asset'>('asset-1'),
            imageUrl: publicImageUrl('https://example.test/image.jpg'),
            description: 'apple',
            status: 'Succeeded',
            createdOnUtc: utcInstant('2026-09-11T00:00:00Z'),
            updatedOnUtc: utcInstant('2026-09-11T00:00:00Z'),
            vision: null,
            nutrition: null,
            errorCode: null,
            nutritionErrorCode: null,
        });
        expect(productAiRecognitionFacade.resumeRecognition).toHaveBeenCalledWith('job-1');
        expect(productAiRecognitionFacade.analyzeFoodImage).not.toHaveBeenCalled();
        expect(productAiRecognitionFacade.calculateNutrition).not.toHaveBeenCalled();
        expect(component['nutrition']()).toEqual(createNutrition());
        expect(component['photos']()[0]?.assetId).toBe('asset-1');
    });
});

function createImageSelection(): ImageSelection {
    return imageSelection('https://example.test/image.jpg', 'asset-1');
}

function createVisionItem(): FoodVisionItem {
    return {
        nameEn: 'apple',
        nameLocal: 'apple local',
        amount: RECOGNIZED_AMOUNT,
        unit: 'grams',
        confidence: CONFIDENCE,
        centerX: 0.42,
        centerY: 0.58,
        locationConfidence: 0.88,
    };
}

function createNutrition(): FoodNutritionResponse {
    return {
        calories: PRODUCT_CALORIES,
        protein: PRODUCT_PROTEINS,
        fat: PRODUCT_FATS,
        carbs: PRODUCT_CARBS,
        fiber: PRODUCT_FIBER,
        alcohol: 0,
        items: [
            {
                name: 'Apple',
                amount: RECOGNIZED_AMOUNT,
                unit: 'g',
                calories: PRODUCT_CALORIES,
                protein: PRODUCT_PROTEINS,
                fat: PRODUCT_FATS,
                carbs: PRODUCT_CARBS,
                fiber: PRODUCT_FIBER,
                alcohol: 0,
            },
        ],
    };
}

it('keeps a URL-only cover across photo replacement and drops it when removed', () => {
    const photo = imageSelection('/existing.jpg', null);
    component['onPhotosChanged']([photo]);
    component['onCoverChanged'](photo);
    const refreshed = imageSelection('/existing.jpg', null);
    component['onPhotosChanged']([refreshed]);
    expect(component['cover']()).toBe(refreshed);
    component['onPhotosChanged']([createImageSelection()]);
    expect(component['cover']()).toBeNull();
    expect(component['useAsCover']()).toBe(false);
});

it('skips preview once the final photo has been removed', () => {
    const review = TestBed.createComponent(ProductRecognitionReviewComponent);
    review.componentRef.setInput('photos', []);
    const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
    expect(review.componentInstance['position']()).toEqual({ index: 0, total: 0 });
    review.componentInstance['preview'](TestBed.createComponent(FdUiButtonComponent).componentInstance);
    expect(open).not.toHaveBeenCalled();
});

describe('Product recognition review safeguards', () => {
    it('only applies the photo when explicitly selected as cover', () => {
        component['onPhotosChanged']([createImageSelection()]);
        component['startAnalysis']();
        component['useAsCover'].set(true);
        component['apply']();
        expect(dialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ image: createImageSelection(), description: null }));
    });

    it('does not call successful empty recognition done or allow applying it', () => {
        productAiRecognitionFacade.analyzeFoodImage.mockReturnValue(of({ items: [] }));
        component['onPhotosChanged']([createImageSelection()]);
        component['startAnalysis']();
        expect(component['isEmpty']()).toBe(true);
        expect(component['statusKey']()).toBeNull();
        component['apply']();
        expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it('preserves the photo and hint after failure and supports a retry', () => {
        productAiRecognitionFacade.analyzeFoodImage.mockReturnValueOnce(throwError(() => new Error('offline')));
        component['onPhotosChanged']([createImageSelection()]);
        component['startAnalysis']();
        expect(component['statusKey']()).toBeNull();
        expect(component['isEmpty']()).toBe(false);
        expect(component['photos']()[0]).toEqual(createImageSelection());
        expect(component['descriptionModel']().description).toBe(' fresh apple ');
        component['reanalyze']();
        expect(component['canApply']()).toBe(true);
        expect(component['errorKey']()).toBeNull();
    });

    it('prevents duplicate requests while recognition runs', () => {
        const pending = new Subject<{ items: FoodVisionItem[] }>();
        productAiRecognitionFacade.analyzeFoodImage.mockReturnValue(pending);
        component['onPhotosChanged']([createImageSelection()]);
        component['startAnalysis']();
        component['startAnalysis']();
        expect(productAiRecognitionFacade.analyzeFoodImage).toHaveBeenCalledTimes(1);
        expect(component['isBusy']()).toBe(true);
        expect(component['canApply']()).toBe(false);
        fixture.destroy();
        expect(pending.observed).toBe(false);
    });

    it.each([NaN, Infinity, -1])('does not apply an invalid nutrient: %s', value => {
        component['onPhotosChanged']([createImageSelection()]);
        component['startAnalysis']();
        component['resultFormModel'].update(model => ({ ...model, fiberPerBase: value }));
        component['apply']();
        expect(component['canApply']()).toBe(false);
        expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it('requires explicit acceptance before replacing existing product data', () => {
        fixture.destroy();
        const data = TestBed.inject(FD_UI_DIALOG_DATA) as { hasExistingData?: boolean };
        data.hasExistingData = true;
        fixture = TestBed.createComponent(ProductAiRecognitionDialogComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
        component['onPhotosChanged']([createImageSelection()]);
        component['startAnalysis']();
        component['apply']();
        expect(dialogRef.close).not.toHaveBeenCalled();
        component['replacementAccepted'].set(true);
        component['apply']();
        expect(dialogRef.close).toHaveBeenCalledTimes(1);
        component['reanalyze']();
        expect(component['replacementAccepted']()).toBe(false);
    });
});

describe('product label recognition', () => {
    it('uses all photos in one label request and never calculates nutrients from names', () => {
        const label = {
            name: 'Yogurt',
            brand: 'Dairy',
            baseAmount: 100,
            baseUnit: 'g',
            calories: 63.5,
            protein: 5,
            fat: 2,
            carbs: 6,
            fiber: null,
            alcohol: null,
            notes: 'Fiber not on label',
        };
        productAiRecognitionFacade.analyzeFoodImage.mockReturnValue(of({ items: [], productLabel: label }));
        const second = imageSelection('https://example.test/label.jpg', 'asset-2');
        component['onPhotosChanged']([createImageSelection(), second]);
        component['onCoverChanged'](second);
        component['startAnalysis']();
        expect(productAiRecognitionFacade.analyzeFoodImage).toHaveBeenCalledWith({
            imageAssetId: 'asset-1',
            additionalImageAssetIds: ['asset-2'],
            isProductLabel: true,
            description: 'fresh apple',
        });
        expect(productAiRecognitionFacade.calculateNutrition).not.toHaveBeenCalled();
        expect(component['hasResult']()).toBe(true);
        expect(component['isEmpty']()).toBe(false);
        component['apply']();
        expect(dialogRef.close).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'Yogurt',
                brand: 'Dairy',
                image: second,
                fiberPerBase: null,
                alcoholPerBase: null,
                caloriesPerBase: 63.5,
            }),
        );
    });
    it('does not invent an unknown label basis or allow applying it', () => {
        productAiRecognitionFacade.analyzeFoodImage.mockReturnValue(
            of({
                items: [],
                productLabel: {
                    name: 'Yogurt',
                    brand: null,
                    baseAmount: null,
                    baseUnit: null,
                    calories: 63,
                    protein: null,
                    fat: null,
                    carbs: null,
                    fiber: null,
                    alcohol: null,
                    notes: 'Unreadable label',
                },
            }),
        );
        component['onPhotosChanged']([createImageSelection()]);
        component['startAnalysis']();
        expect(component['resultFormModel']().portionAmount).toBeNull();
        expect(component['resultFormModel']().baseUnit).toBeNull();
        expect(component['canApply']()).toBe(false);
    });
    it('does not submit while an additional photo is uploading', () => {
        component['onPhotosChanged']([createImageSelection()]);
        component['photoUploading'].set(true);
        component['startAnalysis']();
        expect(productAiRecognitionFacade.analyzeFoodImage).not.toHaveBeenCalled();
    });
});

it('prefills existing photos without starting recognition or mutating the form photo array', () => {
    const photos = [createImageSelection(), imageSelection('/second.jpg', 'second')];
    Object.assign(TestBed.inject(FD_UI_DIALOG_DATA), { initialPhotos: photos });
    const prefilled = TestBed.createComponent(ProductAiRecognitionDialogComponent).componentInstance;
    expect(prefilled['photos']()).toEqual(photos);
    expect(prefilled['photos']()).not.toBe(photos);
    expect(prefilled['isAnalyzeDisabled']()).toBe(false);
    expect(productAiRecognitionFacade.analyzeFoodImage).not.toHaveBeenCalled();
});

it('returns to editable inputs without requesting recognition and keeps photos, cover and hint', () => {
    const photo = createImageSelection();
    component['onPhotosChanged']([photo]);
    component['onCoverChanged'](photo);
    component['nutrition'].set(createNutrition());
    component['hasAnalyzed'].set(true);
    component['replacementAccepted'].set(true);
    component['refineRecognition']();
    expect(component['hasResult']()).toBe(false);
    expect(component['photos']()).toEqual([photo]);
    expect(component['cover']()).toEqual(photo);
    expect(component['descriptionModel']().description).toBe(' fresh apple ');
    expect(component['replacementAccepted']()).toBe(false);
    expect(productAiRecognitionFacade.analyzeFoodImage).not.toHaveBeenCalled();
    component['startAnalysis']();
    expect(productAiRecognitionFacade.analyzeFoodImage).toHaveBeenCalledOnce();
});

it('loads the recent product recognition total and refreshes after returning from history', () => {
    const total = 25;
    component['historyOpen'].set(true);
    fixture.detectChanges();
    component['historyOpen'].set(false);
    productAiRecognitionFacade.recognitionCount.mockReturnValue(of(total));
    fixture.detectChanges();
    expect(component['recognitionCount']()).toBe(total);
    component['historyOpen'].set(true);
    fixture.detectChanges();
    productAiRecognitionFacade.recognitionCount.mockReturnValue(of(total - 1));
    component['historyOpen'].set(false);
    fixture.detectChanges();
    expect(component['recognitionCount']()).toBe(total - 1);
});

const STALE_COUNT = 9;
const RECOVERED_COUNT = 3;
const COMPLETED_COUNT = 4;
describe('recognition count lifecycle', () => {
    it('clears a stale count after an error and recovers on the next visit', () => {
        component['historyOpen'].set(true);
        fixture.detectChanges();
        productAiRecognitionFacade.recognitionCount.mockReturnValue(throwError(() => new Error('offline')));
        component['recognitionCount'].set(STALE_COUNT);
        component['historyOpen'].set(false);
        fixture.detectChanges();
        expect(component['recognitionCount']()).toBe(0);
        component['historyOpen'].set(true);
        fixture.detectChanges();
        productAiRecognitionFacade.recognitionCount.mockReturnValue(of(RECOVERED_COUNT));
        component['historyOpen'].set(false);
        fixture.detectChanges();
        expect(component['recognitionCount']()).toBe(RECOVERED_COUNT);
    });
    it('cancels pending counts while busy and refreshes after recognition finishes', () => {
        const pending = new Subject<number>();
        component['historyOpen'].set(true);
        fixture.detectChanges();
        productAiRecognitionFacade.recognitionCount.mockReturnValue(pending);
        component['historyOpen'].set(false);
        fixture.detectChanges();
        expect(pending.observed).toBe(true);
        component['isLoading'].set(true);
        pending.next(STALE_COUNT);
        expect(component['recognitionCount']()).not.toBe(STALE_COUNT);
        fixture.detectChanges();
        expect(pending.observed).toBe(false);
        productAiRecognitionFacade.recognitionCount.mockReturnValue(of(COMPLETED_COUNT));
        component['isLoading'].set(false);
        fixture.detectChanges();
        expect(component['recognitionCount']()).toBe(COMPLETED_COUNT);
    });
});

it('ignores an empty legacy cover when opening recognition for a product without photos', () => {
    Object.assign(TestBed.inject(FD_UI_DIALOG_DATA), { initialPhotos: [imageSelection(null, null)] });
    const empty = TestBed.createComponent(ProductAiRecognitionDialogComponent).componentInstance;
    expect(empty['photos']()).toEqual([]);
    expect(empty['cover']()).toBeNull();
    expect(empty['isAnalyzeDisabled']()).toBe(true);
});
