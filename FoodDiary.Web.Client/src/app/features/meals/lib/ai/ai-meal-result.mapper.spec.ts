import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { buildMealManageDtoFromAiResult } from './ai-meal-result.mapper';

describe('buildMealManageDtoFromAiResult', () => {
    it('refuses to move an AI meal silently through a skipped profile hour', () => {
        expect(() =>
            buildMealManageDtoFromAiResult({
                source: 'Text',
                recognizedAtUtc: '2026-03-08T06:00:00Z',
                items: [],
                profileClock: { zone: 'America/New_York', original: new Date('2026-03-08T06:00:00Z') },
                date: '2026-03-08',
                time: '02:30',
            }),
        ).toThrow('Invalid profile time');
    });
    it('stores an edited AI meal on the profile day and classifies it by the profile clock', () => {
        const dto = buildMealManageDtoFromAiResult({
            source: 'Photo',
            recognizedAtUtc: '2026-12-31T22:30:00Z',
            items: [],
            profileClock: { zone: 'Pacific/Kiritimati', original: new Date('2026-12-31T22:30:00Z') },
            date: '2027-01-01',
            time: '09:30',
        });
        expect(dto.date).toEqual(new Date('2026-12-31T19:30Z'));
        expect(dto.mealType).toBe('BREAKFAST');
    });
    it('maps photo asset to both meal image and AI session image', () => {
        const dto = buildMealManageDtoFromAiResult(
            {
                source: 'Photo',
                mealType: 'SNACK',
                imageAssetId: 'asset-1',
                imageUrl: 'https://example.com/photo.jpg',
                recognizedAtUtc: '2026-05-02T19:00:00.000Z',
                items: [
                    {
                        nameEn: 'Tea',
                        nameLocal: 'Tea local',
                        amount: 250,
                        unit: 'ml',
                        calories: 2,
                        proteins: 0,
                        fats: 0,
                        carbs: 0,
                        fiber: 0,
                        alcohol: 0,
                    },
                ],
            },
            new Date('2026-05-02T19:00:00.000Z'),
        );

        expect(dto.imageAssetId).toBe('asset-1');
        expect(dto.imageUrl).toBe('https://example.com/photo.jpg');
        expect(dto.isNutritionAutoCalculated).toBe(true);
        expect(dto.manualCalories).toBeUndefined();
        expect(dto.preMealSatietyLevel).toBeNull();
        expect(dto.postMealSatietyLevel).toBeNull();
        expect(requiredItem(dto.aiSessions, 0).imageAssetId).toBe('asset-1');
        expect(requiredItem(dto.aiSessions, 0).imageUrl).toBe('https://example.com/photo.jpg');
    });

    it('uses current meal date time to resolve meal type when AI bar has no preset type', () => {
        const dto = buildMealManageDtoFromAiResult(
            {
                source: 'Text',
                mealType: null,
                recognizedAtUtc: '2026-05-02T19:00:00.000Z',
                items: [],
            },
            new Date('2026-05-02T23:50:00'),
        );

        expect(dto.mealType).toBe('SNACK');
    });
});
