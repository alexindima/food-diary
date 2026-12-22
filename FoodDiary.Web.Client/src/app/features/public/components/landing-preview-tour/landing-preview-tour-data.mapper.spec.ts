import { describe, expect, it } from 'vitest';

import { buildLandingPreviewContent } from './landing-preview-tour-data.mapper';

const NOW = new Date('2026-05-15T12:00:00Z');
const TOTAL_CALORIES = 1850;
const YOGURT_DRAFT_AMOUNT = 150;

describe('landing preview content', () => {
    it('should build localized preview products, recipes and meals', () => {
        const content = buildLandingPreviewContent(key => `t:${key}`, NOW);

        expect(content.heroSummaryCard.nutrientBars.map(bar => bar.id)).toEqual(['protein', 'carbs', 'fats', 'fiber']);
        expect(content.previewProducts.map(product => product.name)).toEqual([
            't:LANDING_PREVIEW_TOUR.PREVIEW_DATA.PRODUCTS.YOGURT.NAME',
            't:LANDING_PREVIEW_TOUR.PREVIEW_DATA.PRODUCTS.GRANOLA.NAME',
        ]);
        expect(content.previewProducts[0]?.createdAt).toBe(NOW);
        expect(content.previewRecipes.map(recipe => recipe.createdAt)).toEqual([NOW.toISOString(), NOW.toISOString()]);
        expect(content.guestMealEntries.flatMap(({ meal }) => meal?.totalCalories ?? [])).toEqual(
            content.heroSummaryCard.meals.map(meal => meal.calories),
        );
    });

    it('keeps the interactive demo in sync with all five meals, their products and the weekly chart', () => {
        const { heroSummaryCard: day, nutritionTrend } = buildLandingPreviewContent(key => `t:${key}`, NOW);
        expect(day.meals.map(meal => meal.time)).toEqual(['08:15', '10:30', '13:10', '16:30', '19:45']);
        expect(day.meals).toMatchObject([{ calories: 410 }, { calories: 180 }, { calories: 620 }, { calories: 150 }, { calories: 490 }]);
        expect(day.meals[0]).toMatchObject({ name: 't:MEAL_CARD.MEAL_TYPES.BREAKFAST', icon: 'sun' });
        expect(day.meals[0]?.products[0]?.name).toBe('t:LANDING_PREVIEW_TOUR.PREVIEW_DATA.DAY_FOODS.OATMEAL');
        expect(day.meals.at(-1)).toMatchObject({ name: 't:MEAL_CARD.MEAL_TYPES.DINNER', icon: 'moon' });
        expect(day.dailyConsumed).toBe(TOTAL_CALORIES);
        expect(day.nutrientBars.filter(bar => bar.current > bar.target).map(bar => bar.id)).toEqual(['fiber']);
        for (const metric of ['protein', 'carbs', 'fats', 'fiber'] as const) {
            const products = day.meals.flatMap(meal => meal.products);
            expect(day.nutrientBars.find(bar => bar.id === metric)?.current).toBe(
                products.reduce((sum, product) => sum + product[metric], 0),
            );
        }
        expect(nutritionTrend.points.at(-1)?.calories).toBe(TOTAL_CALORIES);
        expect(nutritionTrend.points.reduce((sum, point) => sum + point.calories, 0)).toBe(day.weeklyConsumed);
    });

    it('should build quick draft items from preview products and recipes', () => {
        const content = buildLandingPreviewContent(key => key, NOW);

        expect(content.previewQuickItems.map(item => item.key)).toEqual([
            'product-preview-yogurt',
            'product-preview-granola',
            'recipe-preview-bowl',
        ]);
        expect(content.previewQuickItems[0]?.amount).toBe(YOGURT_DRAFT_AMOUNT);
        expect(content.previewQuickItems[2]?.type).toBe('recipe');
    });
});
