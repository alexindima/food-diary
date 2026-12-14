import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FdTourService } from 'fd-tour';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { ClientTask, DietologistRecommendation } from '../../../../shared/models/dietologist.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { RecommendationsFacade } from '../../lib/recommendations.facade';
import { RecommendationsPageComponent } from './recommendations-page';

describe('RecommendationsPageComponent loading', () => {
    it('loads recommendations and maps names, selected state and unread state', () => {
        const selectedRecommendation = createRecommendation({ id: entityId<'recommendation'>('selected-1'), isRead: true });
        const genericRecommendation = createRecommendation({
            id: entityId<'recommendation'>('generic-1'),
            dietologistFirstName: null,
            dietologistLastName: null,
        });
        const { component, facade } = createComponent({
            recommendations: [selectedRecommendation, genericRecommendation],
            recommendationId: selectedRecommendation.id,
        });

        const items = component['recommendationItems']();

        expect(facade.getMyRecommendations).toHaveBeenCalledTimes(1);
        expect(component['isLoading']()).toBe(false);
        expect(component['errorKey']()).toBeNull();
        expect(items).toHaveLength(2);
        expect(items[0]).toMatchObject({
            id: selectedRecommendation.id,
            dietologistName: 'Ada Lovelace',
            isSelected: true,
            isMarkingRead: false,
        });
        expect(items[1]).toMatchObject({
            id: genericRecommendation.id,
            dietologistName: null,
            isSelected: false,
        });
    });

    it('shows load error and clears recommendations when loading fails', () => {
        const { component } = createComponent({ loadError: true });

        expect(component['isLoading']()).toBe(false);
        expect(component['recommendations']()).toEqual([]);
        expect(component['errorKey']()).toBe('RECOMMENDATIONS.LOAD_ERROR');
    });

    it('keeps loading state until the recommendations request resolves', async () => {
        const recommendations$ = new Subject<DietologistRecommendation[]>();
        const { component } = createComponent({ recommendations$ });

        expect(component['isLoading']()).toBe(true);

        recommendations$.next([createRecommendation()]);
        recommendations$.complete();
        await waitForAsyncTasksAsync();

        expect(component['isLoading']()).toBe(false);
        expect(component['recommendationItems']()).toHaveLength(1);
    });
});

describe('RecommendationsPageComponent mark read', () => {
    it('marks the selected recommendation as read after recommendations load', () => {
        const recommendation = createRecommendation({ id: entityId<'recommendation'>('recommendation-1'), isRead: false });
        const { component, facade } = createComponent({
            recommendations: [recommendation],
            recommendationId: recommendation.id,
        });

        expect(facade.markAsRead).toHaveBeenCalledWith(recommendation.id);
        expect(component['recommendationItems']()[0]).toMatchObject({
            id: recommendation.id,
            isRead: true,
            isMarkingRead: false,
        });
    });

    it('marks a recommendation as read when it is clicked', () => {
        const recommendation = createRecommendation({ id: entityId<'recommendation'>('recommendation-1'), isRead: false });
        const { component, facade } = createComponent({ recommendations: [recommendation] });

        component['markRecommendationAsRead'](recommendation);

        expect(facade.markAsRead).toHaveBeenCalledWith(recommendation.id);
        expect(requiredItem(component['recommendationItems'](), 0).isRead).toBe(true);
    });

    it('does not mark already read recommendations again', () => {
        const recommendation = createRecommendation({ isRead: true });
        const { component, facade } = createComponent({ recommendations: [recommendation] });

        component['markRecommendationAsRead'](recommendation);

        expect(facade.markAsRead).not.toHaveBeenCalled();
    });

    it('keeps only one in-flight mark-read request per recommendation', () => {
        const recommendation = createRecommendation({ isRead: false });
        const markRead$ = new Subject<void>();
        const { component, facade } = createComponent({ recommendations: [recommendation], markRead$ });

        component['markRecommendationAsRead'](recommendation);
        component['markRecommendationAsRead'](recommendation);

        expect(facade.markAsRead).toHaveBeenCalledTimes(1);
        expect(requiredItem(component['recommendationItems'](), 0).isMarkingRead).toBe(true);

        markRead$.next();
        markRead$.complete();

        expect(component['recommendationItems']()[0]).toMatchObject({
            isRead: true,
            isMarkingRead: false,
        });
    });

    it('shows mark-read error and clears in-flight state when the request fails', () => {
        const recommendation = createRecommendation({ isRead: false });
        const { component } = createComponent({ recommendations: [recommendation], markReadError: true });

        component['markRecommendationAsRead'](recommendation);

        expect(component['readErrorKey']()).toBe('RECOMMENDATIONS.MARK_READ_ERROR');
        expect(component['errorKey']()).toBeNull();
        expect(component['recommendationItems']()).toHaveLength(1);
        expect(component['recommendationItems']()[0]).toMatchObject({
            isRead: false,
            isMarkingRead: false,
        });
    });
});

describe('RecommendationsPageComponent route and tour', () => {
    it('does not mark a different recommendation read when a deep link points to a missing item', () => {
        const recommendation = createRecommendation({ isRead: false });
        const { component, facade } = createComponent({ recommendations: [recommendation], recommendationId: 'missing' });

        expect(facade.markAsRead).not.toHaveBeenCalled();
        expect(component['recommendationItems']()).toMatchObject([{ id: recommendation.id, isSelected: false, isRead: false }]);
        expect(component['readErrorKey']()).toBeNull();
    });

    it('marks a recommendation when query params select it after initial load', () => {
        const recommendation = createRecommendation({ id: entityId<'recommendation'>('recommendation-1'), isRead: false });
        const { facade, fixture } = createComponent({ recommendations: [recommendation] });

        fixture.componentRef.setInput('recommendationId', recommendation.id);
        fixture.detectChanges();

        expect(facade.markAsRead).toHaveBeenCalledWith(recommendation.id);
    });

    it('starts the localized recommendations tour', () => {
        const tourDefinition = { steps: [] };
        const tourService = { start: vi.fn() };
        const localizedTour = { build: vi.fn(() => tourDefinition) };
        const { component } = createComponent({ tourService, localizedTour });

        component['startRecommendationsTour']();

        expect(localizedTour.build).toHaveBeenCalledTimes(1);
        expect(tourService.start).toHaveBeenCalledWith(tourDefinition, { force: true });
    });
});

describe('RecommendationsPageComponent retry recovery', () => {
    it('clears a previous recommendation load error after retry', async () => {
        const { component, facade } = createComponent({ loadError: true });
        facade.getMyRecommendations.mockReturnValueOnce(of([createRecommendation()]));
        component['retryRecommendations']();
        TestBed.tick();
        await waitForAsyncTasksAsync();

        expect(component['errorKey']()).toBeNull();
        expect(component['recommendationItems']()).toHaveLength(1);
    });

    it('clears a previous task load error after retry', async () => {
        const { component, facade } = createComponent();
        facade.getMyTasks.mockReturnValueOnce(throwError(() => new Error('unavailable')));
        component['retryTasks']();
        TestBed.tick();
        await waitForAsyncTasksAsync();
        expect(component['tasks']()).toEqual([]);
        expect(component['taskErrorKey']()).toBe('CLIENT_TASKS.LOAD_ERROR');

        component['retryTasks']();
        TestBed.tick();
        await waitForAsyncTasksAsync();
        expect(component['taskErrorKey']()).toBeNull();
        expect(component['tasksLoading']()).toBe(false);
    });
});

describe('RecommendationsPageComponent task action recovery', () => {
    it('preserves a task after failure and updates it after retry', () => {
        const { component, facade } = createComponent();
        const task: ClientTask = {
            id: entityId<'client-task'>('task-1'),
            dietologistUserId: entityId<'user'>('diet-1'),
            clientUserId: entityId<'user'>('client-1'),
            title: 'Review breakfast',
            details: null,
            dueAtUtc: null,
            status: 'Open',
            isOverdue: false,
            createdAtUtc: utcInstant('2026-05-01T10:00:00Z'),
            statusChangedAtUtc: null,
        };
        component['tasks'].set([task]);
        facade.changeTaskStatus.mockReturnValueOnce(throwError(() => new Error('unavailable')));
        component['changeTaskStatus'](task, 'Completed');

        expect(component['tasks']()).toEqual([task]);
        expect(component['taskActionErrorKey']()).toBe('CLIENT_TASKS.CHANGE_ERROR');
        expect(component['taskErrorKey']()).toBeNull();
        expect(component['changingTaskIds']().size).toBe(0);

        facade.changeTaskStatus.mockReturnValueOnce(of({ ...task, status: 'Completed' }));
        component['changeTaskStatus'](task, 'Completed');
        expect(component['taskActionErrorKey']()).toBeNull();
        expect(requiredItem(component['tasks'](), 0).status).toBe('Completed');
    });
});

type CreateComponentOptions = {
    recommendations?: DietologistRecommendation[];
    recommendations$?: Subject<DietologistRecommendation[]>;
    loadError?: boolean;
    markRead$?: Subject<void>;
    markReadError?: boolean;
    recommendationId?: string;
    tourService?: { start: ReturnType<typeof vi.fn> };
    localizedTour?: { build: ReturnType<typeof vi.fn> };
};

function createComponent(options: CreateComponentOptions = {}): {
    component: RecommendationsPageComponent;
    fixture: ComponentFixture<RecommendationsPageComponent>;
    facade: {
        getMyRecommendations: ReturnType<typeof vi.fn>;
        markAsRead: ReturnType<typeof vi.fn>;
        getMyTasks: ReturnType<typeof vi.fn>;
        changeTaskStatus: ReturnType<typeof vi.fn>;
    };
} {
    const recommendations$ = createRecommendationsStream(options);
    const markRead$ = createMarkReadStream(options);
    const facade = {
        getMyRecommendations: vi.fn(() => recommendations$),
        markAsRead: vi.fn(() => markRead$),
        getMyTasks: vi.fn(() => of([])),
        changeTaskStatus: vi.fn(),
    };
    const tourService = options.tourService ?? { start: vi.fn() };
    const localizedTour = options.localizedTour ?? { build: vi.fn(() => ({ steps: [] })) };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: RecommendationsFacade, useValue: facade },
            { provide: FdTourService, useValue: tourService },
            { provide: LocalizedTourDefinitionService, useValue: localizedTour },
        ],
    });

    const fixture = TestBed.createComponent(RecommendationsPageComponent);
    fixture.componentRef.setInput('recommendationId', options.recommendationId);
    fixture.detectChanges();

    return {
        component: fixture.componentInstance,
        fixture,
        facade,
    };
}

function createRecommendationsStream(options: CreateComponentOptions): Observable<DietologistRecommendation[]> {
    if (options.recommendations$ !== undefined) {
        return options.recommendations$;
    }

    return options.loadError === true ? throwError(() => new Error('load failed')) : of(options.recommendations ?? []);
}

function createMarkReadStream(options: CreateComponentOptions): Observable<void> {
    if (options.markRead$ !== undefined) {
        return options.markRead$;
    }

    return options.markReadError === true ? throwError(() => new Error('mark read failed')) : of(void 0);
}

function createRecommendation(overrides: Partial<DietologistRecommendation> = {}): DietologistRecommendation {
    return {
        id: entityId<'recommendation'>('recommendation-1'),
        dietologistUserId: entityId<'user'>('dietologist-1'),
        dietologistFirstName: 'Ada',
        dietologistLastName: 'Lovelace',
        text: 'Add a protein source to breakfast.',
        isRead: false,
        createdAtUtc: utcInstant('2026-05-01T10:00:00.000Z'),
        readAtUtc: null,
        ...overrides,
    };
}
