import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import { COLLECTION_PAGE_SIZE } from '../../../shared/api/load-paged-collection';
import type { DietologistRecommendation } from '../../../shared/models/dietologist.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecommendationsService } from './recommendations.service';

const BASE_URL = environment.apiUrls.recommendations;

let service: RecommendationsService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [RecommendationsService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(RecommendationsService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('RecommendationsService', () => {
    it('reuses a comment key on resubscription and assigns a fresh key to a separate submission', () => {
        const id = entityId<'recommendation'>('recommendation-1');
        const body = { text: 'What portion should I use?' };
        const write = service.createComment(id, body);
        const send = (operation: typeof write): string | null => {
            operation.subscribe();
            const request = httpMock.expectOne({ method: 'POST', url: `${BASE_URL}/${id}/comments` });
            expect(request.request.body).toEqual(body);
            const key = request.request.headers.get('Idempotency-Key');
            expect(key).toBeTruthy();
            request.flush({ id: 'comment-1', recommendationId: id, authorUserId: 'user-1', ...body, createdAtUtc: '2026-03-29T12:00:00Z' });
            return key;
        };

        const key = send(write);
        expect(send(write)).toBe(key);
        expect(send(service.createComment(id, body))).not.toBe(key);
    });

    it('gets current user recommendations', async () => {
        const recommendations = [createRecommendation()];

        const pending = firstValueFrom(service.getMyRecommendations());

        const req = httpMock.expectOne(`${BASE_URL}?page=1&limit=100`);
        expect(req.request.method).toBe('GET');
        req.flush(recommendations);
        await expect(pending).resolves.toEqual(recommendations);
    });

    it('loads later recommendation pages before publishing the full history', () => {
        const firstPage = Array.from({ length: COLLECTION_PAGE_SIZE }, (_, index) => ({
            ...createRecommendation(),
            id: entityId<'recommendation'>(`rec-${index}`),
        }));
        const last = { ...createRecommendation(), id: entityId<'recommendation'>('oldest-recommendation') };
        let result: DietologistRecommendation[] | undefined;

        service.getMyRecommendations().subscribe(items => {
            result = items;
        });
        httpMock.expectOne(`${BASE_URL}?page=1&limit=100`).flush(firstPage);
        expect(result).toBeUndefined();
        httpMock.expectOne(`${BASE_URL}?page=2&limit=100`).flush([last]);

        expect(result).toEqual([...firstPage, last]);
    });

    it('reports a later page failure instead of publishing incomplete history', () => {
        const firstPage = Array.from({ length: COLLECTION_PAGE_SIZE }, () => createRecommendation());
        const received: DietologistRecommendation[][] = [];
        let failed = false;
        service.getMyRecommendations().subscribe({
            next: items => received.push(items),
            error: () => {
                failed = true;
            },
        });
        httpMock.expectOne(`${BASE_URL}?page=1&limit=100`).flush(firstPage);
        httpMock.expectOne(`${BASE_URL}?page=2&limit=100`).flush({}, { status: 503, statusText: 'Unavailable' });

        expect(failed).toBe(true);
        expect(received).toEqual([]);
    });

    it('marks recommendation as read', async () => {
        const pending = firstValueFrom(service.markAsRead(entityId<'recommendation'>('recommendation-1')));

        const req = httpMock.expectOne(`${BASE_URL}/recommendation-1/read`);
        expect(req.request.method).toBe('PUT');
        expect(req.request.body).toBeNull();
        req.flush(null);
        await expect(pending).resolves.toBeNull();
    });
});

function createRecommendation(): DietologistRecommendation {
    return {
        id: entityId<'recommendation'>('recommendation-1'),
        dietologistUserId: entityId<'user'>('dietologist-1'),
        dietologistFirstName: 'Ada',
        dietologistLastName: 'Lovelace',
        text: 'Add a protein source to breakfast.',
        isRead: false,
        createdAtUtc: utcInstant('2026-05-01T10:00:00.000Z'),
        readAtUtc: null,
    };
}
