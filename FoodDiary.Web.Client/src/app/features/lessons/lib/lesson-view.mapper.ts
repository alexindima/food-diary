import { PERCENT_MULTIPLIER } from '../../../shared/lib/nutrition.constants';
import type { LessonCategoryProgress, LessonDetail, LessonSummary } from '../models/lesson.data';

const ADVANCED_DIFFICULTY_LEVEL = 3;

export type LessonCategoryOption = {
    value: string | null;
    label: string;
    icon: string;
    color: string;
    progress: LessonProgressViewModel | null;
};

const CATEGORY_COLORS = new Map([
    ['teal', 'var(--fd-color-teal-700)'],
    ['purple', 'var(--fd-color-purple-700)'],
    ['orange', 'var(--fd-color-orange-700)'],
    ['pink', 'var(--fd-color-rose-500)'],
    ['green', 'var(--fd-color-green-700)'],
    ['blue', 'var(--fd-color-blue-500)'],
]);
const CATEGORY_ICONS = new Map([
    ['nutrition', 'restaurant'],
    ['soup_kitchen', 'restaurant_menu'],
    ['eco', 'eco'],
    ['restaurant', 'restaurant'],
    ['schedule', 'schedule'],
    ['favorite', 'favorite'],
    ['monitor_weight', 'monitor_weight'],
    ['water_drop', 'water_drop'],
    ['verified', 'verified'],
]);

export type LessonProgressViewModel = {
    read: number;
    total: number;
    percent: number;
};

export type LessonListItemViewModel = {
    topic?: LessonCategoryOption;
    categoryLabelKey: string;
    difficultyLabelKey: string;
    difficultyLevel: number;
} & LessonSummary;

export type LessonDetailViewModel = {
    categoryLabelKey: string;
    difficultyLabelKey: string;
    difficultyLevel: number;
} & LessonDetail;

export function buildLessonCategoryOptions(
    categories: readonly string[],
    details: readonly LessonCategoryProgress[],
    total: LessonProgressViewModel | null,
    translate: (key: string) => string,
): LessonCategoryOption[] {
    const metadata = new Map(details.map(category => [category.category, category]));
    const primary = 'var(--fd-color-primary-600)';
    const options = categories.map(value => {
        const category = metadata.get(value);
        if (category === undefined) {
            const key = buildLessonCategoryLabelKey(value);
            const label = translate(key);
            return { value, label: label === key ? value : label, icon: 'menu_book', color: primary, progress: null };
        }
        return {
            value,
            label: category.label,
            icon: CATEGORY_ICONS.get(category.icon) ?? 'menu_book',
            color: CATEGORY_COLORS.get(category.color) ?? primary,
            progress: buildLessonProgress(category.readCount, category.totalCount),
        };
    });
    return [{ value: null, label: translate('LESSONS.FILTER_ALL'), color: primary, icon: 'menu_book', progress: total }, ...options];
}

export function buildLessonProgress(read: number, total: number): LessonProgressViewModel | null {
    if (total === 0) {
        return null;
    }

    return {
        read,
        total,
        percent: Math.round((read / total) * PERCENT_MULTIPLIER),
    };
}

export function buildLessonListItems(lessons: LessonSummary[], options: readonly LessonCategoryOption[] = []): LessonListItemViewModel[] {
    const byCode = new Map(options.map(option => [option.value, option]));
    return lessons.map(lesson => buildLessonListItem(lesson, byCode.get(lesson.category)));
}

export function buildLessonListItem(lesson: LessonSummary, topic: LessonCategoryOption | undefined): LessonListItemViewModel {
    return {
        ...lesson,
        topic,
        categoryLabelKey: buildLessonCategoryLabelKey(lesson.category),
        difficultyLabelKey: buildLessonDifficultyLabelKey(lesson.difficulty),
        difficultyLevel: buildLessonDifficultyLevel(lesson.difficulty),
    };
}

export function buildLessonDetailView(lesson: LessonDetail | null): LessonDetailViewModel | null {
    if (lesson === null) {
        return null;
    }

    return {
        ...lesson,
        categoryLabelKey: buildLessonCategoryLabelKey(lesson.category),
        difficultyLabelKey: buildLessonDifficultyLabelKey(lesson.difficulty),
        difficultyLevel: buildLessonDifficultyLevel(lesson.difficulty),
    };
}

function buildLessonCategoryLabelKey(category: string): string {
    return `LESSONS.CATEGORY.${category}`;
}

function buildLessonDifficultyLabelKey(difficulty: string): string {
    return `LESSONS.DIFFICULTY.${difficulty}`;
}

function buildLessonDifficultyLevel(difficulty: string): number {
    switch (difficulty) {
        case 'Beginner': {
            return 1;
        }
        case 'Intermediate': {
            return 2;
        }
        case 'Advanced': {
            return ADVANCED_DIFFICULTY_LEVEL;
        }
        default: {
            return 0;
        }
    }
}
