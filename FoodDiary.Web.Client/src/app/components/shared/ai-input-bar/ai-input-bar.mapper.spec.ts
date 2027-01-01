import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import type { FoodNutritionResponse, FoodVisionItem } from '../../../shared/models/ai.data';
import { imageSelection } from '../../../shared/models/image-upload.data';
import { buildPhotoAiInputBarResult, buildTextAiInputBarResult, mapNutritionItemsToAiInputBarItems } from './ai-input-bar.mapper';
import type { AiInputBarMealDetails } from './ai-input-bar.types';

const RECOGNIZED_AT_UTC = '2026-05-16T22:00:00.000Z';
const CALORIES = 120;
const PROTEIN = 10;
const FAT = 4;
const CARBS = 12;
const FIBER = 3;
const ALCOHOL = 0;
const AMOUNT = 150;
const CONFIDENCE = 0.9;
const SATIETY_BEFORE = 3;
const SATIETY_AFTER = 7;

const DETAILS: AiInputBarMealDetails = {
    date: '2026-05-16',
    time: '12:30',
    comment: 'Lunch',
    preMealSatietyLevel: SATIETY_BEFORE,
    postMealSatietyLevel: SATIETY_AFTER,
};

describe('ai input bar mapper', () => {
    it('pairs repeated names with the correct amounts even when nutrition is in a different order', () => {
        const nutrition = createNutrition();
        const half = AMOUNT / 2;
        nutrition.items.unshift({ ...requiredItem(nutrition.items, 0), amount: half });
        const rows = mapNutritionItemsToAiInputBarItems(nutrition, [
            createVisionItem(),
            { ...createVisionItem(), amount: half, confidence: CONFIDENCE / 2 },
        ]);
        expect(rows).toMatchObject([
            { amount: half, confidence: CONFIDENCE / 2 },
            { amount: AMOUNT, confidence: CONFIDENCE },
        ]);
    });

    it('maps nutrition items to result items using local name match', () => {
        const [item] = mapNutritionItemsToAiInputBarItems(createNutrition({ itemName: 'яблоко' }), [createVisionItem()]);

        expect(item).toEqual({
            nameEn: 'Apple',
            nameLocal: 'яблоко',
            amount: AMOUNT,
            unit: 'g',
            calories: CALORIES,
            proteins: PROTEIN,
            fats: FAT,
            carbs: CARBS,
            fiber: FIBER,
            alcohol: ALCOHOL,
            confidence: CONFIDENCE,
            resolution: 'Accepted',
        });
    });

    it('builds text result with meal details and query notes', () => {
        const result = buildTextAiInputBarResult({
            source: 'Voice',
            mealType: 'Lunch',
            recognizedAtUtc: RECOGNIZED_AT_UTC,
            query: 'apple',
            details: DETAILS,
            nutrition: createNutrition(),
            results: [createVisionItem()],
        });

        expect(result.source).toBe('Voice');
        expect(result.notes).toBe('apple');
        expect(result.date).toBe(DETAILS.date);
        expect(result.preMealSatietyLevel).toBe(SATIETY_BEFORE);
        expect(result.items).toHaveLength(1);
    });

    it('builds photo result with selected image and nutrition notes', () => {
        const result = buildPhotoAiInputBarResult({
            mealType: 'Dinner',
            recognizedAtUtc: RECOGNIZED_AT_UTC,
            selection: imageSelection('https://example.test/image.jpg', 'asset-1'),
            details: DETAILS,
            nutrition: createNutrition({ notes: 'Looks like fruit' }),
            results: [createVisionItem()],
        });

        expect(result.source).toBe('Photo');
        expect(result.imageAssetId).toBe('asset-1');
        expect(result.imageUrl).toBe('https://example.test/image.jpg');
        expect(result.notes).toBe('Looks like fruit');
        expect(requiredItem(result.items, 0).nameEn).toBe('Apple');
    });
});

function createVisionItem(): FoodVisionItem {
    return {
        nameEn: 'Apple',
        nameLocal: 'яблоко',
        amount: AMOUNT,
        unit: 'g',
        confidence: CONFIDENCE,
    };
}

function createNutrition(overrides: { itemName?: string; notes?: string | null } = {}): FoodNutritionResponse {
    return {
        calories: CALORIES,
        protein: PROTEIN,
        fat: FAT,
        carbs: CARBS,
        fiber: FIBER,
        alcohol: ALCOHOL,
        notes: overrides.notes ?? null,
        items: [
            {
                name: overrides.itemName ?? 'Apple',
                amount: AMOUNT,
                unit: 'g',
                calories: CALORIES,
                protein: PROTEIN,
                fat: FAT,
                carbs: CARBS,
                fiber: FIBER,
                alcohol: ALCOHOL,
            },
        ],
    };
}

describe('incomplete recognition metadata', () => {
    it('uses the nutrition item name when the recognition has no match or local label', () => {
        const [mapped] = mapNutritionItemsToAiInputBarItems(createNutrition({ itemName: 'Pear' }), [
            { ...createVisionItem(), nameLocal: null },
        ]);

        expect(mapped).toMatchObject({ nameEn: 'Pear', nameLocal: null, calories: CALORIES, confidence: 1 });
    });

    it('retains a recognized text meal without a comment', () => {
        const result = buildTextAiInputBarResult({
            source: 'Text',
            mealType: null,
            recognizedAtUtc: RECOGNIZED_AT_UTC,
            query: 'apple',
            details: { date: DETAILS.date, time: DETAILS.time },
            nutrition: createNutrition(),
            results: [createVisionItem()],
        });

        expect(result).toMatchObject({ notes: 'apple', comment: null, preMealSatietyLevel: null, postMealSatietyLevel: null });
    });

    it('keeps a saved photo URL when no asset ID is available', () => {
        const profileClock = { zone: 'Europe/Moscow', original: new Date(RECOGNIZED_AT_UTC) };
        const imageUrl = 'https://example.test/saved-photo.jpg';
        const result = buildPhotoAiInputBarResult({
            mealType: null,
            recognizedAtUtc: RECOGNIZED_AT_UTC,
            selection: imageSelection(imageUrl, null),
            details: { date: DETAILS.date, time: DETAILS.time, profileClock },
            nutrition: createNutrition(),
            results: [createVisionItem()],
        });

        expect(result).toMatchObject({
            source: 'Photo',
            imageAssetId: null,
            profileClock,
            imageUrl,
            items: [expect.objectContaining({ nameEn: 'Apple', calories: CALORIES })],
        });
    });

    it('preserves the legacy asset ID when a saved photo has no URL', () => {
        const result = buildPhotoAiInputBarResult({
            mealType: null,
            recognizedAtUtc: RECOGNIZED_AT_UTC,
            selection: imageSelection(null, 'asset-1'),
            details: { date: DETAILS.date, time: DETAILS.time },
            nutrition: createNutrition(),
            results: [createVisionItem()],
        });

        expect(result).toMatchObject({
            imageAssetId: 'asset-1',
            imageUrl: null,
            notes: null,
            comment: null,
            items: [expect.objectContaining({ nameEn: 'Apple', calories: CALORIES })],
        });
    });
});
