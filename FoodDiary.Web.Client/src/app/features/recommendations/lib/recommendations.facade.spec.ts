import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import type { DietologistRecommendation } from '../../../shared/models/dietologist.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecommendationsService } from '../api/recommendations.service';
import { RecommendationsFacade } from './recommendations.facade';

describe('RecommendationsFacade', () => {
    it('returns the recommendations loaded from the service', async () => {
        const recommendation = createRecommendation();
        const { facade, service } = setupFacade([recommendation]);

        await expect(firstValueFrom(facade.getMyRecommendations())).resolves.toEqual([recommendation]);

        expect(service.getMyRecommendations).toHaveBeenCalledTimes(1);
    });

    it('passes the same conversation id through comment loading and sending', async () => {
        const { facade, service } = setupFacade();
        const id = createRecommendation().id;
        await expect(firstValueFrom(facade.getComments(id))).resolves.toEqual([]);
        await firstValueFrom(facade.createComment(id, { text: 'Thanks' }));
        expect(service.getComments).toHaveBeenCalledExactlyOnceWith(id);
        expect(service.createComment).toHaveBeenCalledExactlyOnceWith(id, { text: 'Thanks' });
    });
    it('marks the requested recommendation as read exactly once', async () => {
        const { facade, service } = setupFacade();

        await firstValueFrom(facade.markAsRead(entityId<'recommendation'>('recommendation-1')));

        expect(service.markAsRead).toHaveBeenCalledExactlyOnceWith('recommendation-1', undefined);
    });
});

function setupFacade(recommendations: DietologistRecommendation[] = []): {
    facade: RecommendationsFacade;
    service: {
        getMyRecommendations: ReturnType<typeof vi.fn>;
        markAsRead: ReturnType<typeof vi.fn>;
        getComments: ReturnType<typeof vi.fn>;
        createComment: ReturnType<typeof vi.fn>;
    };
} {
    const service = {
        getMyRecommendations: vi.fn(() => of(recommendations)),
        markAsRead: vi.fn(() => of(void 0)),
        getComments: vi.fn(() => of([])),
        createComment: vi.fn(() => of({ text: 'Thanks' })),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [RecommendationsFacade, { provide: RecommendationsService, useValue: service }],
    });

    return {
        facade: TestBed.inject(RecommendationsFacade),
        service,
    };
}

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
