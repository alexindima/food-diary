import type { RecipeCategory } from '../../../shared/models/recipe-category';
const illustrations: Partial<Record<RecipeCategory, string>> = {
    breakfast: '1',
    soups: '6',
    salads: '3',
    main_courses: '2',
    side_dishes: '5',
    pasta: '0',
    snacks: '1',
    sandwiches: '2',
    appetizers: '3',
};

export function recipeIllustration(category: RecipeCategory | null | undefined): string {
    const plate = illustrations[category ?? 'other'] ?? '4';
    return `url('/assets/images/meal-plans/plate-${plate}.svg')`;
}
