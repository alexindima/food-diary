import type { DaySummaryProduct } from '../../../components/shared/day-nutrition-summary/day-summary.types';
import { isIncludedMealAiItem } from '../../../shared/lib/meal-ai-item.utils';
import type { DashboardSnapshot } from '../../../shared/models/dashboard.data';
import type { Meal, MealItem } from '../../../shared/models/meal.data';
import { NUTRITION_METRICS, type NutritionMetric, type NutritionSource } from '../models/nutrition-details.types';

const TOTAL_ROUNDING_TOLERANCE = 0.011;
// Dashboard statistics round to two decimals. Allow for that rounding and floating-point sums.
const DAILY_TOTAL_ROUNDING_TOLERANCE = 0.005001;

const METRIC_FIELDS = {
    calories: { total: 'totalCalories', product: 'caloriesPerBase', ai: 'calories' },
    protein: { total: 'totalProteins', product: 'proteinsPerBase', ai: 'proteins' },
    fats: { total: 'totalFats', product: 'fatsPerBase', ai: 'fats' },
    carbs: { total: 'totalCarbs', product: 'carbsPerBase', ai: 'carbs' },
    fiber: { total: 'totalFiber', product: 'fiberPerBase', ai: 'fiber' },
} as const;

export function nutritionDayProgress(snapshot: DashboardSnapshot, metric: NutritionMetric): { current: number; goal: number | null } {
    const statistics = snapshot.statistics;
    switch (metric) {
        case 'calories': {
            return { current: statistics.totalCalories, goal: snapshot.dailyGoal };
        }
        case 'protein': {
            return { current: statistics.averageProteins, goal: statistics.proteinGoal ?? null };
        }
        case 'fats': {
            return { current: statistics.averageFats, goal: statistics.fatGoal ?? null };
        }
        case 'carbs': {
            return { current: statistics.averageCarbs, goal: statistics.carbGoal ?? null };
        }
        case 'fiber': {
            return { current: statistics.averageFiber, goal: statistics.fiberGoal ?? null };
        }
    }
}

export function hasMatchingNutritionTotal(meals: readonly Meal[], metric: NutritionMetric, dailyTotal: number): boolean {
    const totalField = METRIC_FIELDS[metric].total;
    const mealsTotal = meals.reduce((total, meal) => total + meal[totalField], 0);
    return Math.abs(mealsTotal - dailyTotal) <= DAILY_TOTAL_ROUNDING_TOLERANCE;
}

/** A meal with manual totals or incomplete saved items only has a reliable meal-level breakdown. */
export function buildDaySummaryProducts(meal: Meal, language: string): DaySummaryProduct[] {
    if (!meal.isNutritionAutoCalculated) {
        return [];
    }
    const products = new Map<string, DaySummaryProduct>();
    for (const metric of NUTRITION_METRICS) {
        const sources = savedItemSources(meal, metric, language);
        if (sources === null) {
            return [];
        }
        for (const { id, name, value } of sources) {
            if (name === null || name.trim().length === 0) {
                return [];
            }
            const product = products.get(id) ?? { name, calories: 0, protein: 0, fats: 0, carbs: 0, fiber: 0 };
            product[metric] = value;
            products.set(id, product);
        }
    }
    return [...products.values()];
}

/** Preserves the order of saved meal items followed by the included AI items. */
export function savedMealItemCalories(meal: Meal, language: string): number[] | null {
    if (!meal.isNutritionAutoCalculated || meal.unknownNutrients?.includes('caloriesPerBase') === true) {
        return null;
    }
    if (meal.items.some(item => (item.product ?? item.recipe)?.unknownNutrients?.includes('caloriesPerBase') === true)) {
        return null;
    }
    return savedItemSources(meal, 'calories', language)?.map(source => source.value) ?? null;
}

function savedItemSources(meal: Meal, metric: NutritionMetric, language: string): NutritionSource[] | null {
    const total = meal[METRIC_FIELDS[metric].total];
    // Read the saved projection only; never resolve today's product/recipe in a historical meal.
    const items = meal.items.map(item => itemSource(meal, item, metric));
    const sources = items.filter((source): source is NutritionSource => source !== null);
    sources.push(...aiSources(meal, metric, language));
    const sum = sources.reduce((value, source) => value + source.value, 0);
    // Stored meal totals round to two decimals. An incomplete or changed projection must
    // not masquerade as a complete product breakdown or redistribute manual differences.
    if (items.includes(null) || !Number.isFinite(sum) || Math.abs(sum - total) > TOTAL_ROUNDING_TOLERANCE) {
        return null;
    }
    return sources;
}

function itemSource(meal: Meal, item: MealItem, metric: NutritionMetric): NutritionSource | null {
    const fields = METRIC_FIELDS[metric];
    if (item.product !== null) {
        const product = item.product;
        if (product.baseAmount <= 0) {
            return null;
        }
        return {
            id: `${meal.id}:${item.id}`,
            name: product.name,
            value: (product[fields.product] * item.amount) / product.baseAmount,
        };
    }
    const recipe = item.recipe;
    if (recipe === null || recipe.servings <= 0) {
        return null;
    }
    const total = recipe[fields.total];
    if (total === null || total === undefined) {
        return null;
    }
    return {
        id: `${meal.id}:${item.id}`,
        name: recipe.name,
        value: (total * item.amount) / recipe.servings,
    };
}

function aiSources(meal: Meal, metric: NutritionMetric, language: string): NutritionSource[] {
    const sources: NutritionSource[] = [];
    for (const session of meal.aiSessions ?? []) {
        for (const item of session.items) {
            if (!isIncludedMealAiItem(item)) {
                continue;
            }
            sources.push({
                id: `${meal.id}:ai:${item.id}`,
                name: language === 'ru' ? (item.nameLocal ?? item.nameEn) : item.nameEn,
                value: item[METRIC_FIELDS[metric].ai],
            });
        }
    }
    return sources;
}
