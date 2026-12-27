import { describe, expect, it } from 'vitest';

import { entityId } from '../../../shared/models/semantics/entity-id';
import type { LessonDetail, LessonSummary } from '../models/lesson.data';
import { buildLessonCategoryOptions, buildLessonDetailView, buildLessonListItems, buildLessonProgress } from './lesson-view.mapper';

it('uses catalogue translations for known categories and safe defaults for unrecognized topic artwork', () => {
    const custom = { category: 'New', icon: 'unknown', color: 'unknown', label: 'New category', totalCount: 1, readCount: 0 };
    const options = buildLessonCategoryOptions(['Hydration', 'New'], [custom], null, key => `Translated ${key}`);
    expect(options[1]?.label).toBe('Translated LESSONS.CATEGORY.Hydration');
    expect(options[2]).toMatchObject({ icon: 'menu_book', color: 'var(--fd-color-primary-600)' });
});

describe('lesson view mapper', () => {
    it('builds category options from locale totals and new server metadata with a plain fallback for old responses', () => {
        const category = { category: 'New-Topic', icon: 'eco', color: 'green', label: 'New category', totalCount: 4, readCount: 3 };
        const options = buildLessonCategoryOptions(['Hydration', 'New-Topic'], [category], { read: 4, total: 8, percent: 50 }, key => key);
        expect(options[0]).toMatchObject({ value: null, progress: { read: 4, total: 8, percent: 50 } });
        expect(options[1]).toMatchObject({ value: 'Hydration', label: 'Hydration', icon: 'menu_book', progress: null });
        expect(options[2]).toMatchObject({
            value: 'New-Topic',
            label: 'New category',
            icon: 'eco',
            progress: { read: 3, total: 4, percent: 75 },
        });
        expect(buildLessonListItems([createSummary({ category: 'New-Topic' })], options)[0]?.topic).toEqual(options[2]);
    });

    it('builds progress for read lessons', () => {
        const progress = buildLessonProgress(1, 2);

        expect(progress).toEqual({ read: 1, total: 2, percent: 50 });
    });

    it('returns null progress for empty lessons', () => {
        expect(buildLessonProgress(0, 0)).toBeNull();
    });

    it('builds list item translation keys', () => {
        const items = buildLessonListItems([createSummary({ category: 'Macronutrients', difficulty: 'Beginner' })]);

        expect(items[0]).toMatchObject({
            categoryLabelKey: 'LESSONS.CATEGORY.Macronutrients',
            difficultyLabelKey: 'LESSONS.DIFFICULTY.Beginner',
            difficultyLevel: 1,
        });
    });

    it('builds detail view translation keys', () => {
        const view = buildLessonDetailView(createDetail({ category: 'Hydration', difficulty: 'Advanced' }));

        expect(view).toMatchObject({
            categoryLabelKey: 'LESSONS.CATEGORY.Hydration',
            difficultyLabelKey: 'LESSONS.DIFFICULTY.Advanced',
            difficultyLevel: 3,
        });
    });

    it('uses the middle difficulty on the same lesson in the list and detail view', () => {
        const lesson = createSummary({ difficulty: 'Intermediate' });
        const difficulty = { difficultyLabelKey: 'LESSONS.DIFFICULTY.Intermediate', difficultyLevel: 2 };

        expect(buildLessonListItems([lesson])).toMatchObject([difficulty]);
        expect(buildLessonDetailView({ ...lesson, content: 'Lesson content' })).toMatchObject(difficulty);
    });

    it('keeps a lesson with a new difficulty available without assigning a known level', () => {
        const lesson = createSummary({ difficulty: 'Expert' });
        const presentation = { difficultyLabelKey: 'LESSONS.DIFFICULTY.Expert', difficultyLevel: 0 };

        expect(buildLessonListItems([lesson])).toEqual([
            { ...lesson, ...presentation, categoryLabelKey: 'LESSONS.CATEGORY.Macronutrients' },
        ]);
        expect(buildLessonDetailView({ ...lesson, content: 'Lesson content' })).toMatchObject({ id: lesson.id, ...presentation });
    });

    it('returns null detail view for missing lesson', () => {
        expect(buildLessonDetailView(null)).toBeNull();
    });
});

function createSummary(overrides: Partial<LessonSummary> = {}): LessonSummary {
    return {
        id: entityId<'lesson'>('lesson-1'),
        title: 'Macros',
        summary: 'Macro basics',
        category: 'Macronutrients',
        difficulty: 'Beginner',
        estimatedReadMinutes: 5,
        isRead: false,
        ...overrides,
    };
}

function createDetail(overrides: Partial<LessonDetail> = {}): LessonDetail {
    return {
        ...createSummary(),
        content: 'Lesson content',
        ...overrides,
    };
}
