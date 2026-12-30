/* eslint-disable @typescript-eslint/no-magic-numbers -- Static landing preview fixtures intentionally expose concrete nutrition values. */
import type {
    DayNutritionSummaryData,
    DaySummaryMeal,
    DaySummaryProduct,
    DaySummaryValues,
} from '../../../../components/shared/day-nutrition-summary/day-summary.types';
import type { MealPreviewEntry } from '../../../../components/shared/meals-preview/meals-preview-lib/meals-preview.types';
import type { NutrientBar } from '../../../../components/shared/nutrition-summary/nutrition-summary.types';
import type {
    NutritionTrendInsight,
    NutritionTrendPoint,
} from '../../../../components/shared/nutrition-weekly-trend-card/nutrition-weekly-trend-card';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import type { MealTypeOption } from '../../../../shared/lib/meal-type.util';
import { MeasurementUnit, type Product, ProductType, ProductVisibility } from '../../../../shared/models/product.data';
import { type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { QuickMealItem } from '../../../meals/contracts/quick-meal';

type PreviewMeal = DaySummaryMeal & { slot: MealTypeOption };
type PreviewDay = DayNutritionSummaryData & { meals: PreviewMeal[]; nutrientBars: NutrientBar[] };

export type LandingPreviewContent = {
    heroSummaryCard: PreviewDay;
    nutritionTrend: {
        points: NutritionTrendPoint[];
        dailyGoal: number;
        insight: NutritionTrendInsight;
    };
    guestMealEntries: MealPreviewEntry[];
    previewProducts: Product[];
    previewRecipes: Recipe[];
    previewQuickItems: QuickMealItem[];
};

type TranslateFn = (key: string) => string;
const PREVIOUS_DAYS = [1540, 1820, 1670, 2140, 1760, 1980];
const PREVIEW_PROTEIN_RATIO = 0.032;
const PREVIEW_FAT_RATIO = 0.03;
const PREVIEW_CARB_RATIO = 0.055;
const PREVIEW_FIBER_RATIO = 0.007;

export function buildLandingPreviewContent(translate: TranslateFn, now: Date = new Date()): LandingPreviewContent {
    const previewProducts = buildPreviewProducts(translate, now);
    const previewRecipes = buildPreviewRecipes(translate, now);
    const heroSummaryCard = buildHeroSummaryCard(translate);

    return {
        heroSummaryCard,
        nutritionTrend: buildNutritionTrend(now, heroSummaryCard),
        guestMealEntries: buildGuestMeals(heroSummaryCard.meals, now),
        previewProducts,
        previewRecipes,
        previewQuickItems: buildPreviewQuickItems(previewProducts, previewRecipes),
    };
}

function buildNutritionTrend(now: Date, day: PreviewDay): LandingPreviewContent['nutritionTrend'] {
    const points = PREVIOUS_DAYS.map((calories, index) => {
        const date = new Date(now);
        date.setDate(now.getDate() - (PREVIOUS_DAYS.length - index));

        return {
            date: date.toISOString(),
            calories,
            proteins: Math.round(calories * PREVIEW_PROTEIN_RATIO),
            fats: Math.round(calories * PREVIEW_FAT_RATIO),
            carbs: Math.round(calories * PREVIEW_CARB_RATIO),
            fiber: Math.round(calories * PREVIEW_FIBER_RATIO),
        };
    });

    const { protein, ...totals } = sumNutrition(day.meals);
    points.push({ date: now.toISOString(), proteins: protein, ...totals });
    return {
        points,
        dailyGoal: day.dailyGoal,
        insight: { kind: 'in-progress', tone: 'neutral', metric: 'calories', current: day.dailyConsumed, goal: day.dailyGoal },
    };
}

function sumNutrition(rows: readonly DaySummaryValues[]): DaySummaryValues {
    return rows.reduce<DaySummaryValues>(
        (sum, row) => ({
            calories: sum.calories + row.calories,
            protein: sum.protein + row.protein,
            fats: sum.fats + row.fats,
            carbs: sum.carbs + row.carbs,
            fiber: sum.fiber + row.fiber,
        }),
        { calories: 0, protein: 0, fats: 0, carbs: 0, fiber: 0 },
    );
}

function buildPreviewDayMeals(translate: TranslateFn): PreviewMeal[] {
    const product = (key: string, values: DaySummaryValues): DaySummaryProduct => ({
        name: translate(`LANDING_PREVIEW_TOUR.PREVIEW_DATA.DAY_FOODS.${key}`),
        ...values,
    });
    const meal = (slot: MealTypeOption, icon: DaySummaryMeal['icon'], time: string, products: DaySummaryProduct[]): PreviewMeal => ({
        slot,
        name: translate(`MEAL_CARD.MEAL_TYPES.${slot}`),
        time,
        icon,
        products,
        ...sumNutrition(products),
    });
    return [
        meal('BREAKFAST', 'sun', '08:15', [
            product('OATMEAL', { calories: 260, protein: 11, fats: 7, carbs: 38, fiber: 5 }),
            product('YOGURT', { calories: 100, protein: 14, fats: 2, carbs: 6, fiber: 0 }),
            product('BERRIES', { calories: 50, protein: 1, fats: 0, carbs: 11, fiber: 3 }),
        ]),
        meal('SNACK', 'apple', '10:30', [
            product('BANANA', { calories: 100, protein: 1, fats: 0, carbs: 24, fiber: 3 }),
            product('ALMONDS', { calories: 80, protein: 3, fats: 7, carbs: 2, fiber: 2 }),
        ]),
        meal('LUNCH', 'dish', '13:10', [
            product('CHICKEN', { calories: 230, protein: 43, fats: 6, carbs: 0, fiber: 0 }),
            product('QUINOA', { calories: 240, protein: 9, fats: 4, carbs: 42, fiber: 6 }),
            product('SALAD', { calories: 150, protein: 3, fats: 12, carbs: 8, fiber: 5 }),
        ]),
        meal('SNACK', 'apple', '16:30', [
            product('COTTAGE_CHEESE', { calories: 110, protein: 17, fats: 4, carbs: 2, fiber: 0 }),
            product('BERRIES', { calories: 40, protein: 1, fats: 0, carbs: 9, fiber: 2 }),
        ]),
        meal('DINNER', 'moon', '19:45', [
            product('SALMON', { calories: 260, protein: 28, fats: 16, carbs: 0, fiber: 0 }),
            product('POTATOES', { calories: 170, protein: 4, fats: 0, carbs: 38, fiber: 3 }),
            product('BROCCOLI', { calories: 60, protein: 4, fats: 1, carbs: 9, fiber: 5 }),
        ]),
    ];
}

export function buildHeroSummaryCard(translate: TranslateFn): PreviewDay {
    const meals = buildPreviewDayMeals(translate);
    const totals = sumNutrition(meals);
    return {
        dayKey: 'preview',
        meals,
        mealCount: meals.length,
        dailyGoal: 2000,
        dailyConsumed: totals.calories,
        weeklyConsumed: PREVIOUS_DAYS.reduce((sum, calories) => sum + calories, totals.calories),
        weeklyGoal: 14000,
        nutrientBars: [
            {
                id: 'protein',
                label: 'Protein',
                labelKey: 'LANDING_HERO.SAMPLE.PROTEIN',
                current: totals.protein,
                target: 150,
                unit: 'g',
                unitKey: 'GENERAL.UNITS.G',
                colorStart: 'var(--fd-gradient-brand-start)',
                colorEnd: 'var(--fd-color-primary-600)',
            },
            {
                id: 'carbs',
                label: 'Carbs',
                labelKey: 'GENERAL.NUTRIENTS.CARB',
                current: totals.carbs,
                target: 250,
                unit: 'g',
                unitKey: 'GENERAL.UNITS.G',
                colorStart: 'var(--fd-color-teal-500)',
                colorEnd: 'var(--fd-color-sky-500)',
            },
            {
                id: 'fats',
                label: 'Fat',
                labelKey: 'LANDING_HERO.SAMPLE.FAT',
                current: totals.fats,
                target: 70,
                unit: 'g',
                unitKey: 'GENERAL.UNITS.G',
                colorStart: 'var(--fd-color-yellow-300)',
                colorEnd: 'var(--fd-color-orange-500)',
            },
            {
                id: 'fiber',
                label: 'Fiber',
                labelKey: 'SHARED.NUTRIENTS_SUMMARY.FIBER',
                current: totals.fiber,
                target: 30,
                unit: 'g',
                unitKey: 'GENERAL.UNITS.G',
                colorStart: 'var(--fd-color-rose-500)',
                colorEnd: 'var(--fd-color-rose-500)',
            },
        ],
    };
}

function buildGuestMeals(meals: PreviewMeal[], now: Date): MealPreviewEntry[] {
    const day = formatDateInputValue(now);
    const entries = meals.map<MealPreviewEntry>((meal, index) => ({
        slot: meal.slot,
        meal: {
            id: `guest-${index}`,
            date: new Date(`${day}T${meal.time}:00`),
            mealType: meal.slot,
            totalCalories: meal.calories,
            totalProteins: meal.protein,
            totalFats: meal.fats,
            totalCarbs: meal.carbs,
            totalFiber: meal.fiber,
            totalAlcohol: 0,
            items: meal.products.map(({ name }) => ({ product: { name } })),
        },
    }));
    entries.push({ slot: 'OTHER', icon: 'restaurant_menu', labelKey: 'MEALS_PREVIEW.PLACEHOLDER' });
    return entries;
}

function buildPreviewProducts(translate: TranslateFn, now: Date): [Product, Product, ...Product[]] {
    const yogurtName = translate('LANDING_PREVIEW_TOUR.PREVIEW_DATA.PRODUCTS.YOGURT.NAME');
    const yogurtCategory = translate('LANDING_PREVIEW_TOUR.PREVIEW_DATA.PRODUCTS.YOGURT.CATEGORY');
    const yogurtDescription = translate('LANDING_PREVIEW_TOUR.PREVIEW_DATA.PRODUCTS.YOGURT.DESCRIPTION');
    const granolaName = translate('LANDING_PREVIEW_TOUR.PREVIEW_DATA.PRODUCTS.GRANOLA.NAME');
    const granolaCategory = translate('LANDING_PREVIEW_TOUR.PREVIEW_DATA.PRODUCTS.GRANOLA.CATEGORY');
    const granolaDescription = translate('LANDING_PREVIEW_TOUR.PREVIEW_DATA.PRODUCTS.GRANOLA.DESCRIPTION');

    return [
        {
            id: entityId<'product'>('preview-yogurt'),
            name: yogurtName,
            baseUnit: MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 150,
            caloriesPerBase: 60,
            proteinsPerBase: 10,
            fatsPerBase: 2,
            carbsPerBase: 4,
            fiberPerBase: 0,
            alcoholPerBase: 0,
            productType: ProductType.Dairy,
            brand: 'FarmFresh',
            barcode: null,
            category: yogurtCategory,
            description: yogurtDescription,
            comment: null,
            imageUrl: 'assets/images/stubs/products/greek-yogurt-photo.webp',
            imageAssetId: null,
            visibility: ProductVisibility.Public,
            usageCount: 0,
            createdAt: now,
            isOwnedByCurrentUser: true,
            qualityScore: 72,
            qualityGrade: 'green',
        },
        {
            id: entityId<'product'>('preview-granola'),
            name: granolaName,
            baseUnit: MeasurementUnit.G,
            baseAmount: 50,
            defaultPortionAmount: 60,
            caloriesPerBase: 210,
            proteinsPerBase: 6,
            fatsPerBase: 9,
            carbsPerBase: 28,
            fiberPerBase: 4,
            alcoholPerBase: 0,
            productType: ProductType.Grain,
            brand: 'Crunchy',
            barcode: null,
            category: granolaCategory,
            description: granolaDescription,
            comment: null,
            imageUrl: 'assets/images/stubs/products/granola-photo.webp',
            imageAssetId: null,
            visibility: ProductVisibility.Public,
            usageCount: 0,
            createdAt: now,
            isOwnedByCurrentUser: true,
            qualityScore: 45,
            qualityGrade: 'yellow',
        },
    ];
}

function buildPreviewRecipes(translate: TranslateFn, now: Date): [Recipe, ...Recipe[]] {
    return [buildPreviewBowlRecipe(translate, now), buildPreviewSaladRecipe(translate, now)];
}

function buildPreviewBowlRecipe(translate: TranslateFn, now: Date): Recipe {
    return {
        id: entityId<'recipe'>('preview-bowl'),
        name: translate('LANDING_PREVIEW_TOUR.PREVIEW_DATA.RECIPES.BOWL.NAME'),
        description: translate('LANDING_PREVIEW_TOUR.PREVIEW_DATA.RECIPES.BOWL.DESCRIPTION'),
        category: 'main_courses',
        imageUrl: 'assets/images/stubs/products/salmon-bowl-photo.webp',
        imageAssetId: null,
        prepTime: 10,
        cookTime: 10,
        servings: 2,
        visibility: RecipeVisibility.Public,
        usageCount: 0,
        createdAt: utcInstant(now.toISOString()),
        isOwnedByCurrentUser: true,
        qualityScore: 81,
        qualityGrade: 'green',
        totalCalories: 520,
        totalProteins: 32,
        totalFats: 18,
        totalCarbs: 55,
        totalFiber: 7,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        manualCalories: null,
        manualProteins: null,
        manualFats: null,
        manualCarbs: null,
        manualFiber: null,
        manualAlcohol: null,
        steps: [
            {
                id: 'step-1',
                stepNumber: 1,
                instruction: translate('LANDING_PREVIEW_TOUR.PREVIEW_DATA.RECIPES.BOWL.STEP'),
                ingredients: [],
            },
        ],
    };
}

function buildPreviewSaladRecipe(translate: TranslateFn, now: Date): Recipe {
    return {
        id: entityId<'recipe'>('preview-salad'),
        name: translate('LANDING_PREVIEW_TOUR.PREVIEW_DATA.RECIPES.SALAD.NAME'),
        description: translate('LANDING_PREVIEW_TOUR.PREVIEW_DATA.RECIPES.SALAD.DESCRIPTION'),
        category: 'salads',
        imageUrl: 'assets/images/stubs/products/chicken-avocado-salad-photo.webp',
        imageAssetId: null,
        prepTime: 12,
        cookTime: 0,
        servings: 1,
        visibility: RecipeVisibility.Public,
        usageCount: 0,
        createdAt: utcInstant(now.toISOString()),
        isOwnedByCurrentUser: true,
        qualityScore: 76,
        qualityGrade: 'green',
        totalCalories: 340,
        totalProteins: 28,
        totalFats: 18,
        totalCarbs: 12,
        totalFiber: 6,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        manualCalories: null,
        manualProteins: null,
        manualFats: null,
        manualCarbs: null,
        manualFiber: null,
        manualAlcohol: null,
        steps: [
            {
                id: 'step-1',
                stepNumber: 1,
                instruction: translate('LANDING_PREVIEW_TOUR.PREVIEW_DATA.RECIPES.SALAD.STEP'),
                ingredients: [],
            },
        ],
    };
}

function buildPreviewQuickItems(products: [Product, Product, ...Product[]], recipes: [Recipe, ...Recipe[]]): QuickMealItem[] {
    return [
        {
            key: `product-${products[0].id}`,
            type: 'product',
            product: products[0],
            amount: 150,
        },
        {
            key: `product-${products[1].id}`,
            type: 'product',
            product: products[1],
            amount: 60,
        },
        {
            key: `recipe-${recipes[0].id}`,
            type: 'recipe',
            recipe: recipes[0],
            amount: 1,
        },
    ];
}
