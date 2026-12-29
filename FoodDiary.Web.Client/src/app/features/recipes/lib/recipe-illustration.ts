import type { RecipeCategory } from '../../../shared/models/recipe-category';

const HASH_FACTOR = 31;
const illustrations: Record<RecipeCategory, readonly [string, ...string[]]> = {
    other: ['4', '0', '1', '3', 'soup', 'pasta', 'waffle', 'toast'],
    breakfast: ['1', '4', '6', 'waffle', 'toast'],
    soups: ['soup', 'tomato'],
    salads: ['3', 'avocado'],
    main_courses: ['2', '0', 'pasta'],
    side_dishes: ['5', 'avocado', 'pasta'],
    appetizers: ['3', 'toast', 'avocado'],
    sandwiches: ['4', 'toast'],
    pasta: ['pasta', 'ravioli'],
    baking: ['waffle', 'pancakes'],
    desserts: ['pancakes', 'waffle', '6'],
    drinks: ['lemonade', 'smoothie'],
    sauces: ['tomato', 'soup'],
    snacks: ['1', '6', 'toast', '4'],
    preserves: ['apricot', 'berry'],
};

export function recipeIllustration(category: RecipeCategory | null | undefined, id = ''): string {
    const choices = illustrations[category ?? 'other'];
    let index = 0;
    for (const character of id) {
        index = (Math.imul(index, HASH_FACTOR) + Number(character.codePointAt(0))) >>> 0;
    }
    // Every category has at least one illustration and the hash is unsigned.
    const plate = choices[index % choices.length];
    const folder = plate?.length === 1 ? 'meal-plans' : 'recipes';
    return `url('/assets/images/${folder}/plate-${plate}.svg')`;
}
