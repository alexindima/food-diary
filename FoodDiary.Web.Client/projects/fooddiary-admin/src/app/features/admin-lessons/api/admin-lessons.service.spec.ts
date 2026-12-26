import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COLLECTION_PAGE_SIZE } from '../../../shared/api/load-paged-collection';
import { adminId } from '../../../shared/models/semantics/admin-meaning';
import { AdminLessonsFacade } from '../lib/admin-lessons.facade';
import type { AdminLessonsImportRequest } from '../models/admin-lesson.data';

const draft = {
    title: 'Plan a balanced meal',
    content: 'Lesson content',
    summary: null,
    locale: 'en',
    category: 'NutritionBasics',
    difficulty: 'Beginner',
    estimatedReadMinutes: 3,
    sortOrder: 0,
    isPublished: false,
};
const draftResponse = { ...draft, id: 'lesson-1', createdOnUtc: '2026-10-01T12:00:00Z' };

describe('Admin lesson API requests', () => {
    let lessons: AdminLessonsFacade;
    let http: HttpTestingController;

    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
        lessons = TestBed.inject(AdminLessonsFacade);
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        vi.useRealTimers();
        http.verify();
    });

    it('reads two pages and preserves older lessons without an update timestamp', async () => {
        const loaded = firstValueFrom(lessons.getAll());
        const first = http.expectOne(request => request.method === 'GET' && request.url.endsWith('/admin/lessons'));
        expect(first.request.params.get('page')).toBe('1');
        expect(first.request.params.get('limit')).toBe(String(COLLECTION_PAGE_SIZE));
        const firstPage = Array.from({ length: COLLECTION_PAGE_SIZE }, (_, index) => ({ ...draftResponse, id: `lesson-${index}` }));
        first.flush(firstPage);

        const next = http.expectOne(request => request.method === 'GET' && request.url.endsWith('/admin/lessons'));
        expect(next.request.params.get('page')).toBe('2');
        const updated = {
            ...draftResponse,
            id: 'lesson-updated',
            summary: 'Short summary',
            modifiedOnUtc: '2026-10-10T12:00:00Z',
            isPublished: true,
        };
        next.flush([updated]);

        expect(await loaded).toEqual([...firstPage.map(item => ({ ...item, modifiedOnUtc: null })), updated]);
    });

    it('keeps the same JSON and idempotency key when retrying the lesson import', async () => {
        vi.useFakeTimers();
        const payload: AdminLessonsImportRequest = {
            version: 1,
            lessons: [{ ...draft, id: '0ff98b83-47e1-4578-8475-fe5c756e5bb8', category: 'Outdoor', categoryColor: 'blue' }],
        };
        const imported = firstValueFrom(lessons.importLessons(payload));
        const first = http.expectOne(request => request.method === 'POST' && request.url.endsWith('/admin/lessons/import'));
        const idempotencyKey = first.request.headers.get('Idempotency-Key');
        expect(idempotencyKey).toBeTruthy();
        expect(first.request.body).toEqual(payload);
        first.flush({}, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        await vi.advanceTimersToNextTimerAsync();

        const retried = http.expectOne(request => request.method === 'POST' && request.url.endsWith('/admin/lessons/import'));
        expect(retried.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
        expect(retried.request.body).toEqual(payload);
        const counts = { importedCount: 1, createdCount: 0, updatedCount: 1, unchangedCount: 0 };
        retried.flush({ ...counts, lessons: [draftResponse] });

        expect(await imported).toEqual({ ...counts, lessons: [{ ...draftResponse, modifiedOnUtc: null }] });
    });

    it('does not retry invalid import requests', async () => {
        const imported = firstValueFrom(lessons.importLessons({ version: 1, lessons: [draft] }));
        const first = http.expectOne(request => request.method === 'POST' && request.url.endsWith('/admin/lessons/import'));
        first.flush({}, { status: HttpStatusCode.BadRequest, statusText: 'Invalid' });
        await expect(imported).rejects.toMatchObject({ status: HttpStatusCode.BadRequest });
    });

    it('creates a hidden lesson and targets that lesson on delete', async () => {
        const created = firstValueFrom(lessons.create(draft));
        const create = http.expectOne(request => request.method === 'POST' && request.url.endsWith('/admin/lessons'));
        expect(create.request.headers.get('Idempotency-Key')).toBeTruthy();
        expect(create.request.body).toEqual(draft);
        create.flush(draftResponse);
        expect(await created).toEqual({ ...draftResponse, modifiedOnUtc: null });

        const deleted = firstValueFrom(lessons.delete(adminId<'lesson'>(draftResponse.id)));
        const deletion = http.expectOne(
            request => request.method === 'DELETE' && request.url.endsWith(`/admin/lessons/${draftResponse.id}`),
        );
        deletion.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await deleted;
    });
});
