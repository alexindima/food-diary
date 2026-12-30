export const sampleMeals = {
    yogurt: { name: 'SEO_PAGE.YOGURT', photo: 'products/greek-yogurt', grams: 200, protein: 16, fat: 8, carbs: 36 },
    bowl: { name: 'SEO_PAGE.BOWL', photo: 'products/salmon-bowl', grams: 300, protein: 30, fat: 24, carbs: 42 },
    soup: { name: 'SEO_PAGE.SOUP', photo: 'meals/lunch-soup', grams: 350, protein: 24, fat: 12, carbs: 24 },
    salad: { name: 'SEO_PAGE.SALAD', photo: 'products/chicken-avocado-salad', grams: 250, protein: 30, fat: 20, carbs: 15 },
    granola: { name: 'SEO_PAGE.GRANOLA', photo: 'products/granola', grams: 50, protein: 5, fat: 8, carbs: 30 },
};
export type SampleMeal = keyof typeof sampleMeals;

const kcalPerGram = { protein: 4, fat: 9, carbs: 4 };
export function caloriesFromFat(grams: number): number {
    return grams * kcalPerGram.fat;
}

export function sampleServing(
    meal: SampleMeal,
    servings = 1,
): {
    name: string;
    photo: string;
    grams: number;
    protein: number;
    fat: number;
    carbs: number;
    calories: number;
} {
    const food = sampleMeals[meal];
    const calories = food.protein * kcalPerGram.protein + caloriesFromFat(food.fat) + food.carbs * kcalPerGram.carbs;
    return {
        name: food.name,
        photo: `assets/images/stubs/${food.photo}-photo.webp`,
        grams: food.grams * servings,
        protein: food.protein * servings,
        fat: food.fat * servings,
        carbs: food.carbs * servings,
        calories: calories * servings,
    };
}
