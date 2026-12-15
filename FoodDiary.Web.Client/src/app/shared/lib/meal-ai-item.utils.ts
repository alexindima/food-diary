import type { MealAiItem } from '../models/meal.data';

// Old sessions can lack a resolution. Preserve those items and the original recognition history.
export function isIncludedMealAiItem(item: Pick<MealAiItem, 'resolution'>): boolean {
    return item.resolution !== 'Rejected';
}
