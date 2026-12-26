import type { AdminId, AdminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
export type AdminLessonCategory = {
    locale: string;
    category: string;
    categoryLabel?: string | null;
    categoryIcon?: string | null;
    categoryColor?: string | null;
};

export type AdminLessonCreateRequest = AdminLessonCategory & {
    title: string;
    content: string;
    summary: string | null;
    difficulty: string;
    estimatedReadMinutes: number;
    sortOrder: number;
    isPublished?: boolean;
};

export type AdminLessonUpdateRequest = AdminLessonCreateRequest;

export type AdminLesson = AdminLessonCreateRequest & {
    id: AdminId<'lesson'>;
    createdOnUtc: AdminUtcInstant;
    modifiedOnUtc: AdminUtcInstant | null;
    completedCount?: number;
};

export type AdminLessonDialogData = AdminLesson & { isNew?: boolean; categories?: AdminLessonCategory[] };
export type AdminLessonImportItem = AdminLessonCreateRequest & { id?: string };

export type AdminLessonsImportRequest = {
    version: 1;
    lessons: AdminLessonImportItem[];
};

export type AdminLessonsImportResponse = {
    importedCount: number;
    createdCount: number;
    updatedCount: number;
    unchangedCount: number;
    lessons: AdminLesson[];
};

export const LESSON_CATEGORIES = [
    'NutritionBasics',
    'Macronutrients',
    'Micronutrients',
    'MealTiming',
    'MindfulEating',
    'WeightManagement',
    'Hydration',
    'FoodQuality',
    'CookingTips',
] as const;

export const LESSON_DIFFICULTIES = ['Beginner', 'Intermediate', 'Advanced'] as const;

export const LESSON_LOCALES = ['ru', 'en'] as const;

export const CONTENT_MAX_LENGTH = 65536;
export const TITLE_MAX_LENGTH = 256;
export const SUMMARY_MAX_LENGTH = 512;
export const INTEGER_MAX_VALUE = 2147483647;
export const CATEGORY_LABEL_MAX_LENGTH = 128;
