import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { LessonDetail, LessonPage, LessonSummary } from '../models/lesson.data';
import { LessonService } from './lesson.service';

const LEGACY_LESSON_COUNT = 21;
let service: LessonService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [LessonService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(LessonService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('LessonService', () => {
    it('loads lessons with locale and optional category', async () => {
        const page = {
            ...createPage(),
            categoryProgress: [
                { category: 'NutritionBasics', icon: 'nutrition', color: 'green', label: 'Basics', totalCount: 5, readCount: 1 },
            ],
        };

        const pending = firstValueFrom(
            service.getAll({
                locale: 'en',
                category: ' NutritionBasics ',
                difficulty: 'Beginner',
                search: ' protein ',
                sort: 'shortest',
                page: 2,
                pageSize: 20,
            }),
        );

        const request = httpMock.expectOne(
            `${environment.apiUrls.lessons}?locale=en&difficulty=beginner&search=protein&sort=shortest&page=2&limit=20&categoryKey=NutritionBasics`,
        );
        expect(request.request.method).toBe('GET');
        request.flush(page);
        await expect(pending).resolves.toEqual({ ...page, nextLesson: null });
    });

    it('propagates load failures instead of inventing an empty catalogue', async () => {
        const pending = firstValueFrom(service.getAll({ locale: 'en', sort: 'recommended', page: 1, pageSize: 20 }));

        const request = httpMock.expectOne(`${environment.apiUrls.lessons}?locale=en&sort=recommended&page=1&limit=20`);
        request.flush('Server error', { status: 500, statusText: 'Internal Server Error' });
        await expect(pending).rejects.toMatchObject({ status: 500 });
    });

    it('adapts the legacy array response during a rolling deployment', async () => {
        const lessons = Array.from({ length: LEGACY_LESSON_COUNT }, (_, index) => ({ ...createSummary(), id: `lesson-${index + 1}` }));

        const pending = firstValueFrom(service.getAll({ locale: 'en', sort: 'recommended', page: 2, pageSize: 20 }));

        const request = httpMock.expectOne(`${environment.apiUrls.lessons}?locale=en&sort=recommended&page=2&limit=20`);
        request.flush(lessons);
        const result = await pending;
        expect(result.items.map(lesson => lesson.id)).toEqual(['lesson-21']);
        expect(result.totalCount).toBe(LEGACY_LESSON_COUNT);
        expect(result.totalPages).toBe(2);
    });

    it('loads lesson detail by id', async () => {
        const lesson = createDetail();

        const pending = firstValueFrom(service.getById(entityId<'lesson'>('lesson-1')));

        const request = httpMock.expectOne(`${environment.apiUrls.lessons}/lesson-1`);
        expect(request.request.method).toBe('GET');
        request.flush(lesson);
        await expect(pending).resolves.toEqual(lesson);
    });

    it('marks lesson as read', async () => {
        const pending = firstValueFrom(service.markRead(entityId<'lesson'>('lesson-1')));

        const request = httpMock.expectOne(`${environment.apiUrls.lessons}/lesson-1/read`);
        expect(request.request.method).toBe('POST');
        expect(request.request.body).toBeNull();
        request.flush(null);
        await expect(pending).resolves.toBeNull();
    });
});

describe('LessonService detail and read failures', () => {
    it('reports a deleted lesson as a not-found response', async () => {
        const id = entityId<'lesson'>('archived-lesson');
        const pending = firstValueFrom(service.getById(id));
        const error = { title: 'Lesson not found' };
        httpMock.expectOne({ method: 'GET', url: `${environment.apiUrls.lessons}/${id}` }).flush(error, {
            status: HttpStatusCode.NotFound,
            statusText: 'Not Found',
        });

        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.NotFound, error });
    });

    it('reports a failed read update and succeeds on a new request for the same lesson', async () => {
        const id = entityId<'lesson'>('lesson-1');
        const url = `${environment.apiUrls.lessons}/${id}/read`;
        const failed = firstValueFrom(service.markRead(id));
        httpMock.expectOne({ method: 'POST', url }).flush(null, {
            status: HttpStatusCode.ServiceUnavailable,
            statusText: 'Service Unavailable',
        });
        await expect(failed).rejects.toMatchObject({ status: HttpStatusCode.ServiceUnavailable });

        const retry = firstValueFrom(service.markRead(id));
        httpMock.expectOne({ method: 'POST', url }).flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await expect(retry).resolves.toBeNull();
    });
});

function createSummary(): LessonSummary {
    return {
        id: entityId<'lesson'>('lesson-1'),
        title: 'Macros',
        summary: 'Macro basics',
        category: 'Macronutrients',
        difficulty: 'Beginner',
        estimatedReadMinutes: 5,
        isRead: false,
    };
}

function createPage(): LessonPage {
    return {
        items: [createSummary()],
        page: 2,
        pageSize: 20,
        totalCount: 25,
        totalPages: 2,
        totalLessonCount: 31,
        readLessonCount: 6,
        availableCategories: ['Macronutrients'],
    };
}

function createDetail(): LessonDetail {
    return {
        ...createSummary(),
        content: 'Lesson content',
    };
}
