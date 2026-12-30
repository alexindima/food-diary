const OTHER_MEAL_IMAGE = 'assets/images/stubs/meals/other.svg';
const DIARY_PLATES: Readonly<Record<string, number>> = { BREAKFAST: 4, LUNCH: 2, SNACK: 6, DINNER: 0 };
const MEAL_STUBS: Record<string, string> = {
    BREAKFAST: 'assets/images/stubs/meals/breakfast.svg',
    LUNCH: 'assets/images/stubs/meals/lunch.svg',
    DINNER: 'assets/images/stubs/meals/dinner.svg',
    SNACK: 'assets/images/stubs/meals/snack.svg',
};

export function diaryMealPlate(mealType: string | null | undefined): string {
    const key = mealType?.trim().toUpperCase() ?? '';
    return `assets/images/meal-plans/plate-${DIARY_PLATES[key] ?? 1}.svg`;
}

export function resolveMealImageUrl(imageUrl: string | null | undefined, mealType: string | null | undefined): string {
    if (imageUrl !== null && imageUrl !== undefined && imageUrl.trim().length > 0) {
        return imageUrl;
    }
    if (mealType === null || mealType === undefined || mealType.trim().length === 0) {
        return OTHER_MEAL_IMAGE;
    }

    const key = mealType.toUpperCase();
    return MEAL_STUBS[key] ?? OTHER_MEAL_IMAGE;
}
