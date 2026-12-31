import type { DietologistDashboardSnapshot } from '../../../lib/dietologist-dashboard.data';

export function appendClientMealPage(
    snapshot: DietologistDashboardSnapshot,
    page: DietologistDashboardSnapshot,
): DietologistDashboardSnapshot | null {
    const before = snapshot.meals,
        after = page.meals;
    const items = [...before.items, ...after.items];
    if (
        before.total !== after.total ||
        before.revision !== after.revision ||
        after.items.length === 0 ||
        items.length > after.total ||
        new Set(items.map(meal => meal.id)).size !== items.length
    ) {
        return null;
    }
    return { ...page, meals: { ...after, items } };
}
