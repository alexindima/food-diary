import type { LessonId } from '../../../shared/models/semantics/entity-id';
export type LessonSummary = {
    id: LessonId;
    title: string;
    summary?: string | null;
    category: string;
    difficulty: string;
    estimatedReadMinutes: number;
    isRead: boolean;
};

export type LessonCategoryProgress = {
    category: string;
    label: string;
    icon: string;
    color: string;
    readCount: number;
    totalCount: number;
};

export type LessonPage = {
    items: LessonSummary[];
    nextLesson?: LessonSummary | null;
    categoryProgress?: LessonCategoryProgress[];
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
    totalLessonCount: number;
    readLessonCount: number;
    availableCategories: string[];
};

export type LessonQuery = {
    locale: string;
    category?: string;
    difficulty?: string;
    search?: string;
    unreadOnly?: boolean;
    separateNext?: boolean;
    sort: 'recommended' | 'shortest';
    page: number;
    pageSize: number;
};

export type LessonDetail = {
    categoryLabel?: string | null;
    id: LessonId;
    title: string;
    content: string;
    summary?: string | null;
    category: string;
    difficulty: string;
    estimatedReadMinutes: number;
    isRead: boolean;
};
