import { type AdminLessonCategory, LESSON_CATEGORIES } from '../models/admin-lesson.data';

export const NEW_CATEGORY = '__new';
export const CATEGORY_ICONS = [
    'menu_book',
    'restaurant',
    'nutrition',
    'eco',
    'schedule',
    'favorite',
    'monitor_weight',
    'water_drop',
    'verified',
    'soup_kitchen',
];
export const CATEGORY_COLORS = ['blue', 'teal', 'purple', 'orange', 'pink', 'green'];

export function validCategoryCode(code: string): boolean {
    return /^\p{L}[\p{L}\p{Nd} ._-]{0,63}$/u.test(code.trim());
}

export function categoryCatalog(lessons: readonly AdminLessonCategory[]): AdminLessonCategory[] {
    const catalog = new Map<string, AdminLessonCategory>();
    for (const { locale, category, categoryLabel, categoryColor, categoryIcon } of lessons) {
        const key = `${locale.toLowerCase()}/${category.toLowerCase()}`;
        const previous = catalog.get(key);
        catalog.set(key, {
            locale,
            category,
            categoryLabel: previous?.categoryLabel ?? categoryLabel,
            categoryIcon: previous?.categoryIcon ?? categoryIcon,
            categoryColor: previous?.categoryColor ?? categoryColor,
        });
    }
    return [...catalog.values()];
}

export function categoryOptions(
    catalog: readonly AdminLessonCategory[],
    locale: string,
    translate: (key: string) => string,
    includeDefaults = false,
): Array<{ value: string; label: string }> {
    const codes = new Map<string, string>();
    const labels = new Map<string, string>();
    const defaults = new Map(LESSON_CATEGORIES.map(code => [code.toLowerCase(), code]));
    if (includeDefaults) {
        for (const [key, code] of defaults) {
            codes.set(key, code);
        }
    }
    for (const item of catalog) {
        const key = item.category.toLowerCase();
        const matchesLocale = item.locale.toLowerCase() === locale.toLowerCase();
        if (matchesLocale || !codes.has(key)) {
            codes.set(key, item.category);
        }
        if (matchesLocale && typeof item.categoryLabel === 'string' && item.categoryLabel.length > 0) {
            labels.set(key, item.categoryLabel);
        }
    }
    return [...codes]
        .map(([key, value]) => {
            const defaultKey = defaults.get(key);
            const label = labels.get(key) ?? (defaultKey !== undefined ? translate(`ADMIN_LESSONS.CATEGORIES.${defaultKey}`) : value);
            return { value, label };
        })
        .sort((left, right) => left.label.localeCompare(right.label));
}
