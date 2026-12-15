import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { requiredItem } from '../../../testing/required-item';
import type { FoodNutritionRequest, FoodTextRequest, FoodVisionRequest } from '../models/ai.data';
import { entityId } from '../models/semantics/entity-id';
import { AiFoodService } from './ai-food.service';
import { FoodRecognitionService } from './food-recognition.service';

const BASE_URL = environment.apiUrls.ai;
const VISION_ITEM_COUNT = 2;
const CHICKEN_AMOUNT_GRAMS = 200;
const CHICKEN_CALORIES = 330;
const CHICKEN_PROTEIN = 62;
const CHICKEN_FAT = 7.2;
const INPUT_LIMIT = 10000;
const OUTPUT_LIMIT = 5000;
const INPUT_USED = 2500;
const OUTPUT_USED = 1200;
const INPUT_RESERVED = 5;
const OUTPUT_RESERVED = 2;
const INPUT_ESTIMATED = 12;
const OUTPUT_ESTIMATED = 3;

let service: AiFoodService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [
            AiFoodService,
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: FoodRecognitionService, useValue: { start: vi.fn() } },
        ],
    });

    service = TestBed.inject(AiFoodService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('AiFoodService', () => {
    it('sends video as multipart without forcing a JSON content type', () => {
        const video = new File(['video'], 'recipe.mp4', { type: 'video/mp4' });
        service.importRecipeVideo({ sourceUrl: null, text: 'caption' }, video).subscribe();
        const request = httpMock.expectOne(`${BASE_URL}/food/recipe-import/video`);
        const body = request.request.body as FormData;
        expect(body.get('video')).toBe(video);
        expect(body.get('text')).toBe('caption');
        expect(body.has('sourceUrl')).toBe(false);
        expect(request.request.headers.has('Content-Type')).toBe(false);
        expect(request.request.headers.get('Idempotency-Key')).toBeTruthy();
        request.flush({ name: 'Salad', ingredients: [], steps: [] });
    });
    it('uses the recipe draft endpoint and an idempotency key', () => {
        const body = { sourceUrl: 'https://www.instagram.com/reel/example/', text: null };
        service.importRecipe(body).subscribe();
        const request = httpMock.expectOne(`${BASE_URL}/food/recipe-import`);
        expect(request.request.method).toBe('POST');
        expect(request.request.body).toEqual(body);
        expect(request.request.headers.get('Idempotency-Key')).toBeTruthy();
        request.flush({ name: 'Salad', ingredients: [], steps: [] });
    });

    it('decodes stated nutrition and step assignments through the generated import operation', () => {
        let response: unknown;
        service.importRecipe({ sourceUrl: 'https://example.org/recipe', text: null }).subscribe(value => {
            response = value;
        });
        const request = httpMock.expectOne(`${BASE_URL}/food/recipe-import`);
        request.flush({
            name: 'Chicken',
            ingredients: [{ name: 'Pepper', amount: '1/2 tsp', stepIndex: 1 }],
            steps: ['Preheat', 'Mix'],
            nutrition: { basis: 'serving', calories: 505, proteins: 36, fats: 37, carbs: 5, fiber: 1 },
        });
        expect(response).toMatchObject({
            ingredients: [{ name: 'Pepper', amount: '1/2 tsp', stepIndex: 1 }],
            nutrition: { basis: 'serving', calories: 505, proteins: 36, fats: 37, carbs: 5, fiber: 1, alcohol: null },
        });
    });
});

describe('AiFoodService analysis', () => {
    it('should delegate photo recognition to durable jobs', async () => {
        const request: FoodVisionRequest = {
            imageAssetId: entityId<'image-asset'>('asset-123'),
            description: 'A bowl of salad',
        };
        const response = {
            items: [
                { nameEn: 'Lettuce', amount: 100, unit: 'g', confidence: 0.95 },
                { nameEn: 'Tomato', amount: 50, unit: 'g', confidence: 0.9 },
            ],
            notes: `Detected ${VISION_ITEM_COUNT} items`,
        };

        const recognition = TestBed.inject(FoodRecognitionService);
        const recognitionStart = vi.spyOn(recognition, 'start').mockReturnValue(of(response));
        const result = await firstValueFrom(service.analyzeFoodImage(request));
        expect(result.items).toHaveLength(VISION_ITEM_COUNT);
        expect(requiredItem(result.items, 0).nameEn).toBe('Lettuce');
        expect(result.notes).toBe(`Detected ${VISION_ITEM_COUNT} items`);

        expect(recognitionStart).toHaveBeenCalledWith(request);
    });

    it('should calculate nutrition (POST /api/v1/ai/food/nutrition)', async () => {
        const request: FoodNutritionRequest = {
            items: [{ nameEn: 'Chicken breast', amount: CHICKEN_AMOUNT_GRAMS, unit: 'g', confidence: 0.95 }],
        };
        const response = createNutritionResponse();

        const pending = firstValueFrom(service.calculateNutrition(request));

        const req = httpMock.expectOne(`${BASE_URL}/food/nutrition`);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual(request);
        expect(req.request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/u);
        req.flush(response);
        const result = await pending;
        expect(result.calories).toBe(CHICKEN_CALORIES);
        expect(result.protein).toBe(CHICKEN_PROTEIN);
        expect(result.items).toHaveLength(1);
    });

    it('should parse food text with an idempotency key (POST /api/v1/ai/food/text)', async () => {
        const request: FoodTextRequest = { text: 'apple 100g' };
        const response = {
            items: [{ nameEn: 'Apple', amount: 100, unit: 'g', confidence: 0.95 }],
            notes: null,
        };

        const pending = firstValueFrom(service.parseFoodText(request));

        const req = httpMock.expectOne(`${BASE_URL}/food/text`);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual(request);
        expect(req.request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/u);
        req.flush(response);
        const result = await pending;
        expect(requiredItem(result.items, 0).nameEn).toBe('Apple');
    });
});

describe('AiFoodService usage', () => {
    it('should get usage summary (GET /api/v1/ai/usage/me)', async () => {
        const response = {
            inputLimit: INPUT_LIMIT,
            outputLimit: OUTPUT_LIMIT,
            inputUsed: INPUT_USED,
            outputUsed: OUTPUT_USED,
            inputReserved: INPUT_RESERVED,
            outputReserved: OUTPUT_RESERVED,
            inputEstimated: INPUT_ESTIMATED,
            outputEstimated: OUTPUT_ESTIMATED,
            inputRemaining: INPUT_LIMIT - INPUT_USED - INPUT_RESERVED - INPUT_ESTIMATED,
            outputRemaining: OUTPUT_LIMIT - OUTPUT_USED - OUTPUT_RESERVED - OUTPUT_ESTIMATED,
            resetAtUtc: '2026-04-01T00:00:00Z',
        };

        const pending = firstValueFrom(service.getUsageSummary());

        const req = httpMock.expectOne(`${BASE_URL}/usage/me`);
        expect(req.request.method).toBe('GET');
        req.flush(response);
        const result = await pending;
        expect(result).toEqual(response);
        expect(result?.inputUsed).toBe(INPUT_USED);
        expect(result?.resetAtUtc).toBe('2026-04-01T00:00:00Z');
    });

    it('should return null when getUsageSummary fails', async () => {
        const pending = firstValueFrom(service.getUsageSummary());

        const req = httpMock.expectOne(`${BASE_URL}/usage/me`);
        req.flush('Server error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).resolves.toBeNull();
    });
});

describe('AiFoodService optional video import fields', () => {
    it('sends a linked video as multipart with no file or caption field', async () => {
        const sourceUrl = 'https://www.youtube.com/shorts/abcdEFGhijk';
        const pending = firstValueFrom(service.importRecipeVideo({ sourceUrl, text: null }, null));
        const request = httpMock.expectOne({ method: 'POST', url: `${BASE_URL}/food/recipe-import/video` });
        const body = request.request.body as FormData;
        expect(body.get('sourceUrl')).toBe(sourceUrl);
        expect(body.has('video')).toBe(false);
        expect(body.has('text')).toBe(false);
        expect(request.request.headers.has('Content-Type')).toBe(false);
        const recipe = { name: 'Baked tomato', sourceUrl, ingredients: [{ name: 'Tomato' }], steps: ['Bake until tender'] };
        request.flush(recipe);

        await expect(pending).resolves.toMatchObject({
            ...recipe,
            ingredients: [{ name: 'Tomato', amount: null, stepIndex: null }],
        });
    });

    it('sends a local video without inventing a source URL or an empty caption', async () => {
        const video = new File(['video'], 'quiet-recipe.mp4', { type: 'video/mp4' });
        const pending = firstValueFrom(service.importRecipeVideo({ sourceUrl: null, text: null }, video));
        const request = httpMock.expectOne({ method: 'POST', url: `${BASE_URL}/food/recipe-import/video` });
        const body = request.request.body as FormData;
        expect(body.get('video')).toBe(video);
        expect(body.has('sourceUrl')).toBe(false);
        expect(body.has('text')).toBe(false);
        request.flush({ name: 'Baked tomato', ingredients: [], steps: [], sourceUrl: null });

        await expect(pending).resolves.toMatchObject({ name: 'Baked tomato', sourceUrl: null });
    });
});

describe('AiFoodService analysis errors', () => {
    it('preserves the server quota code for text analysis', async () => {
        const pending = firstValueFrom(service.parseFoodText({ text: 'tomato soup 200 g' }));
        const error = { code: 'Ai.QuotaExceeded' };
        httpMock.expectOne({ method: 'POST', url: `${BASE_URL}/food/text` }).flush(error, {
            status: HttpStatusCode.TooManyRequests,
            statusText: 'Too Many Requests',
        });

        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.TooManyRequests, error });
    });

    it('preserves a nutrition calculation failure so the caller can keep the existing recognition result', async () => {
        const servingGrams = 200;
        const pending = firstValueFrom(
            service.calculateNutrition({ items: [{ nameEn: 'Tomato soup', amount: servingGrams, unit: 'g', confidence: 1 }] }),
        );
        const error = { title: 'Nutrition calculation unavailable' };
        httpMock.expectOne({ method: 'POST', url: `${BASE_URL}/food/nutrition` }).flush(error, {
            status: HttpStatusCode.ServiceUnavailable,
            statusText: 'Service Unavailable',
        });

        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.ServiceUnavailable, error });
    });
});

function createNutritionResponse(): {
    alcohol: number;
    calories: number;
    carbs: number;
    fat: number;
    fiber: number;
    items: Array<{
        alcohol: number;
        amount: number;
        calories: number;
        carbs: number;
        fat: number;
        fiber: number;
        name: string;
        protein: number;
        unit: string;
    }>;
    notes: null;
    protein: number;
} {
    return {
        calories: CHICKEN_CALORIES,
        protein: CHICKEN_PROTEIN,
        fat: CHICKEN_FAT,
        carbs: 0,
        fiber: 0,
        alcohol: 0,
        items: [
            {
                name: 'Chicken breast',
                amount: CHICKEN_AMOUNT_GRAMS,
                unit: 'g',
                calories: CHICKEN_CALORIES,
                protein: CHICKEN_PROTEIN,
                fat: CHICKEN_FAT,
                carbs: 0,
                fiber: 0,
                alcohol: 0,
            },
        ],
        notes: null,
    };
}
