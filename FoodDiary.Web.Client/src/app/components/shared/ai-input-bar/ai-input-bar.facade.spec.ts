import { HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AiFoodFacade } from '../../../shared/lib/ai-food.facade';
import type { FoodNutritionResponse, FoodVisionItem, FoodVisionResponse } from '../../../shared/models/ai.data';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { AiInputBarFacade } from './ai-input-bar.facade';

const item: FoodVisionItem = { nameEn: 'Apple', amount: 100, unit: 'g', confidence: 1 };
const macros = {
    calories: 52,
    protein: 0.3,
    fat: 0.2,
    carbs: 14,
    fiber: 2.4,
    alcohol: 0,
};
const nutrition: FoodNutritionResponse = { ...macros, items: [{ name: item.nameEn, amount: item.amount, unit: item.unit, ...macros }] };
const corrected = { ...macros, items: [{ name: 'Granny Smith', amount: item.amount, unit: item.unit, ...macros }] };
const toast = vi.fn();
const aiFoodFacade = {
    parseFoodText: vi.fn(() => of({ items: [item] })),
    analyzeFoodImage: vi.fn(() => of({ items: [item] })),
    calculateNutrition: vi.fn(() => of(nutrition)),
    resumeRecognition: vi.fn((): Observable<FoodVisionResponse> =>
        of({ items: [item], recognition: { id: entityId<'food-recognition'>('job-1'), nutrition, errorCode: null } }),
    ),
};
let facade: AiInputBarFacade;

beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateService(),
            AiInputBarFacade,
            { provide: AiFoodFacade, useValue: aiFoodFacade },
            { provide: FdUiToastService, useValue: { open: toast } },
        ],
    });
    facade = TestBed.inject(AiInputBarFacade);
});

describe('AiInputBarFacade', () => {
    it('runs text recognition and nutrition as one state transition', () => {
        facade.analyzeText('apple');

        expect(aiFoodFacade.parseFoodText).toHaveBeenCalledWith({ text: 'apple' });
        expect(aiFoodFacade.calculateNutrition).toHaveBeenCalledWith({ items: [item] });
        expect(facade.text.results()).toEqual([item]);
        expect(facade.text.nutrition()).toEqual(nutrition);
        expect(facade.text.analyzing()).toBe(false);
        expect(facade.text.nutritionLoading()).toBe(false);
    });

    it('ignores a pending photo result after the user clears that channel', () => {
        const pending = new Subject<FoodVisionResponse>();
        aiFoodFacade.analyzeFoodImage.mockReturnValueOnce(pending);
        facade.analyzePhoto(entityId<'image-asset'>('asset-1'));
        facade.clear(facade.photo);
        pending.next({ items: [item] });
        expect(facade.photo.results()).toEqual([]);
        expect(aiFoodFacade.calculateNutrition).not.toHaveBeenCalled();
    });

    it('uses saved background nutrition without another calculation', () => {
        aiFoodFacade.analyzeFoodImage.mockReturnValueOnce(of({ items: [item], recognition: { id: 'job-1', nutrition, errorCode: null } }));
        facade.analyzePhoto(entityId<'image-asset'>('asset-1'));
        expect(facade.photo.nutrition()).toEqual(nutrition);
        expect(aiFoodFacade.calculateNutrition).not.toHaveBeenCalled();
    });

    it('maps authorization and quota failures to channel-specific errors', () => {
        aiFoodFacade.parseFoodText.mockReturnValueOnce(throwError(() => ({ status: HttpStatusCode.Forbidden })));
        aiFoodFacade.analyzeFoodImage.mockReturnValueOnce(throwError(() => ({ status: HttpStatusCode.TooManyRequests })));

        facade.analyzeText('apple');
        facade.analyzePhoto(entityId<'image-asset'>('asset-1'));

        expect(facade.text.errorKey()).toBe('AI_INPUT_BAR.TEXT_ERROR_PREMIUM');
        expect(facade.photo.errorKey()).toBe('MEAL_MANAGE.PHOTO_AI_DIALOG.ERROR_QUOTA');
    });

    it('handles empty edit results and can clear the complete channel state', () => {
        facade.setEditResult(facade.text, [], null);

        expect(facade.text.errorKey()).toBe('AI_INPUT_BAR.EMPTY_ITEMS_ERROR');

        facade.clear(facade.text);

        expect(facade.text.errorKey()).toBeNull();
        expect(facade.text.results()).toEqual([]);
        expect(facade.text.nutrition()).toBeNull();
    });
});

describe('AiInputBarFacade saved photo results', () => {
    it('explains trial quota exhaustion in both HTTP errors and saved recognition results', () => {
        aiFoodFacade.parseFoodText.mockReturnValueOnce(
            throwError(() => ({ status: HttpStatusCode.TooManyRequests, error: { error: 'Ai.TrialQuotaExceeded' } })),
        );
        const id = entityId<'food-recognition'>('trial-photo');
        aiFoodFacade.resumeRecognition.mockReturnValueOnce(
            of({ items: [item], recognition: { id, nutrition: null, errorCode: 'Ai.TrialQuotaExceeded' } }),
        );

        facade.analyzeText('apple');
        facade.resumePhoto(id);

        expect(facade.text.errorKey()).toBe('AI_RECOGNITION.ERROR_TRIAL_QUOTA');
        expect(facade.photo.nutritionErrorKey()).toBe('AI_RECOGNITION.ERROR_TRIAL_QUOTA');
        expect(facade.photo.results()).toEqual([item]);
    });

    it('explains missing consent when a saved terminal job returns403 instead of showing a paywall', () => {
        aiFoodFacade.resumeRecognition.mockReturnValueOnce(
            throwError(() => ({ status: HttpStatusCode.Forbidden, error: { code: 'Ai.ConsentRequired', terminal: true } })),
        );
        facade.resumePhoto(entityId<'food-recognition'>('job-with-revoked-consent'));
        expect(facade.photo.errorKey()).toBe('AI_RECOGNITION.ERROR_CONSENT');
        expect(facade.photo.analyzing()).toBe(false);
        expect(aiFoodFacade.calculateNutrition).not.toHaveBeenCalled();
    });

    it('explains an API consent failure using its public error field', () => {
        aiFoodFacade.parseFoodText.mockReturnValueOnce(
            throwError(() => ({ status: HttpStatusCode.Forbidden, error: { error: 'Ai.ConsentRequired' } })),
        );
        facade.analyzeText('apple');
        expect(facade.text.errorKey()).toBe('AI_RECOGNITION.ERROR_CONSENT');
        expect(aiFoodFacade.calculateNutrition).not.toHaveBeenCalled();
    });
    it('resumes a saved photo without starting another analysis or nutrition calculation', () => {
        facade.resumePhoto(entityId<'food-recognition'>('job-1'));

        expect(aiFoodFacade.resumeRecognition).toHaveBeenCalledWith('job-1');
        expect(aiFoodFacade.analyzeFoodImage).not.toHaveBeenCalled();
        expect(aiFoodFacade.calculateNutrition).not.toHaveBeenCalled();
        expect(facade.photo.nutrition()).toEqual(nutrition);
        expect(facade.photo.results()).toEqual([item]);
    });

    it('cancels polling a resumed photo when the result is dismissed', () => {
        const pending = new Subject<FoodVisionResponse>();
        aiFoodFacade.resumeRecognition.mockReturnValueOnce(pending);
        facade.resumePhoto(entityId<'food-recognition'>('job-1'));
        expect(facade.photo.analyzing()).toBe(true);

        facade.clear(facade.photo);
        pending.next({ items: [item] });

        expect(pending.observed).toBe(false);
        expect(facade.photo.results()).toEqual([]);
        expect(aiFoodFacade.calculateNutrition).not.toHaveBeenCalled();
    });
});

describe('AI recognition nutrition ownership', () => {
    it('keeps reviewed nutrition when an earlier calculation finishes after the edit', () => {
        const earlier = new Subject<FoodNutritionResponse>();
        aiFoodFacade.calculateNutrition.mockReturnValueOnce(earlier);
        facade.analyzeText('apple');
        expect(facade.text.nutritionLoading()).toBe(true);
        const reviewed = { ...item, nameEn: 'Granny Smith' };

        facade.setEditResult(facade.text, [reviewed], corrected);
        earlier.next({ ...nutrition, calories: 65 });

        expect(earlier.observed).toBe(false);
        expect(facade.text.results()).toEqual([reviewed]);
        expect(facade.text.nutrition()).toEqual(corrected);
        expect(facade.text.nutritionLoading()).toBe(false);
    });

    it('does not restore older nutrition after removing the last item from the result', () => {
        const earlier = new Subject<FoodNutritionResponse>();
        aiFoodFacade.calculateNutrition.mockReturnValueOnce(earlier);
        facade.analyzePhoto(entityId<'image-asset'>('reviewed-photo'));

        facade.setEditResult(facade.photo, [], null);
        earlier.next(nutrition);

        expect(earlier.observed).toBe(false);
        expect(facade.photo.errorKey()).toBe('AI_INPUT_BAR.EMPTY_ITEMS_ERROR');
        expect(facade.photo.results()).toEqual([]);
        expect(facade.photo.nutrition()).toBeNull();
    });

    it('recalculates the current photo after correcting a recognition item', () => {
        const request = new Subject<FoodNutritionResponse>();
        const edited = { ...item, nameEn: 'Granny Smith' };
        aiFoodFacade.calculateNutrition.mockReturnValueOnce(request);

        facade.setEditResult(facade.photo, [edited], null);

        expect(aiFoodFacade.calculateNutrition).toHaveBeenCalledExactlyOnceWith({ items: [edited] });
        expect(facade.photo.nutritionLoading()).toBe(true);

        request.next(corrected);

        expect(facade.photo.results()).toEqual([edited]);
        expect(facade.photo.nutrition()).toEqual(corrected);
        expect(facade.photo.nutritionLoading()).toBe(false);
    });

    it.each([
        { error: { status: HttpStatusCode.TooManyRequests }, key: 'MEAL_MANAGE.PHOTO_AI_DIALOG.ERROR_QUOTA' },
        { error: { status: HttpStatusCode.BadGateway }, key: 'MEAL_MANAGE.PHOTO_AI_DIALOG.NUTRITION_ERROR' },
    ])('retains photo items when nutrition fails with $key and recovers on retry', ({ error, key }) => {
        const asset = entityId<'image-asset'>('reviewed-photo');
        aiFoodFacade.calculateNutrition.mockReturnValueOnce(throwError(() => error));

        facade.analyzePhoto(asset);

        expect(facade.photo.nutritionErrorKey()).toBe(key);
        expect(facade.photo.nutrition()).toBeNull();
        expect(facade.photo.results()).toEqual([item]);
        expect(facade.photo.nutritionLoading()).toBe(false);

        facade.retryNutrition(facade.photo);

        expect(facade.photo.nutritionErrorKey()).toBeNull();
        expect(facade.photo.nutrition()).toEqual(nutrition);
        expect(aiFoodFacade.analyzeFoodImage).toHaveBeenCalledOnce();
    });
});

describe('reviewed recognition retries', () => {
    it.each([
        ['Ai.RecognitionQueueFull', 'AI_RECOGNITION.ERROR_QUEUE_FULL'],
        ['Ai.QuotaExceeded', 'MEAL_MANAGE.PHOTO_AI_DIALOG.ERROR_QUOTA'],
        ['Ai.TrialQuotaExceeded', 'AI_RECOGNITION.ERROR_TRIAL_QUOTA'],
    ])('shows a distinct warning for %s', (error, key) => {
        aiFoodFacade.analyzeFoodImage.mockReturnValueOnce(throwError(() => ({ status: HttpStatusCode.TooManyRequests, error: { error } })));
        facade.analyzePhoto(entityId<'image-asset'>('asset-1'));
        expect(facade.photo.errorKey()).toBe(key);
        expect(toast).toHaveBeenCalledExactlyOnceWith(key, expect.objectContaining({ appearance: 'warning' }));
    });

    it('retries only the saved items when the previous nutrition response does not match', () => {
        const id = entityId<'food-recognition'>('saved');
        const clarifications = [{ itemIndex: 0, question: 'Which apple?', options: [] }];
        aiFoodFacade.resumeRecognition.mockReturnValueOnce(
            of({ items: [item], clarifications, recognition: { id, nutrition: corrected, errorCode: null } }),
        );
        facade.resumePhoto(id);
        expect(facade.photo.nutrition()).toBeNull();
        expect(facade.photo.nutritionErrorKey()).toBe('MEAL_MANAGE.PHOTO_AI_DIALOG.NUTRITION_ERROR');
        const pending = new Subject<FoodNutritionResponse>();
        aiFoodFacade.calculateNutrition.mockReturnValueOnce(pending);
        facade.retryNutrition(facade.photo);
        facade.retryNutrition(facade.photo);
        expect(aiFoodFacade.analyzeFoodImage).not.toHaveBeenCalled();
        expect(aiFoodFacade.calculateNutrition).toHaveBeenCalledExactlyOnceWith({ items: [item] });
        pending.next(nutrition);
        expect(facade.photo.nutrition()).toEqual(nutrition);
        expect(facade.photo.operationId()).toBe(id);
        facade.setEditResult(facade.photo, [{ ...item, amount: 50 }], nutrition);
        expect(facade.photo.operationId()).toBe(id);
        expect(facade.photo.clarifications()).toEqual(clarifications);
        expect(facade.photo.nutrition()?.calories).toBe(nutrition.calories / 2);
    });

    it('keeps the reviewed text outcome and its identity through failed reanalysis and failed nutrition', () => {
        facade.analyzeText('an apple');
        const id = facade.text.operationId();
        const time = facade.text.recognizedAtUtc();
        const reviewed = { ...item, nameEn: 'Granny Smith' };
        facade.setEditResult(facade.text, [reviewed], corrected);
        aiFoodFacade.parseFoodText.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.analyzeText('an apple');
        expect(facade.text.errorKey()).toBe('AI_INPUT_BAR.TEXT_ERROR_GENERIC');
        expect(facade.text.results()).toEqual([reviewed]);
        const pending = new Subject<FoodNutritionResponse>();
        aiFoodFacade.calculateNutrition.mockReturnValueOnce(pending);
        facade.analyzeText('an apple');
        expect(facade.text.results()).toEqual([reviewed]);
        pending.error(new Error('offline'));
        expect(facade.text.errorKey()).toBe('AI_INPUT_BAR.TEXT_NUTRITION_ERROR');
        expect(facade.text.nutrition()).toEqual(corrected);
        expect(facade.text.operationId()).toBe(id);
        expect(facade.text.recognizedAtUtc()).toBe(time);
        facade.analyzeText('an apple');
        expect(facade.text.operationId()).not.toBe(id);
        expect(facade.text.nutrition()).toEqual(nutrition);
        expect(facade.text.errorKey()).toBeNull();
    });

    it('keeps the earlier photo when a later analysis contains no food or no valid nutrition', () => {
        const id = entityId<'food-recognition'>('job-1');
        facade.resumePhoto(id);
        const asset = entityId<'image-asset'>('asset');
        aiFoodFacade.analyzeFoodImage.mockReturnValueOnce(of({ items: [] }));
        facade.analyzePhoto(asset);
        expect(facade.photo.errorKey()).toBe('AI_RECOGNITION.NO_FOOD');
        aiFoodFacade.analyzeFoodImage.mockReturnValueOnce(
            of({ items: [item], recognition: { id: 'job-2', nutrition: null, errorCode: 'Ai.QuotaExceeded' } }),
        );
        facade.analyzePhoto(asset);
        expect(facade.photo.errorKey()).toBe('MEAL_MANAGE.PHOTO_AI_DIALOG.ERROR_QUOTA');
        expect(facade.photo.operationId()).toBe(id);
        expect(facade.photo.nutrition()).toEqual(nutrition);
    });
});
