import { resolveAiPhotoUnitKey } from '../../../shared/lib/ai-photo-edit.utils';
import { isIncludedMealAiItem } from '../../../shared/lib/meal-ai-item.utils';
import type { Meal, MealAiItem } from '../../../shared/models/meal.data';
import { savedMealItemCalories } from './nutrition-details.mapper';

export type MealTimelineItem = {
    name: string;
    amount: number;
    unitKey: string | null;
    unitText: string | null;
    calories: number | null;
};

export function buildMealTimelineItems(meal: Meal, language: string): MealTimelineItem[] {
    const locale = language.toLowerCase().startsWith('ru') ? 'ru' : 'en';
    const calories = savedMealItemCalories(meal, locale);
    const items = meal.items.map<MealTimelineItem>(({ product, recipe, amount }, index) => {
        let unitKey = null;
        if (product !== null) {
            unitKey = `GENERAL.UNITS.${product.baseUnit}`;
        } else if (recipe !== null) {
            const category = new Intl.PluralRules(locale).select(amount);
            unitKey = `MEAL_DETAIL.SERVINGS_${category.toUpperCase()}`;
        }
        return {
            name: (product?.name ?? recipe?.name ?? '').trim(),
            amount,
            unitKey,
            unitText: null,
            calories: calories?.[index] ?? null,
        };
    });

    for (const session of meal.aiSessions ?? []) {
        for (const item of session.items) {
            if (isIncludedMealAiItem(item)) {
                items.push(buildAiItem(item, locale, calories?.[items.length] ?? null));
            }
        }
    }
    return items;
}

function buildAiItem(item: MealAiItem, locale: string, calories: number | null): MealTimelineItem {
    const unitKey = resolveAiPhotoUnitKey(item.unit);
    const localName = item.nameLocal?.trim() ?? '';
    return {
        name: locale === 'ru' && localName.length > 0 ? localName : item.nameEn.trim(),
        amount: item.amount,
        unitKey,
        unitText: unitKey === null ? item.unit.trim() : null,
        calories,
    };
}
