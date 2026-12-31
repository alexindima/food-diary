import { diaryMealPlate } from '../../../../../shared/lib/meal-image.util';
import { normalizeMealType } from '../../../../../shared/lib/meal-type.util';
import type { ClientSummary } from '../../../../../shared/models/dietologist.data';
import {
    type Meal,
    type MealItem,
    type MealItemResponseDto,
    type MealResponseDto,
    MealSourceType,
} from '../../../../../shared/models/meal.data';
import { type ClientValueFormatting, createClientValueFormatting } from '../../../lib/client-value-formatting';

const QUANTITY_PRECISION = 20;
type Translate = (key: string) => string;
type DiaryIngredient = { name: string; quantity: string };
export type DiaryMeal = {
    id: string;
    title: string;
    time: string | null;
    photo: string | null;
    plate: string;
    description: string;
    comment: string | null;
    calories: string;
    macros: string;
    ingredients: DiaryIngredient[];
};

function clientClock(client: ClientSummary, language: string): Intl.DateTimeFormat | null {
    if (!client.permissions.shareProfile) {
        return null;
    }
    try {
        return new Intl.DateTimeFormat(language, {
            timeZone: client.timeZoneId ?? 'UTC',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        });
    } catch {
        return null;
    }
}

function textOrNull(value: string | null | undefined): string | null {
    const clean = value?.trim() ?? '';
    return clean.length > 0 ? clean : null;
}

function isRecipe(item: MealItem | MealItemResponseDto): boolean {
    if ('sourceType' in item) {
        return item.sourceType === MealSourceType.Recipe;
    }
    return !Boolean(item.productId ?? item.productName) && Boolean(item.recipeId ?? item.recipeName);
}

function mealIngredients(
    meal: Meal | MealResponseDto,
    format: ClientValueFormatting,
    translate: Translate,
    plural: Intl.PluralRules,
): DiaryIngredient[] {
    const ingredients = meal.items.map(item => ingredient(item, format, translate, plural));
    const resolved = new Set(meal.items.map(item => item.sourceAiItemId));
    for (const session of meal.aiSessions ?? []) {
        for (const item of session.items) {
            if (item.resolution !== 'Rejected' && !resolved.has(item.id)) {
                ingredients.push({
                    name: item.nameLocal ?? item.nameEn,
                    quantity: `${format.number(item.amount, undefined, QUANTITY_PRECISION)} ${translate(`GENERAL.UNITS.${item.unit.toUpperCase()}`)}`,
                });
            }
        }
    }

    return ingredients;
}

function ingredientName(item: MealItem | MealItemResponseDto): string | null {
    return textOrNull('sourceType' in item ? (item.product?.name ?? item.recipe?.name) : (item.productName ?? item.recipeName));
}

function ingredient(
    item: MealItem | MealItemResponseDto,
    format: ClientValueFormatting,
    translate: Translate,
    plural: Intl.PluralRules,
): DiaryIngredient {
    const unit = 'sourceType' in item ? item.product?.baseUnit : item.productBaseUnit;
    const key = isRecipe(item)
        ? `QUICK_MEAL.SERVINGS_${plural.select(item.amount).toUpperCase()}`
        : `GENERAL.UNITS.${unit?.toUpperCase() ?? 'G'}`;
    return {
        name: ingredientName(item) ?? translate('DIETOLOGIST_NUTRITION.UNKNOWN_ITEM'),
        quantity: `${format.number(item.amount, undefined, QUANTITY_PRECISION)} ${translate(key)}`,
    };
}

export function diaryMeals(
    client: ClientSummary,
    items: ReadonlyArray<Meal | MealResponseDto>,
    language: string,
    translate: Translate,
): DiaryMeal[] {
    if (!client.permissions.shareMeals) {
        return [];
    }
    const format = createClientValueFormatting(language, translate);
    const clock = clientClock(client, language);
    const plural = new Intl.PluralRules(language, { maximumFractionDigits: 1 });
    return [...items]
        .sort((left, right) => Date.parse(left.date) - Date.parse(right.date))
        .map(meal => {
            const ingredients = mealIngredients(meal, format, translate, plural);
            const type = normalizeMealType(meal.mealType) ?? 'OTHER';
            const instant = Date.parse(meal.date);
            const comment = textOrNull(meal.comment);
            return {
                id: meal.id,
                title: translate(`MEAL_TYPES.${type}`),
                time: Number.isFinite(instant) ? (clock?.format(instant) ?? null) : null,
                photo: textOrNull(meal.imageUrl),
                plate: diaryMealPlate(type),
                description:
                    ingredients.length > 0
                        ? ingredients.map(item => item.name).join(', ')
                        : (comment ?? translate('DIETOLOGIST_NUTRITION.NO_ITEMS')),
                comment,
                calories: format.number(meal.totalCalories),
                macros: [
                    format.macros(meal.totalProteins, meal.totalFats, meal.totalCarbs),
                    `${translate('SHARED.NUTRIENTS_SUMMARY.FIBER')} ${format.number(meal.totalFiber, 'g')}`,
                ].join(' / '),
                ingredients,
            };
        });
}
