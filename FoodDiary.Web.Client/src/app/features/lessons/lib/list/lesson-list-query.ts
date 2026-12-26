import type { ParamMap } from '@angular/router';

import { readPaginationPage } from '../../../../shared/navigation/pagination-query.utils';

const CATEGORY_CODE = /^\p{L}[\p{L}\p{N} _.-]{0,63}$/u;
const DIFFICULTIES = new Set(['Beginner', 'Intermediate', 'Advanced']);
const MAX_SEARCH_LENGTH = 200;

export type LessonListQuery = {
    page: number;
    search: string;
    category: string | null;
    difficulty: string | null;
    unreadOnly?: boolean;
    sort: 'recommended' | 'shortest';
};
export function readLessonListQuery(params: ParamMap): LessonListQuery {
    const category = params.get('category')?.trim();
    const difficulty = params.get('difficulty');
    return {
        page: readPaginationPage(params.get('page')),
        search: params.get('search')?.trim().slice(0, MAX_SEARCH_LENGTH) ?? '',
        category: category !== undefined && CATEGORY_CODE.test(category) ? category : null,
        unreadOnly: params.get('unread') === '1' || undefined,
        difficulty: difficulty !== null && DIFFICULTIES.has(difficulty) ? difficulty : null,
        sort: params.get('sort') === 'shortest' ? 'shortest' : 'recommended',
    };
}
export function writeLessonListQuery(query: LessonListQuery): Record<string, string | null> {
    return {
        page: query.page === 1 ? null : String(query.page),
        search: query.search.trim().length > 0 ? query.search.trim() : null,
        category: query.category,
        unread: query.unreadOnly === true ? '1' : null,
        difficulty: query.difficulty,
        sort: query.sort === 'recommended' ? null : query.sort,
    };
}
export function lessonListQueryKey(query: LessonListQuery): string {
    return JSON.stringify(writeLessonListQuery(query));
}
