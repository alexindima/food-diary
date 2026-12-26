import { describe, expect, it, vi } from 'vitest';

import { adminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { CONTENT_MAX_LENGTH } from '../models/admin-lesson.data';
import { exportLesson, readLessonFilesAsync } from './lesson-import';

const IMPORT_BYTES = 5_242_880;
const INVALID_CODE_LENGTH = 65;
const INVALID_LABEL_LENGTH = 129;
const legacy = {
    locale: 'ru',
    title: 'День на природе',
    content: '<p>Текст статьи</p>',
    category: 'На природе',
    difficulty: 'Beginner',
    estimatedReadMinutes: 2,
    sortOrder: 0,
};

function source(...lessons: unknown[]): File {
    const file = new File([], 'lessons.json');
    const text = vi.fn<() => Promise<string>>().mockResolvedValue(JSON.stringify({ version: 1, lessons }));
    Object.defineProperty(file, 'text', { value: text });
    return file;
}

describe('Academy lesson file transfer', () => {
    it('round-trips new categories, stable IDs and drafts alongside a legacy row with no publication flag', async () => {
        const lesson = {
            ...legacy,
            id: adminId<'lesson'>('04baefea-91ea-44e3-98eb-358db34eca0f'),
            createdOnUtc: adminUtcInstant('2026-12-28T00:00:00Z'),
            modifiedOnUtc: null,
            completedCount: 8,
            locale: 'en',
            categoryLabel: 'Outdoors',
            categoryIcon: 'eco',
            categoryColor: 'teal',
            summary: null,
            isPublished: false,
        };
        const exported = exportLesson(lesson);
        expect(exported).not.toHaveProperty('completedCount');
        expect(exported).not.toHaveProperty('createdOnUtc');
        expect(exported).toMatchObject({
            id: lesson.id,
            categoryLabel: 'Outdoors',
            categoryIcon: 'eco',
            categoryColor: 'teal',
            isPublished: false,
        });
        const result = await readLessonFilesAsync([source(legacy), source(exported)]);
        expect(result).toEqual({ total: 2, batches: [{ version: 1, lessons: [{ ...legacy, summary: null }, exported] }] });
    });

    it('uses the actual UTF-8 byte length for long articles including multibyte characters', async () => {
        const content = 'Я'.repeat(CONTENT_MAX_LENGTH);
        const articles = Array.from({ length: 45 }, (_, index) => ({ ...legacy, title: String(index), content }));
        const result = await readLessonFilesAsync([source(...articles)]);
        if ('error' in result) {
            throw new Error(result.error.key);
        }
        expect(result.batches).toHaveLength(2);
        for (const batch of result.batches) {
            expect(new TextEncoder().encode(JSON.stringify(batch)).byteLength).toBeLessThanOrEqual(IMPORT_BYTES);
        }
        expect(result.batches.flatMap(batch => batch.lessons.map(row => row.title))).toEqual(articles.map(row => row.title));
    });
});

describe('Academy lesson file validation', () => {
    it.each([
        { id: 'not-an-id' },
        { category: '#invalid' },
        { category: 'A'.repeat(INVALID_CODE_LENGTH) },
        { categoryIcon: 'url(unsafe)' },
        { categoryLabel: 'A'.repeat(INVALID_LABEL_LENGTH) },
        { categoryLabel: 'Первая строка\nВторая' },
        { estimatedReadMinutes: 0 },
        { content: '' },
    ])('rejects invalid data in the last file before exposing any batches', async invalid => {
        expect(await readLessonFilesAsync([source(legacy), source({ ...legacy, ...invalid })])).toMatchObject({
            error: { key: 'ADMIN_LESSONS.IMPORT_INVALID_ITEM', params: { row: 1 } },
        });
    });

    it('distinguishes explicit IDs from ambiguous legacy titles across files', async () => {
        const first = { ...legacy, id: 'b44a1537-98fa-4a7f-bbc9-57fc9be761db' };
        const second = { ...legacy, id: 'd42f9e17-2af8-4f6f-9013-1a02dc29bb6f' };
        expect(await readLessonFilesAsync([source(first), source(second)])).toMatchObject({ total: 2 });
        const conflict = { error: { key: 'ADMIN_LESSONS.IMPORT_CONFLICT' } };
        expect(await readLessonFilesAsync([source(first), source({ ...first, title: 'Другой урок' })])).toMatchObject(conflict);
        expect(await readLessonFilesAsync([source(first), source(legacy)])).toMatchObject(conflict);
    });

    it('rejects duplicate legacy identities and conflicting category labels across files', async () => {
        const conflict = { error: { key: 'ADMIN_LESSONS.IMPORT_CONFLICT' } };
        expect(await readLessonFilesAsync([source(legacy), source({ ...legacy, locale: 'RU', title: ` ${legacy.title}` })])).toMatchObject(
            conflict,
        );
        expect(
            await readLessonFilesAsync([
                source({ ...legacy, categoryLabel: 'Загородные поездки' }),
                source({ ...legacy, title: 'Другой урок', categoryLabel: 'Походы' }),
            ]),
        ).toMatchObject(conflict);
    });
});
