import { toMeasurementDateIso } from '../../../shared/lib/measurement-date.utils';
import { roundNutrient } from '../../../shared/lib/nutrition-form.utils';
import { MS_PER_DAY } from '../../../shared/lib/time.constants';
import type { MealPlan, MealPlanMeal, MealPlanProduct } from '../models/meal-plan.data';
import type { MealPlanDiaryEntry, MealPlanProductDiaryEntry } from './meal-plan-diary.facade';
import { buildMealPlanDetailView, type MealPlanMealViewModel } from './meal-plan-view.mapper';

export const DAYS_IN_WEEK = 7;
const YEAR_LENGTH = 4;
const DEFAULT_FORMAT: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' };
const PLATE_COUNT = 7;
const PLATES: Readonly<Record<string, number>> = { Breakfast: 4, Lunch: 2, Snack: 6, Dinner: 0 };
const CALENDAR_DATE_LENGTH = 10;
export type PlanView = 'day' | 'week';

export function todayKey(date: Date): string {
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function shiftDay(day: string, amount: number): string {
    const start = toMeasurementDateIso(day);
    if (start === null) {
        return '';
    }
    const result = new Date(Date.parse(start) + amount * MS_PER_DAY).toISOString();
    return result.startsWith('+') ? '' : result.slice(0, CALENDAR_DATE_LENGTH);
}

export function dateCaption(day: string, language: string, options: Intl.DateTimeFormatOptions = DEFAULT_FORMAT): string {
    if (day.length === 0) {
        return '';
    }
    const text = new Intl.DateTimeFormat(language, { ...options, timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
    return text.charAt(0).toLocaleUpperCase(language) + text.slice(1);
}

export function dateSpan(day: string, count: number, language: string, compact = false): string {
    const end = shiftDay(day, count - 1);
    if (day.length === 0 || end.length === 0) {
        return '';
    }
    const crossYear = day.slice(0, YEAR_LENGTH) !== end.slice(0, YEAR_LENGTH);
    const formatter = new Intl.DateTimeFormat(language, {
        day: 'numeric',
        month: 'short',
        year: !compact && crossYear ? 'numeric' : undefined,
        timeZone: 'UTC',
    });
    const startDate = new Date(`${day}T12:00:00Z`);
    const endDate = new Date(`${end}T12:00:00Z`);
    // formatRange inserts both years across January even when the year option is omitted.
    if (compact && crossYear) {
        return `${formatter.format(startDate)} – ${formatter.format(endDate)}`;
    }
    return formatter.formatRange(startDate, endDate);
}

export function currentNumber(plan: MealPlan, today: string): number {
    if (plan.isActive !== true || typeof plan.startDate !== 'string' || plan.startDate.length === 0) {
        return 1;
    }
    return Math.max(1, Math.min(plan.durationDays, Math.round((Date.parse(today) - Date.parse(plan.startDate)) / MS_PER_DAY) + 1));
}

export type NutritionKey = 'calories' | 'proteins' | 'fats' | 'carbs';
export function totalOf(meals: ReadonlyArray<Pick<MealPlanMeal, NutritionKey>>, key: NutritionKey): number | null {
    let sum = 0;
    for (const meal of meals) {
        const value = meal[key];
        if (value === null || value === undefined || !Number.isFinite(value)) {
            return null;
        }
        sum += value;
    }
    return meals.length > 0 ? sum : null;
}
export function imageFor(meal: MealPlanMeal, index = 0): string {
    const fallback = PLATES[meal.mealType] ?? index % PLATE_COUNT;
    const url = meal.recipeImageUrl?.trim() ?? '';
    return url.length > 0 ? url : `assets/images/meal-plans/plate-${fallback}.svg`;
}
const english = new Intl.PluralRules('en');
const russian = new Intl.PluralRules('ru');
export function servingLabel(count: number, language: string): string {
    const isRussian = language.startsWith('ru');
    const category = isRussian ? russian.select(count) : english.select(count);
    return category === 'one'
        ? 'MEAL_PLANS.UI.SERVINGS_ONE'
        : category === 'few' || (isRussian && category === 'other')
          ? 'MEAL_PLANS.UI.SERVINGS_FEW'
          : 'MEAL_PLANS.UI.SERVINGS_MANY';
}
type LoggedPortion = { servings: number; calories: number | null };
export type MenuMeal = MealPlanMealViewModel & {
    servingLabel: string;
    image: string;
    entry: MealPlanDiaryEntry | null;
    comparison: LoggedPortion | null;
};

function changedPortion(meal: MealPlanMeal, entry: MealPlanDiaryEntry | null): LoggedPortion | null {
    if (entry === null) {
        return null;
    }
    const calories = entry.caloriesPerServing === null ? null : roundNutrient(entry.caloriesPerServing * entry.servings);
    const changedEnergy = calories !== null && (typeof meal.calories !== 'number' || Math.round(calories) !== Math.round(meal.calories));
    return changedEnergy || entry.servings !== meal.servings ? { servings: entry.servings, calories } : null;
}
export type MenuProduct = MealPlanProduct & { mealTypeKey: string; unitKey: string; entry: MealPlanProductDiaryEntry | null };

export function menuProducts(
    products: MealPlanProduct[] = [],
    date = '',
    log?: ReadonlyMap<string, MealPlanProductDiaryEntry>,
): MenuProduct[] {
    return products.map(product => ({
        ...product,
        entry: log?.get(`${product.id}@${product.productId}@${date}`) ?? null,
        mealTypeKey: `MEAL_PLANS.MEAL_TYPE.${product.mealType.toUpperCase()}`,
        unitKey: `GENERAL.UNITS.${product.unit}`,
    }));
}

export type MenuDay = {
    number: number;
    date: string;
    weekday: string;
    dateLabel: string;
    caption: string;
    today: boolean;
    dayOfMonth: string;
    meals: MenuMeal[];
    products?: MenuProduct[];
    count: number;
    fullyLogged: boolean;
    hasUnavailableMeals: boolean;
    calories: number | null;
};

function summarizeDay(
    meals: MenuMeal[],
    products: MenuProduct[],
    hasUnavailableMeals: boolean,
): Pick<MenuDay, 'count' | 'fullyLogged' | 'hasUnavailableMeals' | 'calories'> {
    const items = [...meals, ...products];
    const count = items.filter(item => item.entry !== null).length;
    return {
        count,
        fullyLogged: !hasUnavailableMeals && count > 0 && count === items.length,
        hasUnavailableMeals,
        calories: hasUnavailableMeals ? null : totalOf(items, 'calories'),
    };
}

export function menuDays(
    plan: MealPlan,
    today: string,
    language: string,
    entries: ReadonlyArray<MealPlanDiaryEntry | MealPlanProductDiaryEntry>,
): MenuDay[] {
    const mapped = buildMealPlanDetailView(plan);
    const log = new Map<string, MealPlanDiaryEntry>();
    const productLog = new Map<string, MealPlanProductDiaryEntry>();
    for (const entry of entries) {
        if ('planProductId' in entry) {
            productLog.set(`${entry.planProductId}@${entry.productId}@${entry.date}`, entry);
        } else {
            log.set(`${entry.planMealId}@${entry.date}`, entry);
        }
    }
    return Array.from({ length: plan.durationDays }, (_, idx) => {
        const number = idx + 1;
        const date = plan.isActive === true && typeof plan.startDate === 'string' ? shiftDay(plan.startDate, idx) : '';
        const day = mapped?.days.find(candidate => candidate.dayNumber === number);
        const products = menuProducts(day?.products, date, productLog);
        const meals = (day?.meals ?? []).map((meal, i) => {
            const entry = log.get(`${meal.id}@${date}`) ?? null;
            return {
                ...meal,
                image: imageFor(meal, i),
                servingLabel: servingLabel(meal.servings, language),
                entry,
                comparison: changedPortion(meal, entry),
            };
        });
        return {
            number,
            date,
            weekday: dateCaption(date, language, { weekday: 'short' }),
            dateLabel: dateCaption(date, language, { day: 'numeric', month: 'short' }),
            dayOfMonth: date.length > 0 ? String(Number(date.slice('yyyy-mm-'.length))) : String(number),
            caption: dateCaption(date, language, { weekday: 'long', day: 'numeric', month: 'short' }),
            today: date === today,
            meals,
            products,
            ...summarizeDay(meals, products, day === undefined || day.hasUnavailableMeals === true),
        };
    });
}
