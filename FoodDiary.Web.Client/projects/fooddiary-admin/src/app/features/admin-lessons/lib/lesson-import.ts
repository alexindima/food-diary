import {
    type AdminLesson,
    type AdminLessonCategory,
    type AdminLessonImportItem,
    type AdminLessonsImportRequest,
    CATEGORY_LABEL_MAX_LENGTH,
    CONTENT_MAX_LENGTH,
    INTEGER_MAX_VALUE,
    LESSON_DIFFICULTIES,
    SUMMARY_MAX_LENGTH,
    TITLE_MAX_LENGTH,
} from '../models/admin-lesson.data';
import { validCategoryCode } from './lesson-categories';

const IMPORT_ROW_LIMIT = 100;
const IMPORT_BYTE_LIMIT = 5_242_880; // PresentationRequestLimits.AdminImportPayloadBytes (5 MiB).
const LOCALE_MAX_LENGTH = 10;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type LessonImportMessage = { key: string; params?: Record<string, number | string> };
type PreparedImport = { batches: AdminLessonsImportRequest[]; total: number } | { error: LessonImportMessage };

export function exportLesson(lesson: AdminLesson): AdminLessonImportItem {
    const {
        id,
        title,
        content,
        summary,
        locale,
        category,
        categoryLabel,
        categoryIcon,
        categoryColor,
        difficulty,
        estimatedReadMinutes,
        sortOrder,
        isPublished,
    } = lesson;
    return {
        id,
        title,
        content,
        summary,
        locale,
        category,
        categoryLabel,
        categoryIcon,
        categoryColor,
        difficulty,
        estimatedReadMinutes,
        sortOrder,
        isPublished: isPublished ?? true,
    };
}

function record(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonempty(value: unknown, length: number): value is string {
    return typeof value === 'string' && value.trim().length > 0 && value.length <= length;
}

function integer(value: unknown, min: number): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= INTEGER_MAX_VALUE;
}

function validOptionalText(value: unknown, max: number): value is string | null | undefined {
    return value === undefined || value === null || (typeof value === 'string' && value.length <= max);
}

function validId(value: unknown): value is string | undefined | null {
    return (
        value === undefined ||
        value === null ||
        (typeof value === 'string' && value !== '00000000-0000-0000-0000-000000000000' && GUID.test(value))
    );
}

function validToken(value: unknown): value is string | null | undefined {
    return value === undefined || value === null || (typeof value === 'string' && /^[a-z_]{0,32}$/.test(value));
}

function decodeCategory(value: Record<string, unknown>): AdminLessonCategory | null {
    const { locale, category, categoryLabel, categoryColor, categoryIcon } = value;
    if (
        typeof category !== 'string' ||
        !validCategoryCode(category) ||
        !nonempty(locale, LOCALE_MAX_LENGTH) ||
        !validOptionalText(categoryLabel, CATEGORY_LABEL_MAX_LENGTH) ||
        (typeof categoryLabel === 'string' && /\p{Cc}/u.test(categoryLabel)) ||
        !validToken(categoryIcon) ||
        !validToken(categoryColor)
    ) {
        return null;
    }
    return { locale, category: category.trim(), categoryLabel, categoryColor, categoryIcon };
}

function decodeContent(value: Record<string, unknown>): Pick<AdminLessonImportItem, 'title' | 'content' | 'summary' | 'difficulty'> | null {
    const { title, content, summary, difficulty } = value;
    if (
        typeof difficulty !== 'string' ||
        !LESSON_DIFFICULTIES.some(level => level.toLowerCase() === difficulty.toLowerCase()) ||
        !nonempty(title, TITLE_MAX_LENGTH) ||
        !nonempty(content, CONTENT_MAX_LENGTH) ||
        !validOptionalText(summary, SUMMARY_MAX_LENGTH)
    ) {
        return null;
    }
    return { title, content, summary: summary ?? null, difficulty };
}

function decodeLesson(value: unknown): AdminLessonImportItem | null {
    if (!record(value)) {
        return null;
    }
    const { id, estimatedReadMinutes, sortOrder, isPublished } = value;
    const category = decodeCategory(value);
    const content = decodeContent(value);
    if (
        category === null ||
        content === null ||
        (isPublished !== undefined && typeof isPublished !== 'boolean') ||
        !validId(id) ||
        !integer(estimatedReadMinutes, 1) ||
        !integer(sortOrder, 0)
    ) {
        return null;
    }
    return { ...category, ...content, id: id ?? undefined, estimatedReadMinutes, sortOrder, isPublished };
}

// Track identities and shared category settings across the entire selection, including different files and batches.
class ImportSelection {
    private readonly ids = new Set<string>();
    private readonly titles = new Map<string, boolean>();
    private readonly categories = new Map<string, AdminLessonCategory>();
    private readonly encoder = new TextEncoder();
    private readonly overhead = this.encoder.encode(JSON.stringify({ version: 1, lessons: [] })).byteLength;
    private bytes = this.overhead;
    public readonly batches: AdminLessonsImportRequest[] = [];

    public add(lesson: AdminLessonImportItem): boolean {
        const locale = lesson.locale.trim().toLowerCase();
        if (!this.acceptIdentity(lesson, locale) || !this.acceptCategory(lesson, locale)) {
            return false;
        }
        const size = this.encoder.encode(JSON.stringify(lesson)).byteLength;
        let batch = this.batches.at(-1);
        if (batch === undefined || batch.lessons.length === IMPORT_ROW_LIMIT || this.bytes + 1 + size > IMPORT_BYTE_LIMIT) {
            batch = { version: 1, lessons: [] };
            this.batches.push(batch);
            this.bytes = this.overhead;
        }
        this.bytes += size + (batch.lessons.length > 0 ? 1 : 0);
        batch.lessons.push(lesson);
        return true;
    }

    private acceptIdentity(lesson: AdminLessonImportItem, locale: string): boolean {
        const title = `${locale}/${lesson.title.trim()}`;
        const id = lesson.id?.toLowerCase();
        const previousHasId = this.titles.get(title);
        if (previousHasId !== undefined && (id === undefined || !previousHasId)) {
            return false;
        }
        if (id !== undefined) {
            if (this.ids.has(id)) {
                return false;
            }
            this.ids.add(id);
        }
        this.titles.set(title, id !== undefined);
        return true;
    }

    private acceptCategory(lesson: AdminLessonImportItem, locale: string): boolean {
        const key = `${locale}/${lesson.category.toLowerCase()}`;
        const category: AdminLessonCategory = this.categories.get(key) ?? { locale, category: lesson.category };
        for (const field of ['categoryLabel', 'categoryColor', 'categoryIcon'] as const) {
            const next = lesson[field]?.trim() ?? '';
            if (next.length === 0) {
                continue;
            }
            if (category[field] !== undefined && category[field] !== next) {
                return false;
            }
            category[field] = next;
        }
        this.categories.set(key, category);
        return true;
    }
}

async function readRowsAsync(file: File): Promise<unknown[] | LessonImportMessage> {
    let payload: unknown;
    try {
        const text = await file.text();
        payload = JSON.parse(text.replace(/^\uFEFF/, '')) as unknown;
    } catch {
        return { key: 'ADMIN_LESSONS.IMPORT_INVALID_JSON', params: { file: file.name } };
    }
    if (!record(payload) || payload['version'] !== 1 || !Array.isArray(payload['lessons']) || payload['lessons'].length === 0) {
        return { key: 'ADMIN_LESSONS.IMPORT_INVALID_FORMAT', params: { file: file.name } };
    }
    const rows: unknown[] = payload['lessons'];
    return rows;
}

export async function readLessonFilesAsync(files: File[]): Promise<PreparedImport> {
    const selection = new ImportSelection();
    let total = 0;
    for (const file of files) {
        const rows = await readRowsAsync(file);
        if (!Array.isArray(rows)) {
            return { error: rows };
        }
        for (const [index, row] of rows.entries()) {
            const lesson = decodeLesson(row);
            const params = { file: file.name, row: index + 1 };
            if (lesson === null) {
                return { error: { key: 'ADMIN_LESSONS.IMPORT_INVALID_ITEM', params } };
            }
            if (!selection.add(lesson)) {
                return { error: { key: 'ADMIN_LESSONS.IMPORT_CONFLICT', params } };
            }
            total++;
        }
    }
    return { batches: selection.batches, total };
}
