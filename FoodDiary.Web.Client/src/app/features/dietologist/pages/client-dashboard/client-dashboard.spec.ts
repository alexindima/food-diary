import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { type TemplateRef, ViewContainerRef } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import type { Observable } from 'rxjs';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { nutritionMealFixture, nutritionSnapshotFixture } from '../../../../../testing/nutrition-details.fixtures';
import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { fastingSessionFromSdk } from '../../../../shared/api/sdk/fasting-sdk.mapper';
import { DEVELOPMENT_SCREENS, type DevelopmentScreen } from '../../../../shared/development/development-tools';
import type {
    ClientSummary,
    ClientTask,
    DietologistRecommendation,
    RecommendationTemplate,
} from '../../../../shared/models/dietologist.data';
import type { Meal } from '../../../../shared/models/meal.data';
import { calendarDate, utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { RecommendationsFacade } from '../../../recommendations/lib/recommendations.facade';
import { DietologistFacade } from '../../lib/dietologist.facade';
import type { DietologistDashboardSnapshot } from '../../lib/dietologist-dashboard.data';
import { createClient } from '../clients/dietologist-clients-lib/dietologist-clients.test-data';
import { ClientDashboardComponent } from './client-dashboard';

let fixture: ComponentFixture<ClientDashboardComponent>;
let component: ClientDashboardComponent;
const EXPECTED_METRIC_TILE_COUNT = 4;
const PAGED_MEAL_TOTAL = 3;
const DIARY_PAGE_SIZE = 10;
const EXPECTED_DAILY_CALORIE_TARGET = 1800;
const SELECTED_YEAR = 2026;
const SELECTED_DAY = 22;
const PERIOD_START_DAY = 16;
const MAY_MONTH_INDEX = 4;
const OVERLONG_TEMPLATE_NAME_LENGTH = 121;
let dietologistService: {
    getClientProfile: ReturnType<typeof vi.fn>;
    getClientDashboard: ReturnType<typeof vi.fn>;
    getClientGoals: ReturnType<typeof vi.fn>;
    getRecommendationsForClient: ReturnType<typeof vi.fn>;
    getTasksForClient: ReturnType<typeof vi.fn>;
    createTask: ReturnType<typeof vi.fn>;
    cancelTask: ReturnType<typeof vi.fn>;
    searchRecommendationTemplates: ReturnType<typeof vi.fn>;
    createRecommendationTemplate: ReturnType<typeof vi.fn>;
    archiveRecommendationTemplate: ReturnType<typeof vi.fn>;
    createRecommendation: ReturnType<typeof vi.fn>;
    disconnectClient: ReturnType<typeof vi.fn>;
};
let router: { events: Observable<never>; url: string; navigate: ReturnType<typeof vi.fn> };
let toastService: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };
let getCommentPage: ReturnType<typeof vi.fn>;
let markAsRead: ReturnType<typeof vi.fn>;
let dialogService: { open: ReturnType<typeof vi.fn> };

beforeEach(() => {
    dietologistService = {
        getClientProfile: vi.fn((id: string) =>
            id === 'client-1' ? of(createClient()) : throwError(() => ({ status: HttpStatusCode.NotFound })),
        ),
        getClientDashboard: vi.fn(() => of(createDashboardSnapshot())),
        getClientGoals: vi.fn(() => of({ id: 'client-1', email: 'client@example.com', dailyCalorieTarget: 1800 })),
        getRecommendationsForClient: vi.fn(() => of([])),
        getTasksForClient: vi.fn(() => of([])),
        createTask: vi.fn(),
        cancelTask: vi.fn(),
        searchRecommendationTemplates: vi.fn(() => of([])),
        createRecommendationTemplate: vi.fn(),
        archiveRecommendationTemplate: vi.fn(),
        createRecommendation: vi.fn(() =>
            of({
                id: entityId<'recommendation'>('rec-1'),
                dietologistUserId: entityId<'user'>('diet-1'),
                dietologistFirstName: null,
                dietologistLastName: null,
                text: 'Add protein',
                isRead: false,
                createdAtUtc: utcInstant('2026-05-23T00:00:00Z'),
                readAtUtc: null,
            }),
        ),
        disconnectClient: vi.fn(() => of(void 0)),
    };
    router = {
        events: of(),
        url: '/dietologist',
        navigate: vi.fn().mockResolvedValue(true),
    };
    toastService = {
        success: vi.fn(),
        error: vi.fn(),
        info: vi.fn(),
    };
    markAsRead = vi.fn(() => of(undefined));
    getCommentPage = vi.fn(() => of({ page: 1, totalPages: 1, data: [] }));
    dialogService = {
        open: vi.fn(() => ({ afterClosed: (): Observable<boolean> => of(true), close: vi.fn() })),
    };
});

describe('ClientDashboardComponent', () => {
    registerLoadingTests();
    registerDateValidationTests();
    registerActionTests();
    registerDisconnectTests();
});

describe('ClientDashboardComponent rendered period controls', () => {
    const endDay = 23;
    const firstWeekDay = 17;
    const firstTwoWeekDay = 10;
    const startPreviousMonthDay = 24;
    const aprilMonth = 3;
    const nextWeekStarts = 24;
    const nextWeekEnds = 30;
    const midday = 12;

    it.each([
        ['LAST_7', MAY_MONTH_INDEX, firstWeekDay],
        ['LAST_14', MAY_MONTH_INDEX, firstTwoWeekDay],
        ['LAST_30', aprilMonth, startPreviousMonthDay],
    ] as const)('requests the inclusive calendar period from the %s preset', async (action, month, day) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            vi.setSystemTime(new Date(SELECTED_YEAR, MAY_MONTH_INDEX, endDay, midday));
            createComponent('client-1');
            dashboardButton(`DIETOLOGIST.CLIENT_DASHBOARD.DATE_FILTER.${action}`).click();
            await fixture.whenStable();

            expect(dietologistService.getClientDashboard).toHaveBeenCalledTimes(2);
            expect(getLastDashboardPeriod()).toMatchObject({
                dateFrom: new Date(SELECTED_YEAR, month, day),
                dateTo: new Date(SELECTED_YEAR, MAY_MONTH_INDEX, endDay),
            });
        } finally {
            vi.useRealTimers();
        }
    });

    it('moves the displayed seven-day period forward, then restores today as a single day', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            vi.setSystemTime(new Date(SELECTED_YEAR, MAY_MONTH_INDEX, endDay, midday));
            createComponent('client-1');
            dashboardButton('DIETOLOGIST.CLIENT_DASHBOARD.DATE_FILTER.LAST_7').click();
            await fixture.whenStable();
            dashboardButton('DIETOLOGIST.CLIENT_DASHBOARD.DATE_FILTER.NEXT_PERIOD').click();
            await fixture.whenStable();

            expect(getLastDashboardPeriod()).toMatchObject({
                dateFrom: new Date(SELECTED_YEAR, MAY_MONTH_INDEX, nextWeekStarts),
                dateTo: new Date(SELECTED_YEAR, MAY_MONTH_INDEX, nextWeekEnds),
            });
            dashboardButton('DIETOLOGIST.CLIENT_DASHBOARD.DATE_FILTER.TODAY').click();
            await fixture.whenStable();
            expect(getLastDashboardPeriod()).toMatchObject({
                dateFrom: new Date(SELECTED_YEAR, MAY_MONTH_INDEX, endDay),
                dateTo: new Date(SELECTED_YEAR, MAY_MONTH_INDEX, endDay),
            });
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('ClientDashboardComponent rendered recommendation actions', () => {
    it('keeps the dashboard visible when the recommendations section fails to load', async () => {
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(throwError(() => new Error('Recommendations unavailable')));
        createComponent('client-1');
        renderPanel('write');
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(toastService.error).toHaveBeenCalledWith('DIETOLOGIST.CLIENT_DASHBOARD.PARTIAL_LOAD_ERROR');
        expect(host.textContent).toContain('CLIENT_CARD.RETRY');
        expect(host.querySelector('form.editor-form')).not.toBeNull();
    });

    it('uses template text and keeps it editable after an archive failure and retry', () => {
        const template: RecommendationTemplate = {
            id: entityId<'recommendation-template'>('protein-guide'),
            name: 'Protein guide',
            text: 'Add beans to your next lunch.',
            isArchived: false,
            createdAtUtc: utcInstant('2026-05-23T00:00:00Z'),
            modifiedAtUtc: null,
        };
        dietologistService.searchRecommendationTemplates.mockReturnValueOnce(of([template]));
        dietologistService.archiveRecommendationTemplate
            .mockReturnValueOnce(throwError(() => new Error('archive unavailable')))
            .mockReturnValueOnce(of(void 0));
        createComponent('client-1', true);
        renderPanel('write');
        const host = fixture.nativeElement as HTMLElement;
        dashboardButton(template.name).click();
        fixture.detectChanges();
        const draft = host.querySelector<HTMLTextAreaElement>('form.editor-form textarea');
        expect(draft?.value).toBe(template.text);
        expect(dietologistService.createRecommendation).not.toHaveBeenCalled();

        dashboardButton('RECOMMENDATION_TEMPLATES.ARCHIVE_SHORT').click();
        fixture.detectChanges();
        expect(host.textContent).toContain(template.name);
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('RECOMMENDATION_TEMPLATES.ARCHIVE_ERROR');
        dashboardButton('RECOMMENDATION_TEMPLATES.ARCHIVE_SHORT').click();
        fixture.detectChanges();

        expect(dietologistService.archiveRecommendationTemplate).toHaveBeenCalledTimes(2);
        expect(dietologistService.archiveRecommendationTemplate).toHaveBeenLastCalledWith(template.id);
        expect(host.textContent).toContain('RECOMMENDATION_TEMPLATES.EMPTY');
        expect(draft?.value).toBe(template.text);
        expect(draft?.disabled).toBe(false);
    });
});

describe('ClientDashboardComponent linked meals', () => {
    it('keeps a meal draft separate from the general recommendation and returns to the original discussion', async () => {
        createComponent('client-1', true);
        component['recommendationModel'].set({ text: 'General advice', templateName: '' });
        component['selectTab']('diary');
        fixture.detectChanges();
        const meal = requiredItem(component['diary']()?.meals.items, 0);
        renderPanel('write', meal.id);
        expect(component['recommendationModel']().text).toBe('');
        component['recommendationModel'].set({ text: 'Lunch advice', templateName: '' });
        renderPanel('write');
        expect(component['recommendationModel']().text).toBe('General advice');
        renderPanel('write', meal.id);
        expect(component['recommendationModel']().text).toBe('Lunch advice');
        await component['submitRecommendationAsync']();
        expect(dietologistService.createRecommendation).toHaveBeenCalledExactlyOnceWith('client-1', {
            text: 'Lunch advice',
            mealId: meal.id,
        });
        const topic = requiredItem(component['recommendations'](), 0);
        component['showTopicMeal']({ ...topic, linkedMealId: entityId<'meal'>(meal.id), linkedMealDate: calendarDate('2026-05-23') });
        expect(component['selectedMealId']()).toBe(meal.id);
        expect(component['selectedDay']()).toBe('2026-05-23');
        component['returnFromDay']();
        expect(component['tab']()).toBe('recommendations');
        expect(component['selectedTopic']()?.id).toBe(topic.id);
    });

    it('opens only shared completed meals on their current client-local day, falling back to the assigned day for older responses', () => {
        const task: ClientTask = {
            id: entityId<'client-task'>('check-lunch'),
            dietologistUserId: entityId<'user'>('diet-1'),
            clientUserId: entityId<'user'>('client-1'),
            title: 'Check lunch',
            details: null,
            mealType: 'Lunch',
            mealDate: '2026-12-30',
            linkedMealId: entityId<'meal'>('lunch'),
            canViewMeals: true,
            dueAtUtc: null,
            status: 'Completed',
            isOverdue: false,
            createdAtUtc: utcInstant('2026-12-29T00:00:00Z'),
            statusChangedAtUtc: utcInstant('2026-12-30T12:00:00Z'),
        };
        createComponent('client-1', true);
        component['openLinkedMeal']({ ...task, canViewMeals: false });
        component['openLinkedMeal']({ ...task, linkedMealId: null });
        component['openLinkedMeal']({ ...task, status: 'Open' });
        component['openLinkedMeal']({ ...task, clientUserId: entityId<'user'>('another-client') });
        expect(component['tab']()).toBe('overview');
        component['openLinkedMeal'](task);
        expect(component['tab']()).toBe('diary');
        expect(component['returnLabel']()).toBe('CLIENT_CARD.BACK_TASK');
        expect(component['selectedMealId']()).toBe(task.linkedMealId);
        expect(component['selectedDay']()).toBe(task.mealDate);
        const moved = { ...task, linkedMealDate: calendarDate('2026-12-31') };
        component['openLinkedMeal'](moved);
        expect(component['selectedDay']()).toBe(moved.linkedMealDate);
        component['returnFromDay']();
        expect(component['tab']()).toBe('tasks');
        expect(component['selectedTaskId']()).toBe(task.id);
    });
});

describe('ClientDashboardComponent task cancellation', () => {
    it('retries task cancellation without changing other task rows', () => {
        const task: ClientTask = {
            id: entityId<'client-task'>('check-lunch'),
            dietologistUserId: entityId<'user'>('diet-1'),
            clientUserId: entityId<'user'>('client-1'),
            title: 'Check lunch',
            details: 'Track protein portions',
            dueAtUtc: null,
            status: 'Open',
            isOverdue: false,
            createdAtUtc: utcInstant('2026-05-23T00:00:00Z'),
            statusChangedAtUtc: null,
        };
        const otherTask = { ...task, id: entityId<'client-task'>('check-breakfast'), title: 'Check breakfast' };
        const pending = new Subject<ClientTask>();
        dietologistService.getTasksForClient.mockReturnValueOnce(of([task, otherTask]));
        dietologistService.cancelTask.mockReturnValueOnce(pending).mockReturnValueOnce(of({ ...task, status: 'Cancelled' }));
        createComponent('client-1');
        component['cancelTask'](task);
        component['cancelTask'](task);
        expect(component['changingTaskIds']().has(task.id)).toBe(true);
        expect(dietologistService.cancelTask).toHaveBeenCalledExactlyOnceWith(task.id, task.statusChangedAtUtc);
        pending.error(new Error('temporarily unavailable'));
        expect(component['tasks']()).toEqual([task, otherTask]);
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('CLIENT_TASKS.CHANGE_ERROR');
        expect(component['changingTaskIds']().has(task.id)).toBe(false);
        component['cancelTask'](task);
        expect(component['tasks']()).toEqual([{ ...task, status: 'Cancelled' }, otherTask]);
        expect(dietologistService.cancelTask.mock.calls).toEqual([
            [task.id, null],
            [task.id, null],
        ]);
        expect(component['changingTaskIds']().size).toBe(0);
    });
});

describe('Client dashboard recommendation template requests', () => {
    it('allows independent archives but sends only one request per pending template', () => {
        const first = recommendationTemplate('first', 'After training');
        const second = recommendationTemplate('second', 'Before lunch');
        const firstAttempt = new Subject<void>();
        const secondAttempt = new Subject<void>();
        dietologistService.searchRecommendationTemplates.mockReturnValueOnce(of([first, second]));
        dietologistService.archiveRecommendationTemplate
            .mockReturnValueOnce(firstAttempt)
            .mockReturnValueOnce(secondAttempt)
            .mockReturnValueOnce(of(void 0));
        createComponent('client-1', true);
        renderPanel('write');
        const host = fixture.nativeElement as HTMLElement;
        const firstArchive = archiveButton(host, first.name);
        const secondArchive = archiveButton(host, second.name);

        firstArchive.click();
        firstArchive.click();
        fixture.detectChanges();
        expect(dietologistService.archiveRecommendationTemplate).toHaveBeenCalledExactlyOnceWith(first.id);
        expect(firstArchive.disabled).toBe(true);
        expect(secondArchive.disabled).toBe(false);
        secondArchive.click();
        fixture.detectChanges();
        expect(secondArchive.disabled).toBe(true);

        firstAttempt.error(new Error('Archive unavailable'));
        fixture.detectChanges();
        expect(firstArchive.disabled).toBe(false);
        expect(secondArchive.disabled).toBe(true);
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('RECOMMENDATION_TEMPLATES.ARCHIVE_ERROR');

        secondAttempt.next();
        secondAttempt.complete();
        fixture.detectChanges();
        expect(secondArchive.isConnected).toBe(false);
        firstArchive.click();
        fixture.detectChanges();
        expect(firstArchive.isConnected).toBe(false);
        expect(dietologistService.archiveRecommendationTemplate.mock.calls).toEqual([[first.id], [second.id], [first.id]]);
    });

    it('retains the native form after a rejected save and places the successful retry in name order', () => {
        const older = recommendationTemplate('older', 'Zinc foods');
        const created = recommendationTemplate('created', 'A balanced breakfast');
        dietologistService.searchRecommendationTemplates.mockReturnValueOnce(of([older]));
        dietologistService.createRecommendationTemplate
            .mockReturnValueOnce(throwError(() => new Error('Template unavailable')))
            .mockReturnValueOnce(of(created));
        createComponent('client-1', true);
        renderPanel('write');
        const host = fixture.nativeElement as HTMLElement;
        const draft = host.querySelector('form.editor-form textarea');
        if (!(draft instanceof HTMLTextAreaElement)) {
            throw new Error('Expected the recommendation text field');
        }
        const name = templateNameField();
        draft.value = `  ${created.text}  `;
        draft.dispatchEvent(new Event('input', { bubbles: true }));
        name.value = `  ${created.name}  `;
        name.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        const save = dashboardButton('RECOMMENDATION_TEMPLATES.SAVE');
        save.click();
        fixture.detectChanges();
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('RECOMMENDATION_TEMPLATES.SAVE_ERROR');
        expect(draft.value).toBe(`  ${created.text}  `);
        expect(name.value).toBe(`  ${created.name}  `);
        expect(host.querySelectorAll('.client-dashboard__template')).toHaveLength(1);

        save.click();
        fixture.detectChanges();
        expect(dietologistService.createRecommendationTemplate).toHaveBeenLastCalledWith({ name: created.name, text: created.text });
        expect(Array.from(host.querySelectorAll('.client-dashboard__template-name'), node => node.textContent.trim())).toEqual([
            created.name,
            older.name,
        ]);
        expect(draft.value).toBe(`  ${created.text}  `);
        expect(name.value).toBe('');
    });
});

function recommendationTemplate(key: string, name: string): RecommendationTemplate {
    return {
        id: entityId<'recommendation-template'>(key),
        name,
        text: `${name} suggested foods`,
        isArchived: false,
        createdAtUtc: utcInstant('2026-05-23T00:00:00Z'),
        modifiedAtUtc: null,
    };
}

function archiveButton(root: HTMLElement, name: string): HTMLButtonElement {
    const row = Array.from(root.querySelectorAll('.client-dashboard__template')).find(
        item => item.querySelector('.client-dashboard__template-name')?.textContent.trim() === name,
    );
    const button = row?.querySelector('button[aria-label^="RECOMMENDATION_TEMPLATES.ARCHIVE"]');
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Expected the archive button for ${name}`);
    }
    return button;
}

describe('Client dashboard recommendation template response order', () => {
    it.each(['list first', 'save first'] as const)('shows the new template once when the %s response arrives', order => {
        const older = recommendationTemplate('older', 'Zinc foods');
        const created = recommendationTemplate('created', 'A balanced breakfast');
        const initialRead = new Subject<RecommendationTemplate[]>();
        const pendingSave = new Subject<RecommendationTemplate>();
        dietologistService.searchRecommendationTemplates.mockReturnValueOnce(initialRead);
        dietologistService.createRecommendationTemplate.mockReturnValueOnce(pendingSave);
        createComponent('client-1', true);
        renderPanel('write');

        const host = fixture.nativeElement as HTMLElement;
        const draft = host.querySelector('form.editor-form textarea');
        if (!(draft instanceof HTMLTextAreaElement)) {
            throw new Error('Expected the recommendation text field');
        }
        const name = templateNameField();
        draft.value = created.text;
        draft.dispatchEvent(new Event('input', { bubbles: true }));
        name.value = created.name;
        name.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        dashboardButton('RECOMMENDATION_TEMPLATES.SAVE').click();
        expect(dietologistService.createRecommendationTemplate).toHaveBeenCalledExactlyOnceWith({
            name: created.name,
            text: created.text,
        });
        expect(initialRead.observed).toBe(true);
        expect(pendingSave.observed).toBe(true);

        const resolveRead = (): void => {
            initialRead.next([created, older]);
            initialRead.complete();
            fixture.detectChanges();
        };
        const resolveSave = (): void => {
            pendingSave.next(created);
            pendingSave.complete();
            fixture.detectChanges();
        };
        if (order === 'list first') {
            resolveRead();
            resolveSave();
        } else {
            resolveSave();
            resolveRead();
        }

        expect(Array.from(host.querySelectorAll('.client-dashboard__template-name'), item => item.textContent.trim())).toEqual([
            created.name,
            older.name,
        ]);
        expect(name.value).toBe('');
    });
});

function createOverviewScenario(): { advice: DietologistRecommendation; task: ClientTask; firstPage: ClientTask[] } {
    const createdAtUtc = utcInstant('2026-05-23T08:00:00Z');
    const advice: DietologistRecommendation = {
        id: entityId<'recommendation'>('older-reply'),
        dietologistUserId: entityId<'user'>('diet-1'),
        dietologistFirstName: null,
        dietologistLastName: null,
        text: 'Prepare lunch',
        isRead: true,
        readAtUtc: createdAtUtc,
        createdAtUtc,
        lastCommentId: entityId<'recommendation-comment'>('comment-1'),
        lastClientReplyText: 'A question',
        lastClientReplyAtUtc: createdAtUtc,
        hasUnreadReplies: true,
    };
    const task: ClientTask = {
        id: entityId<'client-task'>('urgent'),
        clientUserId: createClient().userId,
        dietologistUserId: advice.dietologistUserId,
        title: 'Take a lunch photo',
        details: null,
        dueAtUtc: null,
        createdAtUtc,
        statusChangedAtUtc: null,
        status: 'Open',
        isOverdue: false,
        recommendationId: advice.id,
    };
    const firstPage = Array.from({ length: 12 }, (_, i) => ({
        ...task,
        id: entityId<'client-task'>(String(i)),
        status: 'Cancelled' as const,
        recommendationId: null,
    }));

    return { advice, task, firstPage };
}

describe('ClientDashboardComponent independent overview and refreshed pages', () => {
    const { advice, task, firstPage } = createOverviewScenario();

    it('opens a priority task and client reply outside both first pages and pages just the linked tasks', () => {
        dietologistService.getClientProfile.mockReturnValue(of(createClient({ taskPreview: [task], latestReply: advice })));
        dietologistService.getTasksForClient
            .mockReturnValueOnce(of(firstPage))
            .mockReturnValueOnce(of(firstPage.map(item => ({ ...item, recommendationId: advice.id }))))
            .mockReturnValueOnce(of([task]));
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(of([])).mockReturnValueOnce(of([advice]));
        createComponent('client-1');
        expect(component['visibleTasks']()).toEqual([task]);
        expect(component['latestReply']()).toBe(advice);
        component['showDiscussion'](advice.id);
        fixture.detectChanges();
        expect(dietologistService.getTasksForClient).toHaveBeenLastCalledWith('client-1', 1, advice.id);
        expect(component['moreRelated']()).toBe(true);
        component['loadRelated']();
        expect(dietologistService.getTasksForClient).toHaveBeenLastCalledWith('client-1', 2, advice.id);
        expect(component['relatedTasks']()).toContain(task);
        expect(component['moreRelated']()).toBe(false);
        component['showTask'](task);
        expect(component['selectedTask']()).toBe(task);
    });

    it('replaces stale statuses, recommendations and counts after retry', () => {
        const done = { ...task, status: 'Completed' as const };
        const updated = { ...advice, hasUnreadReplies: false };
        dietologistService.getClientProfile
            .mockReturnValueOnce(of(createClient({ taskPreview: [task], latestReply: advice, openTaskCount: 1 })))
            .mockReturnValueOnce(of(createClient({ taskPreview: [done], latestReply: updated, completedTaskCount: 1 })));
        dietologistService.getTasksForClient.mockReturnValueOnce(of([task, ...firstPage])).mockReturnValueOnce(of([done]));
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(of([advice])).mockReturnValueOnce(of([updated]));
        createComponent('client-1');
        component['retry']();
        expect(component['taskCount']()).toEqual({ open: 0, done: 1 });
        expect(component['tasks']()).toEqual([done]);
        expect(component['visibleTasks']()).toEqual([done]);
        expect(component['recommendations']()).toEqual([updated]);
        expect(component['latestReply']()).toEqual(updated);
    });

    it('retries the linked discussion that failed to load outside the first page', () => {
        const recent = { ...advice, id: entityId<'recommendation'>('recent') };
        dietologistService.getRecommendationsForClient
            .mockReturnValueOnce(of([recent]))
            .mockReturnValueOnce(throwError(() => new Error('offline')))
            .mockReturnValueOnce(of([recent]))
            .mockReturnValueOnce(of([advice]));
        createComponent('client-1');
        component['showDiscussion'](advice.id);
        expect(component['sectionLoadError']()).toBeTruthy();
        expect(component['selectedTopic']()).toBeNull();
        component['retry']();
        expect(dietologistService.getRecommendationsForClient).toHaveBeenLastCalledWith('client-1', 1, advice.id);
        expect(component['sectionLoadError']()).toBeNull();
        expect(component['selectedTopic']()).toBe(advice);
        expect(component['recommendations']()).toEqual([recent, advice]);
    });

    it.each([true, false])('rechecks an accepted receipt when a new reply arrived = %s', hasNewReply => {
        const confirmed = {
            ...advice,
            hasUnreadReplies: hasNewReply,
            lastCommentId: hasNewReply ? entityId<'recommendation-comment'>('comment-2') : advice.lastCommentId,
        };
        dietologistService.getClientProfile
            .mockReturnValueOnce(of(createClient({ latestReply: advice })))
            .mockReturnValueOnce(of(createClient({ latestReply: confirmed })));
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(of([advice])).mockReturnValueOnce(of([confirmed]));
        createComponent('client-1');
        component['showDiscussion'](advice.id);
        component['markOpened']({ recommendationId: advice.id, lastCommentId: advice.lastCommentId ?? null });
        expect(dietologistService.getRecommendationsForClient).toHaveBeenLastCalledWith('client-1', 1, advice.id);
        expect(component['selectedTopic']()).toEqual(confirmed);
        expect(component['latestReply']()).toEqual(confirmed);
    });
});

describe('ClientDashboardComponent concurrent client changes', () => {
    const { advice, task, firstPage } = createOverviewScenario();

    it('uses the comment actually seen when a cached thread used to be read', () => {
        const latest = entityId<'recommendation-comment'>('just-rendered');
        const read = { ...advice, hasUnreadReplies: false };
        const confirmed = { ...read, lastCommentId: latest };
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(of([read])).mockReturnValueOnce(of([confirmed]));
        createComponent('client-1');
        component['showDiscussion'](advice.id);
        component['markOpened']({ recommendationId: advice.id, lastCommentId: latest });
        expect(markAsRead).toHaveBeenCalledWith(advice.id, latest);
        expect(component['selectedTopic']()).toEqual(confirmed);
    });

    it('keeps unread state when current server state cannot be confirmed', () => {
        dietologistService.getRecommendationsForClient
            .mockReturnValueOnce(of([advice]))
            .mockReturnValueOnce(throwError(() => new Error('gone offline')));
        createComponent('client-1');
        component['showDiscussion'](advice.id);
        component['markOpened']({ recommendationId: advice.id, lastCommentId: advice.lastCommentId ?? null });
        expect(component['selectedTopic']()?.hasUnreadReplies).toBe(true);
        expect(toastService.error).toHaveBeenCalled();
    });

    it('cancels a pending second page when a task has been completed on another device', () => {
        const pending = new Subject<ClientTask[]>();
        const done = { ...task, status: 'Completed' as const };
        dietologistService.getTasksForClient
            .mockReturnValueOnce(of([task, ...firstPage.slice(1)]))
            .mockReturnValueOnce(pending)
            .mockReturnValueOnce(of([done]));
        dietologistService.cancelTask.mockReturnValueOnce(throwError(() => ({ status: HttpStatusCode.Conflict })));
        createComponent('client-1');
        component['loadTasks'](2);
        component['cancelTask'](task);
        pending.next(firstPage);
        expect(component['tasks']()).toEqual([done]);
        expect(component['taskPage']()).toBe(1);
        expect(component['tasksBusy']()).toBe(false);
    });
});

describe('ClientDashboardComponent rendered help and discussions', () => {
    it('opens the latest recommendation from the overview, switches discussions and returns to the list', () => {
        const createdAtUtc = utcInstant('2026-05-23T08:00:00Z');
        const first: DietologistRecommendation = {
            id: entityId<'recommendation'>('protein'),
            dietologistUserId: entityId<'user'>('diet-1'),
            dietologistFirstName: 'Alex',
            dietologistLastName: null,
            text: 'Add protein at lunch',
            isRead: false,
            createdAtUtc,
            readAtUtc: null,
        };
        const second = { ...first, id: entityId<'recommendation'>('hydration'), text: 'Add water after walking' };
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(of([first, second]));
        createComponent('client-1', true);
        const host = fixture.nativeElement as HTMLElement;
        host.querySelector<HTMLButtonElement>('fd-client-latest-reply button')?.click();
        fixture.detectChanges();
        expect(getCommentPage).toHaveBeenCalledExactlyOnceWith(first.id, 1);
        expect(host.querySelectorAll('fd-recommendation-thread')).toHaveLength(1);
        expect(component['selectedTopic']()?.id).toBe(first.id);

        host.querySelectorAll<HTMLButtonElement>('button[data-item="advice"]')[1]?.click();
        fixture.detectChanges();
        expect(getCommentPage).toHaveBeenLastCalledWith(second.id, 1);
        expect(host.querySelectorAll('fd-recommendation-thread')).toHaveLength(1);
        expect(component['selectedTopic']()?.id).toBe(second.id);

        host.querySelector<HTMLButtonElement>('fd-client-advice-list .back button')?.click();
        fixture.detectChanges();
        expect(component['selectedTopic']()).toBeNull();
        expect(getCommentPage).toHaveBeenCalledTimes(2);
    });

    it('opens the client dashboard tour through the header help button', () => {
        createComponent('client-1');
        const start = vi.spyOn(TestBed.inject(FdTourService), 'start').mockReturnValue(true);
        const host = fixture.nativeElement as HTMLElement;
        host.querySelector<HTMLButtonElement>('[data-tour-id="client-dashboard-tour-help"] button')?.click();

        expect(start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'dietologist-client-dashboard' }), { force: true });
    });
});

describe('ClientDashboardComponent registered development screen', () => {
    it('keeps development actions draft-only and protects a task during native form submission', async () => {
        const response = new Subject<ClientTask>();
        dietologistService.createTask.mockReturnValueOnce(response);
        const { screen, detach } = createDevelopmentDashboard();
        renderPanel('write');
        const host = fixture.nativeElement as HTMLElement;
        expect(screen.kind).toBe('client-dashboard');
        expect(screen.isDirty?.()).toBe(false);

        screen.fillDraft?.({ type: 'recommendation', text: 'Eat a varied lunch' });
        fixture.detectChanges();
        expect(host.querySelector<HTMLTextAreaElement>('form.editor-form textarea')?.value).toBe('Eat a varied lunch');
        expect(dietologistService.createRecommendation).not.toHaveBeenCalled();
        expect(screen.isDirty?.()).toBe(true);
        screen.clearDraft?.();
        expect(screen.isDirty?.()).toBe(false);

        renderPanel('task');
        screen.fillDraft?.({ type: 'task', title: 'Log a meal', details: 'Include portions', dueDate: '' });
        fixture.detectChanges();
        expect(dietologistService.createTask).not.toHaveBeenCalled();
        dashboardButton('CLIENT_TASKS.FORM.CREATE').click();
        await vi.waitFor(() => {
            expect(dietologistService.createTask).toHaveBeenCalledExactlyOnceWith('client-1', {
                title: 'Log a meal',
                details: 'Include portions',
                dueAtUtc: null,
            });
        });
        expect(() => screen.clearDraft?.()).toThrow('A save is running.');
        expect(() => screen.fillDraft?.({ type: 'recommendation', text: 'Another recommendation' })).toThrow('Client is not ready.');
        response.error(new Error('task service unavailable'));
        await fixture.whenStable();
        expect(screen.read()).toMatchObject({ task: { title: 'Log a meal', details: 'Include portions' } });

        screen.clearDraft?.();
        expect(screen.isDirty?.()).toBe(false);
        fixture.destroy();
        expect(detach).toHaveBeenCalledOnce();
    });

    it('honors meal sharing and validates the current timezone and calendar order before requesting a period', async () => {
        dietologistService.getClientProfile.mockReturnValueOnce(
            of(
                createClient({
                    userId: entityId<'user'>('client-1'),
                    permissions: { ...createClient().permissions, shareMeals: false, shareStatistics: true },
                }),
            ),
        );
        const { screen } = createDevelopmentDashboard(false);
        expect(screen.read()).toMatchObject({ meals: { available: false, permissionGranted: false, items: [] } });
        const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
        const dates = { dateFrom: '2026-05-16', dateTo: '2026-05-22' };

        expect(() => screen.setFilters?.({ ...dates, timeZone: '' })).toThrow('Use the current browser timezone');
        expect(() => screen.setFilters?.({ dateFrom: dates.dateTo, dateTo: dates.dateFrom, timeZone })).toThrow('ordered calendar range');
        expect(dietologistService.getClientDashboard).toHaveBeenCalledTimes(1);

        screen.setFilters?.({ ...dates, timeZone });
        await fixture.whenStable();
        expect(getLastDashboardPeriod()).toMatchObject({
            dateFrom: new Date(SELECTED_YEAR, MAY_MONTH_INDEX, PERIOD_START_DAY),
            dateTo: new Date(SELECTED_YEAR, MAY_MONTH_INDEX, SELECTED_DAY),
        });
        expect(screen.read()).toMatchObject({ ...dates, meals: { available: false, permissionGranted: false, items: [] } });
    });
});

describe('ClientDashboardComponent development period and due date', () => {
    it('keeps development period changes free of dashboard requests while loading or sharing only a profile', async () => {
        const client = createClient({ permissions: { ...createClient().permissions, shareMeals: false } });
        const directory = new Subject<ClientSummary>();
        dietologistService.getClientProfile.mockReturnValueOnce(directory);
        const { screen } = createDevelopmentDashboard(false);
        const host = fixture.nativeElement as HTMLElement;
        const noMeals = { available: false, permissionGranted: false, items: [] };
        const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
        const pendingPeriod = { dateFrom: '2026-05-16', dateTo: '2026-05-22' };

        expect(screen.read()).toMatchObject({ clientId: null, permissions: null, loading: true, meals: noMeals });
        screen.setFilters?.({ ...pendingPeriod, timeZone });
        expect(screen.read()).toMatchObject({ ...pendingPeriod, loading: true, meals: noMeals });
        expect(dietologistService.getClientDashboard).not.toHaveBeenCalled();

        directory.next(client);
        directory.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(component['client']()?.email).toBe(client.email);
        expect(host.textContent).toContain('Alex Ivanov');
        expect(screen.read()).toMatchObject({
            ...pendingPeriod,
            clientId: client.userId,
            permissions: client.permissions,
            loading: false,
            meals: noMeals,
        });

        const nextPeriod = { dateFrom: '2026-05-23', dateTo: '2026-05-29' };
        screen.setFilters?.({ ...nextPeriod, timeZone });
        await fixture.whenStable();
        expect(screen.read()).toMatchObject({ ...nextPeriod, loading: false, meals: noMeals });
        expect(dietologistService.getClientDashboard).not.toHaveBeenCalled();
    });

    it('validates the registered task due day and only submits it through the rendered form', async () => {
        dietologistService.createTask.mockReturnValueOnce(new Subject<ClientTask>());
        const { screen } = createDevelopmentDashboard();
        renderPanel('task');
        const draft = { type: 'task', title: 'Plan dinner', details: 'Include vegetables', dueDate: '2026-10-25' };

        expect(() => screen.fillDraft?.({ ...draft, dueDate: '2026-02-30' })).toThrow('Expected a valid calendar date');
        expect(screen.isDirty?.()).toBe(false);
        screen.fillDraft?.(draft);
        fixture.detectChanges();
        expect(screen.read()).toMatchObject({ task: { title: draft.title, details: draft.details, dueDate: draft.dueDate } });
        expect(dietologistService.createTask).not.toHaveBeenCalled();

        dashboardButton('CLIENT_TASKS.FORM.CREATE').click();
        await vi.waitFor(() => {
            expect(dietologistService.createTask).toHaveBeenCalledExactlyOnceWith('client-1', {
                title: draft.title,
                details: draft.details,
                dueDate: '2026-10-25',
            });
        });
    });
});

describe('ClientDashboardComponent pending template draft ownership', () => {
    it('keeps the draft during a native template selection before repaint and unlocks it after failure', () => {
        const pending = new Subject<RecommendationTemplate>();
        const saved = recommendationTemplate('saved', 'Existing template');
        dietologistService.searchRecommendationTemplates.mockReturnValueOnce(of([saved]));
        dietologistService.createRecommendationTemplate.mockReturnValueOnce(pending);
        const { screen } = createDevelopmentDashboard();
        renderPanel('write');
        const draft = { name: 'Protein guide', text: 'Add beans to your next lunch.' };
        screen.fillDraft?.({ type: 'recommendation', text: draft.text });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const text = host.querySelector<HTMLTextAreaElement>('form.editor-form textarea');
        const name = templateNameField();
        name.value = draft.name;
        name.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        const selectTemplate = dashboardButton(saved.name);

        dashboardButton('RECOMMENDATION_TEMPLATES.SAVE').click();
        expect(selectTemplate.disabled).toBe(false);
        selectTemplate.click();
        fixture.detectChanges();

        expect(dietologistService.createRecommendationTemplate).toHaveBeenCalledExactlyOnceWith(draft);
        expect(selectTemplate.disabled).toBe(true);
        expect(text?.value).toBe(draft.text);

        pending.error(new Error('Template save unavailable'));
        fixture.detectChanges();
        expect(selectTemplate.disabled).toBe(false);
        selectTemplate.click();
        fixture.detectChanges();
        expect(text?.value).toBe(saved.text);
    });

    it.each(['clear', 'replace'] as const)('rejects a development %s while the native template save is pending', attempt => {
        const pending = new Subject<RecommendationTemplate>();
        dietologistService.createRecommendationTemplate.mockReturnValueOnce(pending);
        const { screen } = createDevelopmentDashboard();
        renderPanel('write');
        const draft = { name: 'Protein guide', text: 'Add beans to your next lunch.' };
        screen.fillDraft?.({ type: 'recommendation', text: draft.text });
        fixture.detectChanges();
        const name = templateNameField();
        name.value = draft.name;
        name.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        dashboardButton('RECOMMENDATION_TEMPLATES.SAVE').click();
        fixture.detectChanges();

        expect(dietologistService.createRecommendationTemplate).toHaveBeenCalledExactlyOnceWith(draft);
        expect(name.disabled).toBe(true);
        const mutate =
            attempt === 'clear'
                ? (): void => {
                      screen.clearDraft?.();
                  }
                : (): void => {
                      screen.fillDraft?.({ type: 'recommendation', text: 'A different draft' });
                  };
        expect(mutate).toThrow(attempt === 'clear' ? 'A save is running.' : 'Client is not ready.');

        pending.error(new Error('Template save unavailable'));
        fixture.detectChanges();

        expect(name.disabled).toBe(false);
        expect(name.value).toBe(draft.name);
        expect(screen.read()).toMatchObject({ recommendation: { text: draft.text } });
    });
});

describe('ClientDashboardComponent rendered template validation', () => {
    it('focuses the required template name without sending or deleting the recommendation draft', () => {
        const { screen } = createDevelopmentDashboard();
        renderPanel('write');
        const text = 'Choose a high-fibre snack';
        screen.fillDraft?.({ type: 'recommendation', text });
        fixture.detectChanges();

        dashboardButton('RECOMMENDATION_TEMPLATES.SAVE').click();
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('form.editor-form')?.textContent).toContain('FORM_ERRORS.REQUIRED');
        expect(document.activeElement).toBe(templateNameField());
        expect(screen.read()).toMatchObject({ recommendation: { text, templateName: '' } });
        expect(dietologistService.createRecommendationTemplate).not.toHaveBeenCalled();
        expect(dietologistService.createRecommendation).not.toHaveBeenCalled();
    });
});

describe('ClientDashboardComponent shared profile', () => {
    it.each([
        { gender: 'F', shareProfile: true },
        { gender: 'Female', shareProfile: true },
        { gender: 'Female', shareProfile: false },
    ])('shows the localized profile for $gender with sharing set to $shareProfile', ({ gender, shareProfile }) => {
        dietologistService.getClientProfile.mockReturnValueOnce(
            of(createClient({ gender, permissions: { ...createClient().permissions, shareProfile } })),
        );
        createComponent('client-1', false, 'ru');
        renderPanel('more');

        const host = fixture.nativeElement as HTMLElement;
        const profileValues = ['180 см', 'Женский', 'Умеренная'];
        expect(host.querySelector('.client-title')?.textContent.trim()).toBe('Alex Ivanov');
        expect(component['profileChips']()).toEqual(shareProfile ? profileValues : []);
        expect(component['profileDetails']().map(item => item.value)).toEqual(
            shareProfile ? ['client@example.com', ...profileValues, '-'] : [],
        );
    });
});

describe('ClientDashboardComponent private client dashboard', () => {
    it('shows the unnamed client safely and denies a recommendation draft without a sharing permission', () => {
        dietologistService.getClientProfile.mockReturnValueOnce(
            of(
                createClient({
                    firstName: null,
                    lastName: null,
                    email: null,
                    permissions: { ...createClient().permissions, shareMeals: false, shareProfile: false },
                }),
            ),
        );
        const { screen } = createDevelopmentDashboard(false);
        renderPanel('write');
        const host = fixture.nativeElement as HTMLElement;

        expect(host.textContent).toContain('ATTENTION.UNNAMED_CLIENT');
        const form = host.querySelector('form.editor-form');
        expect(form?.querySelector('p.fd-ui-caption:not([hidden])')?.textContent).toContain(
            'DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.PERMISSIONS_REQUIRED',
        );
        expect(form?.querySelector('button[type="submit"]')?.matches(':disabled')).toBe(true);
        expect(host.querySelector('fd-client-nutrition-period')).toBeNull();
        expect(dietologistService.getClientDashboard).not.toHaveBeenCalled();
        expect(() => screen.fillDraft?.({ type: 'recommendation', text: 'Should remain private' })).toThrow(
            'Client permissions do not allow recommendations.',
        );
        expect(screen.isDirty?.()).toBe(false);
    });
});

describe('ClientDashboardComponent shared diary details', () => {
    it.each([
        { shareMeals: true, shareFasting: true },
        { shareMeals: true, shareFasting: false },
        { shareMeals: false, shareFasting: true },
    ])('applies meal and fasting permissions independently ($shareMeals, $shareFasting)', ({ shareMeals, shareFasting }) => {
        const recipeName = 'Garden soup';
        const meal = nutritionMealFixture({
            items: [{ id: 'recipe-item', mealId: 'meal-1', amount: 2, recipeId: 'shared-recipe', recipeName }],
        });
        const checkInAtUtc = '2026-10-28T10:00:00Z';
        const sharedFasting = fastingSessionFromSdk({
            id: 'shared-fast',
            startedAtUtc: '2026-10-28T06:00:00Z',
            initialPlannedDurationHours: 16,
            addedDurationHours: 0,
            durationRevision: 0,
            plannedDurationHours: 16,
            protocol: 'Fast16Eat8',
            planType: 'Intermittent',
            occurrenceKind: 'FastingWindow',
            isCompleted: false,
            status: 'Active',
            symptoms: [],
            checkIns: [],
            checkInAtUtc,
            hungerLevel: 6,
            moodLevel: 3,
        });
        dietologistService.getClientProfile.mockReturnValueOnce(
            of(createClient({ permissions: { ...createClient().permissions, shareMeals, shareFasting } })),
        );
        dietologistService.getClientDashboard.mockReturnValue(
            of(nutritionSnapshotFixture([meal], { currentFastingSession: sharedFasting })),
        );
        createComponent('client-1');
        const host = fixture.nativeElement as HTMLElement;
        expect(component['fastingSummary']()?.checkInSummary ?? null).toBe(shareFasting ? '6 / - / 3' : null);
        component['selectTab']('diary');
        fixture.detectChanges();
        const items = host.querySelector('fd-client-dashboard-meals-card article .client-dashboard__row-text');
        expect(items?.textContent.trim() ?? null).toBe(shareMeals ? recipeName : null);
        if (shareMeals) {
            component['selectedMealId'].set(meal.id);
            fixture.detectChanges();
            expect(host.querySelector('fd-client-diary-meal-detail .ingredient')?.textContent).toContain('2 QUICK_MEAL.SERVINGS_OTHER');
        }
    });
});

describe('ClientDashboardComponent disconnect', () => {
    it('closes the pending confirmation when the dashboard is destroyed and ignores late approval', () => {
        const confirm = new Subject<boolean>();
        const close = vi.fn();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => confirm, close });
        createComponent('client-1', true);

        component['disconnectClient']();
        expect(confirm.observed).toBe(true);
        fixture.destroy();
        expect(close).toHaveBeenCalledOnce();
        expect(confirm.observed).toBe(false);

        confirm.next(true);
        expect(dietologistService.disconnectClient).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
    });

    it('keeps the dashboard after a confirmed disconnect fails and exits only after a successful retry', () => {
        const confirm = new Subject<boolean>();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => confirm, close: vi.fn() });
        dietologistService.disconnectClient.mockReturnValueOnce(throwError(() => new Error('Disconnect unavailable')));
        createComponent('client-1', true);
        const disconnect = (): void => {
            component['disconnectClient']();
        };

        disconnect();
        expect(dietologistService.disconnectClient).not.toHaveBeenCalled();
        confirm.next(true);
        confirm.complete();
        fixture.detectChanges();

        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('DIETOLOGIST.CLIENT_DASHBOARD.DISCONNECT_ERROR');
        expect(router.navigate).not.toHaveBeenCalled();
        expect(component['client']()?.userId).toBe('client-1');
        disconnect();
        fixture.detectChanges();

        expect(dietologistService.disconnectClient).toHaveBeenCalledTimes(2);
        expect(dietologistService.disconnectClient).toHaveBeenLastCalledWith('client-1', 'invitation-1');
        expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['/dietologist']);
    });
});

function templateNameField(): HTMLInputElement {
    const host = fixture.nativeElement as HTMLElement;
    const input = host.querySelector<HTMLInputElement>('form.editor-form input');
    if (input === null) {
        throw new Error('Recommendation template name input is missing');
    }
    return input;
}

function createDevelopmentDashboard(fullAccess = true): { screen: DevelopmentScreen; detach: ReturnType<typeof vi.fn> } {
    const detach = vi.fn();
    const attach = vi.fn<(screen: DevelopmentScreen) => () => void>().mockReturnValue(detach);
    TestBed.configureTestingModule({ providers: [{ provide: DEVELOPMENT_SCREENS, useValue: { attach } }] });
    createComponent('client-1', fullAccess);
    expect(attach).toHaveBeenCalledOnce();
    return { screen: requiredItem(attach.mock.calls, 0)[0], detach };
}

// Render the production editor template inside the fixture while leaving confirmation dialogs independently controlled.
function renderPanel(panel: 'write' | 'task' | 'period' | 'more', mealId?: string): void {
    component['closeEditor']();
    dialogService.open.mockImplementationOnce((template: TemplateRef<unknown>) => {
        const anchor = fixture.debugElement.queryAllNodes(node => node.references['editor'] !== undefined)[0];
        if (anchor === undefined) {
            throw new Error('Missing editor template');
        }
        const embedded = anchor.injector.get(ViewContainerRef).createEmbeddedView(template, {});
        const closed = new Subject<void>();
        return {
            afterClosed: (): Observable<void> => closed,
            close: (): void => {
                embedded.destroy();
                closed.next();
                closed.complete();
            },
        };
    });
    component['openPanel'](panel, mealId);
    fixture.detectChanges();
}

function dashboardButton(label: string): HTMLButtonElement {
    if (label.startsWith('DIETOLOGIST.CLIENT_DASHBOARD.DATE_FILTER.')) {
        renderPanel('period');
    }
    const host = fixture.nativeElement as HTMLElement;
    const button = Array.from(host.querySelectorAll('button')).find(candidate => candidate.textContent.trim() === label);
    if (button === undefined) {
        throw new Error(`Dashboard button "${label}" was not found`);
    }
    return button;
}

function remainingMealsButton(host: HTMLElement): HTMLButtonElement {
    const button = host.querySelector('fd-client-dashboard-meals-card .load-more button');
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error('Expected remaining meals action');
    }
    return button;
}

describe('ClientDashboardComponent linked meal paging', () => {
    it('finds the linked meal on a later page and stops as soon as it is visible', async () => {
        const { initial, next } = await prepareMealPagingAsync();
        dietologistService.getClientDashboard.mockReturnValueOnce(of(initial)).mockReturnValueOnce(of(next(['meal-2'])));
        component['openDay'](component['selectedDay'](), 'meal-2', 'recommendations');
        fixture.detectChanges();
        expect(dietologistService.getClientDashboard).toHaveBeenCalledTimes(2);
        expect(dietologistService.getClientDashboard).toHaveBeenLastCalledWith('client-1', expect.objectContaining({ page: 2 }));
        expect(component['diary']()?.meals.items.map(meal => meal.id)).toEqual(['meal-1', 'meal-2']);
        expect(component['loadingMoreMeals']()).toBe(false);
    });
});

describe('ClientDashboardComponent remaining meals', () => {
    it('loads the next diary page once and preserves the period and daily statistics', async () => {
        const { initial, next } = await prepareMealPagingAsync();
        const period = component['dashboard']();
        const pending = new Subject<DietologistDashboardSnapshot>();
        dietologistService.getClientDashboard.mockReturnValueOnce(pending);
        const host = fixture.nativeElement as HTMLElement;
        const button = remainingMealsButton(host);
        button.click();
        button.click();
        fixture.detectChanges();

        expect(dietologistService.getClientDashboard).toHaveBeenCalledOnce();
        expect(dietologistService.getClientDashboard).toHaveBeenCalledWith(
            'client-1',
            expect.objectContaining({ page: 2, pageSize: DIARY_PAGE_SIZE }),
        );
        expect(button.disabled).toBe(true);
        expect(component['diary']()?.meals.items).toEqual(initial.meals.items);
        pending.next(next(['meal-2', 'meal-3']));
        pending.complete();
        await vi.waitFor(() => {
            expect(component['diary']()?.meals.items).toHaveLength(PAGED_MEAL_TOTAL);
        });
        fixture.detectChanges();
        expect(component['diary']()?.meals.items.map(meal => meal.id)).toEqual(['meal-1', 'meal-2', 'meal-3']);
        expect(component['diary']()?.statistics).toEqual(initial.statistics);
        expect(component['dashboard']()).toEqual(period);
        expect(host.querySelectorAll('fd-client-dashboard-meals-card article')).toHaveLength(PAGED_MEAL_TOTAL);
        expect(host.querySelector('.load-more button')).toBeNull();
    });

    it('keeps loaded rows after a failure and retries the same next page', async () => {
        const { initial, next } = await prepareMealPagingAsync();
        dietologistService.getClientDashboard
            .mockReturnValueOnce(throwError(() => new Error('Connection failed')))
            .mockReturnValueOnce(of(next(['meal-2', 'meal-3'])));

        component['loadMoreMeals']();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect((fixture.nativeElement as HTMLElement).querySelector('fd-client-dashboard-meals-card [role="alert"]')).toBeInstanceOf(
                HTMLElement,
            );
        });
        expect(component['diary']()).toEqual(initial);
        component['loadMoreMeals']();
        await vi.waitFor(() => {
            expect(component['diary']()?.meals.items).toHaveLength(PAGED_MEAL_TOTAL);
        });
        const calls = dietologistService.getClientDashboard.mock.calls as Array<Parameters<DietologistFacade['getClientDashboard']>>;
        expect(calls.filter(([, query]) => query.pageSize === DIARY_PAGE_SIZE).map(([, query]) => query.page)).toEqual([2, 2]);
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-client-dashboard-meals-card [role="alert"]')).toBeNull();
    });

    it.each(['revision', 'total', 'overlap'])(
        'reloads from page one on a %s conflict without merging different diary versions',
        async conflict => {
            const { next } = await prepareMealPagingAsync();
            const second = next([conflict === 'overlap' ? 'meal-1' : 'stale-meal']);
            if (conflict === 'revision') {
                second.meals.revision = 'changed';
            }
            if (conflict === 'total') {
                second.meals.total += 1;
            }
            const fresh = next(['updated-meal']);
            fresh.meals.revision = 'updated';
            dietologistService.getClientDashboard.mockReturnValueOnce(of(second)).mockReturnValue(of(fresh));
            component['loadMoreMeals']();
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(component['diary']()?.meals.items.map(item => item.id)).toEqual(['updated-meal']);
            });
            expect(dietologistService.getClientDashboard).toHaveBeenCalledWith(
                'client-1',
                expect.objectContaining({ page: 1, pageSize: DIARY_PAGE_SIZE }),
            );
            expect(component['diary']()?.meals.revision).toBe('updated');
        },
    );
});

describe('ClientDashboardComponent applied period ownership', () => {
    const currentDay = 23;
    const firstDayOfNextWeek = 24;
    const lastDayOfNextWeek = 30;
    const midday = 12;
    const clock = new Date(SELECTED_YEAR, MAY_MONTH_INDEX, currentDay, midday);
    const draft = { dateFrom: '2026-05-05', dateTo: '2026-05-08' };

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(clock);
    });
    afterEach(() => vi.useRealTimers());

    it('continues paging the selected client day until the draft period is submitted', async () => {
        const { next, applied } = await prepareMealPagingAsync();
        component['dateFilterModel'].set(draft);
        fixture.detectChanges();
        expect(dietologistService.getClientDashboard).not.toHaveBeenCalled();
        dietologistService.getClientDashboard.mockReturnValueOnce(of(next(['meal-2', 'meal-3'])));
        component['loadMoreMeals']();
        await vi.waitFor(() => {
            expect(component['diary']()?.meals.items).toHaveLength(PAGED_MEAL_TOTAL);
        });
        expect(applied.dateFrom).toEqual(applied.dateTo);
        expect(dietologistService.getClientDashboard).toHaveBeenCalledWith('client-1', expect.objectContaining({ ...applied, page: 2 }));
        dietologistService.getClientDashboard.mockReturnValue(of(next(['new-period-meal'])));
        component['applyDateFilter']();
        fixture.detectChanges();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(component['diary']()?.meals.items.map(item => item.id)).toEqual(['new-period-meal']);
        });
        expect(dietologistService.getClientDashboard).toHaveBeenCalledWith(
            'client-1',
            expect.objectContaining({
                dateFrom: new Date('2026-05-05T00:00:00'),
                dateTo: new Date('2026-05-08T00:00:00'),
                page: 1,
            }),
        );
    });

    it('moves the applied week forward when the date fields contain an unsubmitted draft', async () => {
        createComponent('client-1');
        component['dateFilterModel'].set(draft);
        fixture.detectChanges();
        expect(dietologistService.getClientDashboard).toHaveBeenCalledTimes(1);
        component['showNextPeriod']();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(getLastDashboardPeriod()).toMatchObject({
            dateFrom: new Date(SELECTED_YEAR, MAY_MONTH_INDEX, firstDayOfNextWeek),
            dateTo: new Date(SELECTED_YEAR, MAY_MONTH_INDEX, lastDayOfNextWeek),
            page: 1,
        });
    });
});

describe('ClientDashboardComponent calendar period navigation', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
    afterEach(() => vi.useRealTimers());

    it('shifts inclusive periods by calendar days across the spring clock change', async () => {
        const march = 2;
        const firstDayOfCurrentWeek = 2;
        const lastDayOfCurrentWeek = 8;
        const firstDayOfNextWeek = 9;
        const lastDayOfNextWeek = 15;
        const midday = 12;
        vi.setSystemTime(new Date(SELECTED_YEAR, march, lastDayOfCurrentWeek, midday));
        createComponent('client-1');
        const original = {
            dateFrom: new Date(SELECTED_YEAR, march, firstDayOfCurrentWeek),
            dateTo: new Date(SELECTED_YEAR, march, lastDayOfCurrentWeek),
            page: 1,
        };
        expect(getLastDashboardPeriod()).toMatchObject(original);

        dashboardButton('DIETOLOGIST.CLIENT_DASHBOARD.DATE_FILTER.NEXT_PERIOD').click();
        await fixture.whenStable();
        expect(getLastDashboardPeriod()).toMatchObject({
            dateFrom: new Date(SELECTED_YEAR, march, firstDayOfNextWeek),
            dateTo: new Date(SELECTED_YEAR, march, lastDayOfNextWeek),
            page: 1,
        });

        dashboardButton('DIETOLOGIST.CLIENT_DASHBOARD.DATE_FILTER.PREVIOUS_PERIOD').click();
        await fixture.whenStable();
        expect(getLastDashboardPeriod()).toMatchObject(original);
    });
});

describe('ClientDashboardComponent meal page transitions', () => {
    it.each(['success', 'failure'])('ignores late page %s after changing the period', async outcome => {
        const { next } = await prepareMealPagingAsync();
        const pending = new Subject<DietologistDashboardSnapshot>();
        dietologistService.getClientDashboard.mockReturnValueOnce(pending).mockReturnValue(of(next(['new-period-meal'])));
        component['loadMoreMeals']();
        expect(pending.observed).toBe(true);
        component['showPreviousPeriod']();
        fixture.detectChanges();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(pending.observed).toBe(false);
            expect(requiredItem(component['diary']()?.meals.items, 0).id).toBe('new-period-meal');
        });
        if (outcome === 'success') {
            pending.next(next(['old-period-meal']));
            pending.complete();
        } else {
            pending.error(new Error('Late failure'));
        }
        expect(component['diary']()?.meals.items.map(meal => meal.id)).toEqual(['new-period-meal']);
        dietologistService.getClientDashboard.mockReturnValueOnce(of(next(['new-period-second-meal'])));
        component['loadMoreMeals']();
        expect(dietologistService.getClientDashboard).toHaveBeenLastCalledWith('client-1', expect.objectContaining({ page: 2 }));
        await vi.waitFor(() => {
            expect(component['diary']()?.meals.items.map(meal => meal.id)).toEqual(['new-period-meal', 'new-period-second-meal']);
        });
    });

    it('cancels a pending diary page cleanly when leaving the dashboard', async () => {
        await prepareMealPagingAsync();
        const pending = new Subject<DietologistDashboardSnapshot>();
        dietologistService.getClientDashboard.mockReturnValueOnce(pending);
        component['loadMoreMeals']();
        expect(pending.observed).toBe(true);
        fixture.destroy();
        expect(pending.observed).toBe(false);
    });

    it('retains the diary on a same-day refresh and hides it when the requested day changes', async () => {
        await prepareMealPagingAsync();
        const host = fixture.nativeElement as HTMLElement;
        const row = 'fd-client-dashboard-meals-card article';
        const before = host.querySelector(row);
        expect(before).not.toBeNull();
        const pending = new Subject<DietologistDashboardSnapshot>();
        dietologistService.getClientDashboard.mockReturnValue(pending);
        component['openDay'](component['selectedDay']());
        fixture.detectChanges();
        expect(host.querySelector(row)).toBe(before);
        expect(host.querySelectorAll('fd-client-dashboard-meals-card fd-ui-loader')).toHaveLength(1);
        component['openDay'](component['selectedDateFrom']());
        fixture.detectChanges();
        expect(host.querySelector(row)).toBeNull();
        expect(host.querySelector('fd-client-dashboard-meals-card fd-page-skeleton')).not.toBeNull();
        pending.complete();
    });

    it('hides diary rows and refuses new page requests after meal sharing is disabled', async () => {
        await prepareMealPagingAsync();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('fd-client-dashboard-meals-card article')).toHaveLength(1);
        component['client'].update(client =>
            client === null ? null : { ...client, permissions: { ...client.permissions, shareMeals: false } },
        );
        fixture.detectChanges();
        expect(host.querySelectorAll('fd-client-dashboard-meals-card article')).toHaveLength(0);
        expect(component['tab']()).toBe('overview');
        expect(component['tabs']().map(item => item.value)).toEqual(['overview', 'tasks', 'recommendations']);
        dietologistService.getClientDashboard.mockClear();
        component['loadMoreMeals']();
        component['selectTab']('tasks');
        component['selectTab']('diary');
        component['openDay']('2026-01-01');
        expect(component['tab']()).toBe('tasks');
        expect(dietologistService.getClientDashboard).not.toHaveBeenCalled();
    });
});

async function prepareMealPagingAsync(): Promise<{
    initial: DietologistDashboardSnapshot;
    applied: { dateFrom: Date; dateTo?: Date };
    next: (ids: string[]) => DietologistDashboardSnapshot;
}> {
    createComponent('client-1', true);
    const meal: Meal = nutritionMealFixture({ id: 'meal-1', date: '2026-05-23T12:30:00Z', mealType: 'Lunch' });
    const next = (ids: string[]): DietologistDashboardSnapshot => ({
        ...nutritionSnapshotFixture(),
        meals: {
            revision: 'day-version-1',
            items: ids.map(id => ({ ...meal, id: entityId<'meal'>(id) })),
            total: PAGED_MEAL_TOTAL,
        },
    });
    const initial = next(['meal-1']);
    dietologistService.getClientDashboard.mockReturnValueOnce(of(initial));
    component['selectTab']('diary');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const applied = getLastDashboardPeriod();
    if (applied === undefined) {
        throw new Error('Expected the initial diary request');
    }
    expect(component['diary']()?.meals).toEqual(initial.meals);
    dietologistService.getClientDashboard.mockClear();
    return { initial, next, applied };
}

describe('ClientDashboardComponent period refresh cancellation', () => {
    it('leaves the dashboard cleanly while a selected period is loading', async () => {
        createComponent('client-1');
        expect(component['dashboard']()).not.toBeNull();
        const pending = new Subject<DietologistDashboardSnapshot>();
        dietologistService.getClientDashboard.mockReturnValueOnce(pending);
        component['dateFilterModel'].set({ dateFrom: '2026-05-22', dateTo: '2026-05-22' });

        const refreshing = component['applyDateFilterAsync']();
        fixture.detectChanges();
        expect(component['detailsLoading']()).toBe(true);
        expect(pending.observed).toBe(true);
        expect(component['dashboard']()).toBeNull();
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-client-dashboard-summary-card fd-page-skeleton')).not.toBeNull();

        fixture.destroy();

        await expect(refreshing).resolves.toBeUndefined();
        expect(pending.observed).toBe(false);
    });
});

describe('ClientDashboardComponent recommendation links', () => {
    const advice: DietologistRecommendation = {
        id: entityId<'recommendation'>('lunch'),
        dietologistUserId: entityId<'user'>('diet-1'),
        dietologistFirstName: 'Alex',
        dietologistLastName: null,
        text: 'Try a different lunch',
        isRead: false,
        createdAtUtc: utcInstant('2026-05-23T08:00:00Z'),
        readAtUtc: null,
        canComment: true,
    };

    it('links a task only to an active recommendation and clears the selection after creation', async () => {
        const archived = { ...advice, id: entityId<'recommendation'>('archived'), canComment: false };
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(of([advice, archived]));
        dietologistService.createTask.mockReturnValueOnce(of({ id: 'linked-task' }));
        createComponent('client-1', true);
        renderPanel('task');
        const host = fixture.nativeElement as HTMLElement;
        const taskForm = host.querySelector('form.editor-form');
        expect(taskForm?.textContent).toContain('RECOMMENDATIONS.PLAN.NO_LINK');
        expect(component['linkOptions']().map(item => item.value)).toEqual([null, advice.id]);
        component['taskModel'].set({ title: 'Log lunch', details: '', dueDate: '' });
        component['taskLink']().value.set(advice.id);
        fixture.detectChanges();
        expect(taskForm?.textContent).toContain(advice.text);
        await component['submitTaskAsync']();
        expect(dietologistService.createTask).toHaveBeenCalledWith('client-1', {
            title: 'Log lunch',
            details: null,
            dueAtUtc: null,
            recommendationId: advice.id,
        });
        expect(component['taskLink']().value()).toBeNull();
    });

    it('preserves the link after a failed request and blocks a stale selection', async () => {
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(of([advice]));
        dietologistService.createTask.mockReturnValueOnce(throwError(() => new Error('unavailable')));
        createComponent('client-1', true);
        component['taskModel'].set({ title: 'Log lunch', details: '', dueDate: '' });
        component['taskLink']().value.set(advice.id);
        await component['submitTaskAsync']();
        expect(component['taskLink']().value()).toBe(advice.id);
        component['recommendations'].set([]);
        await component['submitTaskAsync']();
        expect(dietologistService.createTask).toHaveBeenCalledOnce();
    });
});

describe('ClientDashboardComponent task deadlines', () => {
    it.each(['   ', '\t\n', '\u00A0'])('rejects a whitespace-only task title %j without a request', async title => {
        createComponent('client-1');
        renderPanel('task');
        component['taskModel'].set({ title, details: 'Keep my draft', dueDate: '' });
        fixture.detectChanges();

        await component['submitTaskAsync']();
        fixture.detectChanges();

        expect(component['taskForm'].title().errors()).toContainEqual(expect.objectContaining({ kind: 'required' }));
        expect(component['taskForm'].title().touched()).toBe(true);
        expect(dietologistService.createTask).not.toHaveBeenCalled();
        expect(component['taskModel']()).toEqual({ title, details: 'Keep my draft', dueDate: '' });
        const taskButton = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(button =>
            button.textContent.includes('CLIENT_TASKS.FORM.CREATE'),
        );
        expect(taskButton?.disabled).toBe(false);
    });

    it.each(['2026-10-02', '2026-03-29', '2026-10-25'])(
        'sends the selected calendar date without the dietitian time zone: %s',
        async dueDate => {
            createComponent('client-1');
            dietologistService.createTask.mockReturnValue(of({ id: 'task-1' }));
            component['taskModel'].set({ title: 'Daily task', details: '', dueDate });

            await component['submitTaskAsync']();

            expect(dietologistService.createTask).toHaveBeenCalledWith('client-1', {
                title: 'Daily task',
                details: null,
                dueDate,
            });
        },
    );

    it('requires a client day for a diary task and clears the photo requirement after saving', async () => {
        createComponent('client-1');
        dietologistService.createTask.mockReturnValue(of({ id: 'task-1' }));
        component['taskModel'].set({ title: 'Lunch', details: '', dueDate: '' });
        component['mealRequirement']().value.set({ type: 'LUNCH', photo: true });
        await component['submitTaskAsync']();
        expect(dietologistService.createTask).not.toHaveBeenCalled();
        component['taskForm'].dueDate().value.set('2026-12-30');
        await component['submitTaskAsync']();
        expect(dietologistService.createTask).toHaveBeenCalledWith('client-1', {
            title: 'Lunch',
            details: null,
            dueDate: '2026-12-30',
            mealType: 'LUNCH',
            requiresPhoto: true,
        });
        expect(component['mealRequirement']().value()).toEqual({ type: null, photo: false });
    });

    it('preserves an optional absent deadline', async () => {
        createComponent('client-1');
        dietologistService.createTask.mockReturnValue(of({ id: 'task-1' }));
        component['taskModel'].set({ title: 'Anytime task', details: '', dueDate: '' });

        await component['submitTaskAsync']();

        expect(dietologistService.createTask).toHaveBeenCalledWith('client-1', {
            title: 'Anytime task',
            details: null,
            dueAtUtc: null,
        });
    });
});

describe('ClientDashboardComponent initial dashboard races', () => {
    it.each(['success', 'error'])('keeps the selected period after stale initial %s', async outcome => {
        const { initialRequest, periodRequest, latestSnapshot, reload } = createPendingInitialDashboardRequests();
        periodRequest.next(latestSnapshot);
        periodRequest.complete();
        await reload;

        if (outcome === 'error') {
            initialRequest.error(new Error('stale initial failure'));
        } else {
            initialRequest.next(createDashboardSnapshot());
            initialRequest.complete();
        }

        expect(component['dashboard']()?.date).toBe(latestSnapshot.date);
        expect(component['detailsLoading']()).toBe(false);
        expect(component['sectionLoadError']()).toBeNull();
        expect(component['goals']()?.dailyCalorieTarget).toBe(EXPECTED_DAILY_CALORIE_TARGET);
    });

    it('keeps the current period loading when the initial request finishes first', async () => {
        const { initialRequest, periodRequest, latestSnapshot, reload } = createPendingInitialDashboardRequests();
        initialRequest.next(createDashboardSnapshot());
        initialRequest.complete();

        expect(component['dashboard']()).toBeNull();
        expect(component['detailsLoading']()).toBe(true);

        periodRequest.next(latestSnapshot);
        periodRequest.complete();
        await reload;

        expect(component['dashboard']()?.date).toBe(latestSnapshot.date);
        expect(component['detailsLoading']()).toBe(false);
    });
});

describe('ClientDashboardComponent merges early and late section reads', () => {
    it.each([
        { duplicate: false, late: false },
        { duplicate: true, late: false },
        { duplicate: false, late: true },
        { duplicate: true, late: true },
    ])('preserves writes and history with duplicate=$duplicate and late=$late', async ({ duplicate, late }) => {
        const initialRequest = new Subject<Record<string, unknown>>();
        const createdTask: ClientTask = {
            id: entityId<'client-task'>('new-task'),
            dietologistUserId: entityId<'user'>('diet-1'),
            clientUserId: entityId<'user'>('client-1'),
            title: 'New task',
            details: null,
            dueAtUtc: null,
            status: 'Open',
            isOverdue: false,
            createdAtUtc: utcInstant('2026-05-23T00:00:00Z'),
            statusChangedAtUtc: null,
        };
        const cancelledTask: ClientTask = { ...createdTask, status: 'Cancelled' };
        const template: RecommendationTemplate = {
            id: entityId<'recommendation-template'>('new-template'),
            name: 'New template',
            text: 'Add protein',
            isArchived: false,
            createdAtUtc: createdTask.createdAtUtc,
            modifiedAtUtc: null,
        };
        const recommendation = {
            id: entityId<'recommendation'>('rec-1'),
            dietologistUserId: createdTask.dietologistUserId,
            dietologistFirstName: null,
            dietologistLastName: null,
            text: 'Add protein',
            isRead: false,
            createdAtUtc: createdTask.createdAtUtc,
            readAtUtc: null,
        };
        dietologistService.getClientDashboard.mockReturnValueOnce(initialRequest);
        const tasks = [{ ...createdTask, id: entityId<'client-task'>('old-task') }, ...(duplicate ? [createdTask] : [])];
        const taskRequest = new Subject<ClientTask[]>();
        dietologistService.getTasksForClient.mockReturnValueOnce(late ? taskRequest : of(tasks));
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(
            of([{ ...recommendation, id: entityId<'recommendation'>('old-rec') }, ...(duplicate ? [recommendation] : [])]),
        );
        dietologistService.searchRecommendationTemplates.mockReturnValueOnce(
            of([{ ...template, id: entityId<'recommendation-template'>('old-template') }, ...(duplicate ? [template] : [])]),
        );
        dietologistService.createTask.mockReturnValueOnce(of(createdTask));
        dietologistService.cancelTask.mockReturnValueOnce(of(cancelledTask));
        dietologistService.createRecommendationTemplate.mockReturnValueOnce(of(template));
        createComponent('client-1', true);
        component['taskModel'].set({ title: 'New task', details: '', dueDate: '' });
        await component['submitTaskAsync']();
        component['cancelTask'](createdTask);
        renderPanel('write');
        component['recommendationModel'].set({ text: 'Add protein', templateName: 'New template' });
        component['createRecommendationTemplate']();
        await component['submitRecommendationAsync']();

        if (late) {
            taskRequest.next(tasks);
            taskRequest.complete();
        }
        initialRequest.next(createDashboardSnapshot());
        initialRequest.complete();
        await fixture.whenStable();

        expect(component['tasks']()).toEqual([cancelledTask, expect.objectContaining({ id: 'old-task' })]);
        expect(component['recommendations']()).toEqual([recommendation, expect.objectContaining({ id: 'old-rec' })]);
        expect(component['recommendationTemplates']()).toEqual([template, expect.objectContaining({ id: 'old-template' })]);
        expect(component['detailsLoading']()).toBe(false);
    });
});

function createPendingInitialDashboardRequests(): {
    initialRequest: Subject<Record<string, unknown>>;
    periodRequest: Subject<Record<string, unknown>>;
    latestSnapshot: Record<string, unknown> & { date: string };
    reload: Promise<void>;
} {
    const initialRequest = new Subject<Record<string, unknown>>();
    const periodRequest = new Subject<Record<string, unknown>>();
    dietologistService.getClientDashboard.mockReturnValueOnce(initialRequest).mockReturnValueOnce(periodRequest);
    dietologistService.getClientProfile.mockReturnValueOnce(
        of(createClient({ userId: entityId<'user'>('client-1'), permissions: { ...createClient().permissions, shareGoals: true } })),
    );
    createComponent('client-1');
    expect(initialRequest.observed).toBe(true);
    component['dateFilterModel'].set({ dateFrom: '2026-05-22', dateTo: '2026-05-22' });
    const reload = component['applyDateFilterAsync']();
    fixture.detectChanges();
    expect(initialRequest.observed).toBe(false);
    expect(component['goals']()?.dailyCalorieTarget).toBe(EXPECTED_DAILY_CALORIE_TARGET);
    return { initialRequest, periodRequest, latestSnapshot: { ...createDashboardSnapshot(), date: '2026-05-22T00:00:00Z' }, reload };
}

function registerLoadingTests(): void {
    it('loads selected client by route id', () => {
        createComponent('client-1');

        expect(component['loading']()).toBe(false);
        expect(dietologistService.getClientProfile).toHaveBeenCalledExactlyOnceWith('client-1');
        expect(component['clientTitle']()).toBe('Alex Ivanov');
        expect(component['profileChips']()).toContain('180 cm');
        expect(component['visibleSections']()).toHaveLength(2);
    });

    it('sets empty client when route id does not match', () => {
        createComponent('missing-client');

        expect(component['loading']()).toBe(false);
        expect(component['client']()).toBeNull();
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-page-header h1')?.textContent).toContain(
            'DIETOLOGIST.CLIENT_DASHBOARD.TITLE',
        );
    });

    it('stops loading on request error', () => {
        dietologistService.getClientProfile.mockReturnValueOnce(throwError(() => new Error('failed')));

        createComponent('client-1');

        expect(component['loading']()).toBe(false);
        expect(component['client']()).toBeNull();
    });

    it('navigates back to clients list', () => {
        createComponent('client-1');

        component['goBack']();

        expect(router.navigate).toHaveBeenCalledWith(['/dietologist']);
    });

    it('loads shared dashboard and goals when permissions allow it', () => {
        dietologistService.getClientProfile.mockReturnValueOnce(
            of(
                createClient({
                    userId: entityId<'user'>('client-1'),
                    permissions: { ...createClient().permissions, shareStatistics: true, shareGoals: true },
                }),
            ),
        );

        createComponent('client-1');

        expect(dietologistService.getClientDashboard).toHaveBeenCalledWith('client-1', expect.objectContaining({ trendDays: 14 }));
        expect(dietologistService.getClientGoals).toHaveBeenCalledWith('client-1');
        expect(component['nutritionTiles']()).toHaveLength(EXPECTED_METRIC_TILE_COUNT);
        expect(component['goalTiles']()).toHaveLength(EXPECTED_METRIC_TILE_COUNT);
    });

    it('hides period filter when only profile and goals are shared', () => {
        dietologistService.getClientProfile.mockReturnValueOnce(
            of(
                createClient({
                    userId: entityId<'user'>('client-1'),
                    permissions: {
                        ...createClient().permissions,
                        shareMeals: false,
                        shareGoals: true,
                    },
                }),
            ),
        );

        createComponent('client-1');

        expect(component['hasAnyPermission']()).toBe(true);
        expect(component['hasPeriodFilterPermission']()).toBe(false);
        expect(dietologistService.getClientDashboard).not.toHaveBeenCalled();
        expect(dietologistService.getClientGoals).toHaveBeenCalledWith('client-1');
    });

    it('loads meal details when meal sharing is enabled', () => {
        createComponent('client-1');

        expect(dietologistService.getClientDashboard).toHaveBeenCalledWith('client-1', expect.objectContaining({ trendDays: 14 }));
        expect(component['nutritionTiles']()).toEqual([]);
        expect(component['mealItems']()[0]).toEqual(
            expect.objectContaining({ id: 'meal-1', title: 'MEAL_TYPES.LUNCH', calories: '640 kcal' }),
        );
        expect(component['bodyTiles']().map(tile => tile.value)).toEqual(['1']);
    });
}

function registerDateValidationTests(): void {
    it('limits the period to 366 calendar days including both endpoints', () => {
        createComponent('client-1');
        component['dateFilterModel'].set({ dateFrom: '2024-01-01', dateTo: '2025-01-01' });
        component['applyDateFilter']();
        expect(component['dateFilterRangeInvalid']()).toBe(true);
        expect(dietologistService.getClientDashboard).toHaveBeenCalledTimes(1);
        component['dateFilterModel'].set({ dateFrom: '2024-01-01', dateTo: '2024-12-31' });
        expect(component['dateFilterRangeInvalid']()).toBe(false);
    });

    it('shows a reversed date range error without reloading and recovers when corrected', () => {
        createComponent('client-1');
        renderPanel('period');
        component['dateFilterModel'].set({ dateFrom: '2026-05-23', dateTo: '2026-05-22' });
        fixture.detectChanges();

        component['applyDateFilter']();

        expect(component['dateFilterForm']().invalid()).toBe(true);
        expect(component['dateFilterRangeInvalid']()).toBe(true);
        expect(dietologistService.getClientDashboard).toHaveBeenCalledTimes(1);
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('.fd-ui-date-input__error')?.textContent).toContain(
            'DIETOLOGIST.CLIENT_DASHBOARD.DATE_FILTER.INVALID_RANGE',
        );
        expect(root.querySelector<HTMLButtonElement>('.client-dashboard__date-apply button')?.disabled).toBe(false);

        component['dateFilterModel'].set({ dateFrom: '2026-05-22', dateTo: '2026-05-23' });
        fixture.detectChanges();
        component['applyDateFilter']();
        fixture.detectChanges();

        expect(component['dateFilterForm']().invalid()).toBe(false);
        expect(component['dateFilterRangeInvalid']()).toBe(false);
        expect(root.querySelector('.fd-ui-date-input__error')).toBeNull();
        expect(dietologistService.getClientDashboard).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['2026-05-22', '2026-05-22'],
        ['2028-02-29', '2028-02-29'],
        ['2026-12-31', '2027-01-01'],
        ['2026-03-07', '2026-03-09'],
    ])('accepts inclusive calendar report boundaries %s to %s', (dateFrom, dateTo) => {
        createComponent('client-1');
        component['dateFilterModel'].set({ dateFrom, dateTo });

        expect(component['dateFilterForm']().invalid()).toBe(false);
        component['applyDateFilter']();
        fixture.detectChanges();

        expect(component['selectedDateFrom']()).toBe(dateFrom);
        expect(component['selectedDateTo']()).toBe(dateTo);
        expect(dietologistService.getClientDashboard).toHaveBeenCalledTimes(2);
    });
}

function registerActionTests(): void {
    it('prevents native date filter submit when applying period', async () => {
        createComponent('client-1');
        renderPanel('period');

        component['dateFilterModel'].set({ dateFrom: '2026-05-16', dateTo: '2026-05-22' });
        fixture.detectChanges();

        const form = (fixture.nativeElement as HTMLElement).querySelector('form.editor-form');
        expect(form).not.toBeNull();

        const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
        const wasNotCancelled = form?.dispatchEvent(submitEvent);
        await fixture.whenStable();

        expect(wasNotCancelled).toBe(false);
        expect(submitEvent.defaultPrevented).toBe(true);
        expect(dietologistService.getClientDashboard).toHaveBeenCalledTimes(2);
    });

    it('reloads dashboard for selected period', () => {
        createComponent('client-1');

        component['dateFilterModel'].set({ dateFrom: '2026-05-16', dateTo: '2026-05-22' });
        component['applyDateFilter']();
        fixture.detectChanges();

        expect(dietologistService.getClientDashboard).toHaveBeenCalledTimes(2);
        expect(getLastDashboardPeriod()).toEqual(
            expect.objectContaining({
                dateFrom: new Date(SELECTED_YEAR, MAY_MONTH_INDEX, PERIOD_START_DAY),
                dateTo: new Date(SELECTED_YEAR, MAY_MONTH_INDEX, SELECTED_DAY),
            }),
        );
    });

    it('moves dashboard dates with period navigation', () => {
        createComponent('client-1');

        component['dateFilterModel'].set({ dateFrom: '2026-05-17', dateTo: '2026-05-23' });
        component['applyDateFilter']();
        component['showPreviousPeriod']();

        expect(component['selectedDateFrom']()).toBe('2026-05-10');
        expect(component['selectedDateTo']()).toBe('2026-05-16');
    });

    it('keeps the latest dashboard response when period requests finish out of order', verifyLatestDashboardResponseWinsAsync);

    it('shows section load warning when optional details fail', () => {
        dietologistService.getClientDashboard.mockReturnValueOnce(throwError(() => new Error('failed')));

        createComponent('client-1');

        expect(component['sectionLoadError']()).toBe('DIETOLOGIST.CLIENT_DASHBOARD.PARTIAL_LOAD_ERROR');
        expect(component['dashboard']()).toBeNull();
    });

    it('sends recommendation and prepends it to the list', async () => {
        createComponent('client-1', true);

        component['recommendationModel'].set({ text: 'Add protein', templateName: '' });
        component['submitRecommendation']();

        expect(dietologistService.createRecommendation).toHaveBeenCalledWith('client-1', { text: 'Add protein' });
        await vi.waitFor(() => {
            expect(component['recommendations']()[0]?.id).toBe('rec-1');
        });
        expect(toastService.success).toHaveBeenCalled();
    });

    it('prevents native recommendation submit when sending recommendation', async () => {
        createComponent('client-1', true);
        renderPanel('write');

        component['recommendationModel'].set({ text: 'Add protein', templateName: '' });
        fixture.detectChanges();

        const form = (fixture.nativeElement as HTMLElement).querySelector('form.editor-form');
        expect(form).not.toBeNull();

        const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
        const wasNotCancelled = form?.dispatchEvent(submitEvent);
        await fixture.whenStable();

        expect(wasNotCancelled).toBe(false);
        expect(submitEvent.defaultPrevented).toBe(true);
        expect(dietologistService.createRecommendation).toHaveBeenCalledWith('client-1', { text: 'Add protein' });
    });
}

function registerDisconnectTests(): void {
    it('disconnects selected client after confirmation', () => {
        createComponent('client-1');

        component['disconnectClient']();

        expect(dialogService.open).toHaveBeenCalled();
        expect(dietologistService.disconnectClient).toHaveBeenCalledWith('client-1', 'invitation-1');
        expect(router.navigate).toHaveBeenCalledWith(['/dietologist']);
    });

    it('keeps selected client when disconnect confirmation is cancelled', () => {
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(false) });
        createComponent('client-1');

        component['disconnectClient']();

        expect(dietologistService.disconnectClient).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalledWith(['/dietologist']);
    });
}

describe('ClientDashboardComponent successful draft resets', () => {
    it('clears template validation after saving while preserving recommendation text', () => {
        createComponent('client-1', true);
        renderPanel('write');
        dietologistService.createRecommendationTemplate.mockReturnValueOnce(of({ id: 'template-1', name: 'My template' }));
        component['recommendationModel'].set({ text: 'Add protein', templateName: 'My template' });

        component['createRecommendationTemplate']();
        fixture.detectChanges();

        expect(component['recommendationModel']()).toEqual({ text: 'Add protein', templateName: '' });
        expect(component['templateNameError']()).toBeNull();
        expect(component['recommendationForm']().touched()).toBe(false);
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[role="alert"]')).toBeNull();
    });

    it('resets touched validation after a successful recommendation while retaining the template name', async () => {
        createComponent('client-1', true);
        component['recommendationModel'].set({ text: 'Add protein', templateName: 'My template' });
        component['recommendationForm']().markAsTouched();

        await component['submitRecommendationAsync']();

        expect(component['recommendations']()[0]?.id).toBe('rec-1');
        expect(component['recommendationModel']()).toEqual({ text: '', templateName: 'My template' });
        expect(component['recommendationForm']().touched()).toBe(false);
    });

    it('resets touched validation after a successful task creation', async () => {
        createComponent('client-1');
        dietologistService.createTask.mockReturnValueOnce(of({ id: 'task-1' }));
        component['taskModel'].set({ title: 'Daily task', details: 'Test details', dueDate: '' });
        component['taskForm']().markAsTouched();

        await component['submitTaskAsync']();

        expect(component['tasks']()[0]?.id).toBe('task-1');
        expect(component['taskModel']()).toEqual({ title: '', details: '', dueDate: '' });
        expect(component['taskForm']().touched()).toBe(false);
    });
});

describe('ClientDashboardComponent template limits', () => {
    it.each([
        { nameLength: 120, textLength: 2000, invalid: false },
        { nameLength: 121, textLength: 2000, invalid: true },
        { nameLength: 120, textLength: 2001, invalid: true },
    ])('validates $nameLength name characters and $textLength text characters', ({ nameLength, textLength, invalid }) => {
        createComponent('client-1');
        component['recommendationModel'].set({ text: 'x'.repeat(textLength), templateName: 'x'.repeat(nameLength) });
        fixture.detectChanges();

        expect(component['templateInvalid']()).toBe(invalid);
        if (invalid) {
            component['createRecommendationTemplate']();
            expect(dietologistService.createRecommendationTemplate).not.toHaveBeenCalled();
        }
    });

    it('submits a recommendation independently of the optional template name limit', async () => {
        createComponent('client-1', true);
        renderPanel('write');
        component['recommendationModel'].set({ text: 'Add protein', templateName: 'x'.repeat(OVERLONG_TEMPLATE_NAME_LENGTH) });
        fixture.detectChanges();
        const form = (fixture.nativeElement as HTMLElement).querySelector('form.editor-form');
        form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await fixture.whenStable();

        expect(dietologistService.createRecommendation).toHaveBeenCalledWith('client-1', { text: 'Add protein' });
    });
});

describe('ClientDashboardComponent pending drafts', () => {
    it('locks recommendation text and template actions until a failed send restores the draft', async () => {
        const pending = new Subject<never>();
        dietologistService.createRecommendation.mockReturnValueOnce(pending);
        createComponent('client-1', true);
        renderPanel('write');
        component['recommendationModel'].set({ text: 'Keep this recommendation', templateName: 'My template' });

        const submission = component['submitRecommendationAsync']();
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector<HTMLTextAreaElement>('form.editor-form textarea')?.disabled).toBe(true);
        expect(component['templateInvalid']()).toBe(true);
        component['createRecommendationTemplate']();
        expect(dietologistService.createRecommendationTemplate).not.toHaveBeenCalled();

        pending.error(new Error('save failed'));
        await submission;
        fixture.detectChanges();

        expect(host.querySelector<HTMLTextAreaElement>('form.editor-form textarea')?.disabled).toBe(false);
        expect(component['recommendationModel']()).toEqual({ text: 'Keep this recommendation', templateName: 'My template' });
    });

    it('locks every task field until a failed save restores the complete draft', async () => {
        const pending = new Subject<ClientTask>();
        dietologistService.createTask.mockReturnValueOnce(pending);
        createComponent('client-1');
        renderPanel('task');
        const draft = { title: 'Keep this task', details: 'Keep these details', dueDate: '2026-10-25' };
        component['taskModel'].set(draft);
        component['mealRequirement'].type().value.set('LUNCH');
        component['mealRequirement'].photo().value.set(true);

        const submission = component['submitTaskAsync']();
        fixture.detectChanges();

        const fields = Array.from(
            (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
                'form.editor-form input, form.editor-form textarea',
            ),
        );
        expect(fields).toHaveLength(Object.keys(draft).length + 1);
        expect(component['mealRequirement'].type().disabled()).toBe(true);
        expect(component['mealRequirement'].photo().disabled()).toBe(true);
        expect(fields.every(field => field.disabled)).toBe(true);

        pending.error(new Error('save failed'));
        await submission;
        fixture.detectChanges();

        expect(fields.every(field => !field.disabled)).toBe(true);
        expect(component['taskModel']()).toEqual(draft);
        expect(component['mealRequirement'].type().disabled()).toBe(false);
        expect(component['mealRequirement'].photo().disabled()).toBe(false);
        expect(component['mealRequirement']().value()).toEqual({ type: 'LUNCH', photo: true });
    });

    it('locks the shared recommendation draft and prevents sending while its template is saving', async () => {
        const pending = new Subject<RecommendationTemplate>();
        dietologistService.createRecommendationTemplate.mockReturnValueOnce(pending);
        createComponent('client-1', true);
        renderPanel('write');
        component['recommendationModel'].set({ text: 'Template content', templateName: 'Template name' });

        component['createRecommendationTemplate']();
        fixture.detectChanges();

        const fields = Array.from(
            (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
                'form.editor-form input, form.editor-form textarea',
            ),
        );
        expect(fields).toHaveLength(2);
        expect(fields.every(field => field.disabled)).toBe(true);
        expect(component['recommendationDisabled']()).toBe(true);
        await component['submitRecommendationAsync']();
        expect(dietologistService.createRecommendation).not.toHaveBeenCalled();

        pending.error(new Error('save failed'));
        fixture.detectChanges();

        expect(fields.every(field => !field.disabled)).toBe(true);
        expect(component['recommendationModel']()).toEqual({ text: 'Template content', templateName: 'Template name' });
    });
});

describe('ClientDashboardComponent recommendation permissions', () => {
    it.each([
        'shareProfile',
        'shareMeals',
        'shareStatistics',
        'shareWeight',
        'shareWaist',
        'shareGoals',
        'shareHydration',
        'shareFasting',
    ] as const)('allows recommendations when %s is private and other data is shared', async permission => {
        createComponent('client-1', true);
        renderPanel('write');
        component['client'].update(client =>
            client === null
                ? null
                : {
                      ...client,
                      permissions: { ...client.permissions, [permission]: false },
                  },
        );
        component['recommendationModel'].set({ text: 'Add protein', templateName: '' });
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const submit = host.querySelector<HTMLButtonElement>('form.editor-form button[type="submit"]');
        expect(submit?.disabled).toBe(false);
        expect(host.querySelector<HTMLParagraphElement>('form.editor-form p.fd-ui-caption[hidden]')?.hidden).toBe(true);
        await component['submitRecommendationAsync']();
        expect(dietologistService.createRecommendation).toHaveBeenCalledWith('client-1', { text: 'Add protein' });
    });
});

function createComponent(clientId: string, fullAccess = false, language: 'en' | 'ru' = 'en', section?: 'diary' | 'tasks'): void {
    if (fullAccess) {
        dietologistService.getClientProfile.mockReturnValueOnce(
            of(
                createClient({
                    userId: entityId<'user'>(clientId),
                    permissions: {
                        shareProfile: true,
                        shareMeals: true,
                        shareStatistics: true,
                        shareWeight: true,
                        shareWaist: true,
                        shareGoals: true,
                        shareHydration: true,
                        shareFasting: true,
                    },
                }),
            ),
        );
    }
    TestBed.configureTestingModule({
        imports: [ClientDashboardComponent],
        providers: [
            provideTranslateTesting(),
            { provide: DietologistFacade, useValue: dietologistService },
            { provide: RecommendationsFacade, useValue: { getCommentPage, markAsRead } },
            { provide: Router, useValue: router },
            { provide: FdUiToastService, useValue: toastService },
            { provide: FdUiDialogService, useValue: dialogService },
            {
                provide: ActivatedRoute,
                useValue: {
                    paramMap: of(convertToParamMap({ clientId })),
                    snapshot: { queryParamMap: convertToParamMap(section === undefined ? {} : { section }) },
                },
            },
        ],
    });

    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
        GENERAL: {
            UNITS: { CM: 'cm', KG: 'kg', LB: 'lb', IN: 'in', FT: 'ft', G: 'g', ML: 'ml', KCAL: 'kcal', H: 'h' },
            NUTRIENTS: { PROTEIN: 'Protein', FAT: 'Fats', CARB: 'Carbs' },
        },
    });
    translate.setTranslation('ru', {
        GENERAL: { UNITS: { CM: 'см' } },
        USER_MANAGE: { GENDER_OPTIONS: { F: 'Женский' }, ACTIVITY_LEVEL_OPTIONS: { MODERATE: 'Умеренная' } },
    });
    translate.use(language);

    fixture = TestBed.createComponent(ClientDashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
}

async function verifyLatestDashboardResponseWinsAsync(): Promise<void> {
    const olderRequest = new Subject<Record<string, unknown>>();
    const latestRequest = new Subject<Record<string, unknown>>();
    dietologistService.getClientDashboard
        .mockReturnValueOnce(of(createDashboardSnapshot()))
        .mockReturnValueOnce(olderRequest)
        .mockReturnValueOnce(latestRequest);
    createComponent('client-1');

    component['dateFilterModel'].set({ dateFrom: '2026-05-16', dateTo: '2026-05-22' });
    component['applyDateFilter']();
    fixture.detectChanges();
    expect(olderRequest.observed).toBe(true);
    component['showPreviousPeriod']();
    fixture.detectChanges();
    expect(olderRequest.observed).toBe(false);

    const latestSnapshot = { ...createDashboardSnapshot(), date: '2026-05-16T00:00:00Z' };
    latestRequest.next(latestSnapshot);
    latestRequest.complete();
    await vi.waitFor(() => {
        expect(component['dashboard']()?.date).toBe(latestSnapshot.date);
        expect(component['detailsLoading']()).toBe(false);
    });

    olderRequest.next({ ...createDashboardSnapshot(), date: '2026-05-22T00:00:00Z' });
    olderRequest.complete();
    await vi.waitFor(() => {
        expect(component['dashboard']()?.date).toBe(latestSnapshot.date);
    });
}

function createDashboardSnapshot(): Record<string, unknown> {
    return {
        date: '2026-05-23T00:00:00Z',
        dateTo: '2026-05-23T00:00:00Z',
        dailyGoal: 2000,
        weeklyCalorieGoal: 14000,
        statistics: {
            totalCalories: 1200,
            averageProteins: 80,
            averageFats: 45,
            averageCarbs: 150,
            averageFiber: 20,
        },
        weeklyCalories: [],
        weight: {
            latest: { date: '2026-05-23T00:00:00Z', weightKg: 72 },
            previous: { date: '2026-05-22T00:00:00Z', weightKg: 73 },
            desired: 70,
        },
        waist: {
            latest: { date: '2026-05-23T00:00:00Z', circumferenceCm: 82 },
            previous: { date: '2026-05-22T00:00:00Z', circumferenceCm: 83 },
            desired: 80,
        },
        meals: {
            items: [
                {
                    id: entityId<'meal'>('meal-1'),
                    date: utcInstant('2026-05-23T12:30:00Z'),
                    mealType: 'Lunch',
                    comment: null,
                    totalCalories: 640,
                    totalProteins: 42,
                    totalFats: 22,
                    totalCarbs: 64,
                    totalFiber: 8,
                    totalAlcohol: 0,
                    isNutritionAutoCalculated: true,
                    items: [{ id: 'item-1', mealId: 'meal-1', amount: 150, sourceType: 'Product', product: { name: 'Chicken' } }],
                },
            ],
            total: 1,
        },
        hydration: { dateUtc: '2026-05-23T00:00:00Z', totalMl: 1200, goalMl: 2000 },
        currentFastingSession: {
            id: entityId<'fasting-session'>('fast-1'),
            startedAtUtc: utcInstant('2026-05-23T00:00:00Z'),
            endedAtUtc: null,
            initialPlannedDurationHours: 16,
            addedDurationHours: 0,
            durationRevision: 0,
            plannedDurationHours: 16,
            protocol: 'Fast16Eat8',
            planType: 'Intermittent',
            occurrenceKind: 'FastingWindow',
            cyclicFastDays: null,
            cyclicEatDays: null,
            cyclicEatDayFastHours: null,
            cyclicEatDayEatingWindowHours: null,
            cyclicPhaseDayNumber: null,
            cyclicPhaseDayTotal: null,
            isCompleted: false,
            status: 'Active',
            notes: null,
            checkInAtUtc: null,
            hungerLevel: null,
            energyLevel: null,
            moodLevel: null,
            symptoms: [],
            checkInNotes: null,
            checkIns: [],
        },
    };
}

function getLastDashboardPeriod(): { dateFrom: Date; dateTo?: Date } | undefined {
    const calls = dietologistService.getClientDashboard.mock.calls;
    const lastCall = calls.at(-1) as [string, { dateFrom: Date; dateTo?: Date }] | undefined;
    return lastCall?.[1];
}

describe('Client dashboard task notifications', () => {
    it('does not clear a new selection when the previous deep link fails', () => {
        const { task, firstPage } = createOverviewScenario();
        const pending = new Subject<ClientTask[]>();
        dietologistService.getTasksForClient
            .mockReturnValueOnce(of(firstPage))
            .mockReturnValueOnce(pending)
            .mockReturnValueOnce(of([task]));
        createComponent('client-1');
        fixture.componentRef.setInput('taskId', 'older');
        fixture.detectChanges();
        fixture.componentRef.setInput('taskId', task.id);
        fixture.detectChanges();
        pending.error(new Error('late failure'));
        expect(component['selectedTask']()?.id).toBe(task.id);
        expect(toastService.error).not.toHaveBeenCalled();
    });

    it('handles a failed deep link and clears the selection when route values disappear', () => {
        createComponent('client-1');
        dietologistService.getTasksForClient.mockReturnValueOnce(throwError(() => new Error('offline')));
        fixture.componentRef.setInput('taskId', ['older', 'ignored']);
        fixture.detectChanges();
        expect(dietologistService.getTasksForClient).toHaveBeenLastCalledWith('client-1', 1, undefined, 'older');
        expect(component['selectedTaskId']()).toBeNull();
        expect(toastService.error).toHaveBeenCalledWith('DIETOLOGIST.CLIENT_DASHBOARD.PARTIAL_LOAD_ERROR');
        fixture.componentRef.setInput('taskId', []);
        expect(component.taskId()).toBeNull();
    });

    it('opens the requested task outside the loaded page and ignores an older response after another selection', () => {
        const { task, firstPage } = createOverviewScenario();
        const pending = new Subject<ClientTask[]>();
        dietologistService.getTasksForClient
            .mockReturnValueOnce(of(firstPage))
            .mockReturnValueOnce(pending)
            .mockReturnValueOnce(of([task]));
        createComponent('client-1');
        fixture.componentRef.setInput('taskId', 'older');
        fixture.detectChanges();
        fixture.componentRef.setInput('taskId', task.id);
        fixture.detectChanges();
        pending.next([{ ...task, id: entityId<'client-task'>('older') }]);
        expect(dietologistService.getTasksForClient).toHaveBeenLastCalledWith('client-1', 1, undefined, task.id);
        expect(component['tab']()).toBe('tasks');
        expect(component['selectedTask']()?.id).toBe(task.id);
        expect(component['tasks']()).toHaveLength(firstPage.length + 1);
    });

    it('keeps the task list open if the target is gone', () => {
        createComponent('client-1');
        fixture.componentRef.setInput('taskId', 'missing');
        fixture.detectChanges();
        expect(component['tab']()).toBe('tasks');
        expect(component['selectedTask']()).toBeNull();
        expect(toastService.info).toHaveBeenCalledWith('CLIENT_CARD.TASK_MISSING');
    });
});

describe('Client dashboard identity and shared data', () => {
    it('does not request data or open an action for an empty route id', () => {
        createComponent('');
        component['loadTasks'](1);
        component['loadAdvice'](1);
        component['disconnectClient']();
        expect(dietologistService.getClientProfile).not.toHaveBeenCalled();
        expect(dietologistService.getTasksForClient).not.toHaveBeenCalled();
        expect(dietologistService.getRecommendationsForClient).not.toHaveBeenCalled();
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(component['clientTitle']()).toBe('DIETOLOGIST.CLIENT_DASHBOARD.TITLE');
        expect(component['selectedDayLabel']()).toBe('');
    });

    it('retries a failed profile before requesting any of its sections', async () => {
        dietologistService.getClientProfile.mockReturnValueOnce(throwError(() => new Error('offline')));
        createComponent('client-1');
        expect(component['error']()).toBeTruthy();
        expect(dietologistService.getTasksForClient).not.toHaveBeenCalled();
        component['retry']();
        expect(component['loading']()).toBe(true);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component['client']()?.userId).toBe('client-1');
        expect(component['error']()).toBeNull();
        expect(dietologistService.getTasksForClient).toHaveBeenCalledExactlyOnceWith('client-1', 1);
    });

    it.each(['diary', 'tasks'] as const)('opens the shared %s route section after resolving the client', section => {
        createComponent('client-1', false, 'en', section);
        expect(component['tab']()).toBe(section);
        expect(component['diary']() !== null).toBe(section === 'diary');
    });

    it('keeps a private diary closed even when selected in the route', () => {
        dietologistService.getClientProfile.mockReturnValueOnce(
            of(createClient({ permissions: { ...createClient().permissions, shareMeals: false } })),
        );
        createComponent('client-1', false, 'en', 'diary');
        expect(component['tab']()).toBe('overview');
        expect(component['mealItems']()).toEqual([]);
        expect(component['weightSummary']()).toBeNull();
        expect(component['waistSummary']()).toBeNull();
        expect(dietologistService.getClientDashboard).not.toHaveBeenCalled();
    });

    it('formats shared measurements and the read state of advice', () => {
        const { advice } = createOverviewScenario();
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(of([advice]));
        createComponent('client-1', true);
        expect(component['weightSummary']()?.value).toBe('72 kg');
        expect(component['waistSummary']()?.value).toBe('82 cm');
        expect(component['recommendationItems']()).toEqual([
            expect.objectContaining({
                id: advice.id,
                text: advice.text,
                statusKey: 'DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.READ',
            }),
        ]);
    });

    it('uses the client birthday and discards unknown zones or offsets missing from the locale', () => {
        const person = createClient({ calendarToday: '2026-05-22', birthDate: calendarDate('2000-05-23'), timeZoneId: 'Broken/Timezone' });
        dietologistService.getClientProfile.mockReturnValueOnce(of(person));
        createComponent('client-1');
        expect(component['bio']()).toBe('25 years · 180 cm');
        component['client'].set({ ...person, calendarToday: '2026-05-23', timeZoneId: 'UTC' });
        const parts = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockReturnValueOnce([]);
        try {
            expect(component['bio']()).toBe('26 years · 180 cm');
        } finally {
            parts.mockRestore();
        }
        component['client'].set({ ...person, birthDate: calendarDate('2027-05-23') });
        expect(component['bio']()).toBe('180 cm');
        component['client'].set({ ...person, timeZoneId: 'UTC' });
        expect(component['bio']()).toMatch(/^25 years · 180 cm · GMT(?:\+0)?$/u);
    });
});

describe('Client dashboard period and day recovery', () => {
    it('restores a plain report if a comparison is missing and accepts a complete retry', async () => {
        createComponent('client-1', true);
        component['comparePrevious'].set(true);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component['comparePrevious']()).toBe(false);
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('CLIENT_PERIODS.LOAD_ERROR');
        expect(component['dashboard']()?.statistics).toEqual(createDashboardSnapshot()['statistics']);
        const metrics = { weight: null, waist: null, hydration: null, fasting: null };
        const comparison = {
            previousFrom: calendarDate('2026-05-10'),
            previousTo: calendarDate('2026-05-16'),
            days: [],
            currentMetrics: metrics,
            previousMetrics: metrics,
            averageProteins: 0,
            averageFats: 0,
            averageCarbs: 0,
            averageFiber: 0,
        };
        dietologistService.getClientDashboard.mockReturnValueOnce(of(nutritionSnapshotFixture([], { comparison })));
        component['comparePrevious'].set(true);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component['dashboard']()?.comparison).toBe(comparison);
        expect(component['comparePrevious']()).toBe(true);
    });

    it('retries the last period day after the first diary page fails and returns to overview', () => {
        createComponent('client-1');
        component['selectedDay'].set('');
        dietologistService.getClientDashboard.mockReturnValueOnce(throwError(() => new Error('offline')));
        component['selectTab']('diary');
        expect(component['selectedDay']()).toBe(component['selectedDateTo']());
        expect(component['diaryFailed']()).toBe(true);
        expect(component['moreMealsError']()).toBe(false);
        component['openDay'](component['selectedDay']());
        expect(component['diaryFailed']()).toBe(false);
        expect(component['diary']()?.meals.total).toBe(1);
        component['returnFromDay']();
        expect(component['tab']()).toBe('overview');
    });

    it('rejects stale meal links while preserving a new task link to its discussion', () => {
        const { advice, task } = createOverviewScenario();
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(of([advice]));
        createComponent('client-1');
        component['showTopicMeal'](advice);
        component['openLinkedMeal'](task);
        expect(component['tab']()).toBe('overview');
        component['openPanel']('write', 'removed-meal');
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(dietologistService.searchRecommendationTemplates).not.toHaveBeenCalled();
        component['openPanel']('task', undefined, advice.id);
        expect(component['taskLink']().value()).toBe(advice.id);
        expect(dialogService.open).toHaveBeenCalledOnce();
    });

    it('retains the new editor when the previous dialog finishes closing late', () => {
        const closed = new Subject<void>();
        const first = { close: vi.fn(), afterClosed: (): Observable<void> => closed };
        const second = { close: vi.fn(), afterClosed: (): Observable<void> => new Subject<void>() };
        dialogService.open.mockReturnValueOnce(first).mockReturnValueOnce(second);
        createComponent('client-1');
        component['openPanel']('task');
        component['openPanel']('write');
        expect(dialogService.open).toHaveBeenCalledOnce();
        component['closeEditor']();
        component['openPanel']('write');
        closed.next();
        component['closeEditor']();
        expect(first.close).toHaveBeenCalledOnce();
        expect(second.close).toHaveBeenCalledOnce();
    });
});

function deniedRequests(): Array<[string, () => void]> {
    const { advice, task } = createOverviewScenario();
    const denied = throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Forbidden }));
    return Object.entries({
        goals: (): void => {
            dietologistService.getClientGoals.mockReturnValueOnce(denied);
            dietologistService.getClientProfile.mockReturnValueOnce(new Subject<ClientSummary>());
            component['retry']();
        },
        tasks: (): void => {
            dietologistService.getTasksForClient.mockReturnValueOnce(denied);
            component['loadTasks'](2);
        },
        advice: (): void => {
            dietologistService.getRecommendationsForClient.mockReturnValueOnce(denied);
            component['loadAdvice'](1);
        },
        diary: (): void => {
            dietologistService.getClientDashboard.mockReturnValueOnce(denied);
            component['selectTab']('diary');
        },
        period: (): void => {
            dietologistService.getClientDashboard.mockReturnValueOnce(denied);
            component['showPreviousPeriod']();
        },
        discussion: (): void => {
            dietologistService.getRecommendationsForClient.mockReturnValueOnce(denied);
            component['showDiscussion']('missing');
        },
        receipt: (): void => {
            dietologistService.getRecommendationsForClient.mockReturnValueOnce(denied);
            component['showDiscussion'](advice.id);
            component['markOpened']({ recommendationId: advice.id, lastCommentId: advice.lastCommentId ?? null });
        },
        'linked tasks': (): void => {
            dietologistService.getTasksForClient.mockReturnValueOnce(denied);
            component['showDiscussion'](advice.id);
        },
        overview: (): void => {
            dietologistService.getClientProfile.mockReturnValueOnce(denied);
            component['retry']();
            expect(dietologistService.getTasksForClient).toHaveBeenCalledOnce();
        },
        cancel: (): void => {
            dietologistService.cancelTask.mockReturnValueOnce(denied);
            component['cancelTask'](task);
        },
        conflict: (): void => {
            dietologistService.cancelTask.mockReturnValueOnce(throwError(() => ({ status: HttpStatusCode.Conflict })));
            dietologistService.getTasksForClient.mockReturnValueOnce(denied);
            component['cancelTask'](task);
            expect(dietologistService.getClientProfile).toHaveBeenCalledOnce();
        },
    });
}

describe('Dashboard sections after access changes', () => {
    const { advice, task, firstPage } = createOverviewScenario();
    it.each(deniedRequests())('discards the profile and private rows when %s reports loss of access', async (_section, attempt) => {
        dietologistService.getTasksForClient.mockReturnValueOnce(of([task, ...firstPage.slice(1)]));
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(of([advice]));
        createComponent('client-1', true);
        attempt();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component['client']()).toBeNull();
        expect(component['tasks']()).toEqual([]);
        expect(component['recommendations']()).toEqual([]);
        expect(component['goals']()).toBeNull();
        expect(component['diary']()).toBeNull();
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('CLIENT_CARD.REFRESH_ACCESS');
    });

    it.each(['permissions', 'invitation'] as const)('clears drafts before reloading a changed %s', async change => {
        const old = createClient();
        const next = createClient(
            change === 'permissions'
                ? { permissions: { ...old.permissions, shareMeals: false } }
                : { invitationId: entityId<'dietologist-invitation'>('new') },
        );
        dietologistService.getClientProfile.mockReturnValueOnce(of(old)).mockReturnValueOnce(of(next)).mockReturnValueOnce(of(next));
        createComponent('client-1');
        component['recommendationModel'].set({ text: 'Old draft', templateName: '' });
        component['retry']();
        expect(component['client']()).toBeNull();
        expect(component['recommendationModel']().text).toBe('');
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component['client']()).toBe(next);
        expect(dietologistService.getTasksForClient).toHaveBeenCalledTimes(2);
    });
});

describe('Recoverable client section failures', () => {
    const { advice, task, firstPage } = createOverviewScenario();
    const offline = throwError(() => new Error('offline'));
    it('coalesces section errors and retries goals, tasks and templates after an outage', () => {
        const template = recommendationTemplate('first', 'Lunch');
        dietologistService.getTasksForClient.mockReturnValueOnce(offline).mockReturnValueOnce(of([task]));
        dietologistService.getClientGoals.mockReturnValueOnce(offline);
        dietologistService.searchRecommendationTemplates.mockReturnValueOnce(offline).mockReturnValueOnce(of([template]));
        createComponent('client-1', true);
        component['openPanel']('write');
        expect(component['goals']()).toBeNull();
        expect(component['tasks']()).toEqual([]);
        expect(component['recommendationTemplates']()).toEqual([]);
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('DIETOLOGIST.CLIENT_DASHBOARD.PARTIAL_LOAD_ERROR');
        dietologistService.getClientProfile.mockReturnValueOnce(offline);
        component['retry']();
        component['openPanel']('write');
        expect(component['sectionLoadError']()).toBeTruthy();
        expect(component['goals']()?.dailyCalorieTarget).toBe(EXPECTED_DAILY_CALORIE_TARGET);
        expect(component['tasks']()).toEqual([task]);
        expect(component['recommendationTemplates']()).toEqual([template]);
    });

    it('offers a retry for related tasks without replacing the open topic or its local task', () => {
        dietologistService.getTasksForClient
            .mockReturnValueOnce(of([task, ...firstPage.slice(1)]))
            .mockReturnValueOnce(offline)
            .mockReturnValueOnce(of([task]));
        dietologistService.getRecommendationsForClient.mockReturnValueOnce(of([advice]));
        createComponent('client-1');
        component['selectTab']('recommendations');
        fixture.detectChanges();
        component['loadRelated']();
        expect(dietologistService.getTasksForClient).toHaveBeenCalledOnce();
        component['toggleDiscussion'](advice.id);
        fixture.detectChanges();
        expect(component['sectionLoadError']()).toBeTruthy();
        expect(component['relatedBusy']()).toBe(false);
        expect(component['relatedTasks']()).toEqual([task]);
        component['loadRelated']();
        expect(dietologistService.getTasksForClient).toHaveBeenLastCalledWith('client-1', 1, advice.id);
        expect(component['selectedTopic']()).toBe(advice);
        expect(component['relatedTasks']()).toEqual([task]);
    });
});

describe('Client dashboard list reconciliation', () => {
    const { advice } = createOverviewScenario();
    const recent = { ...advice, id: entityId<'recommendation'>('recent'), lastClientReplyAtUtc: utcInstant('2026-05-24T08:00:00Z') };

    it('ranks unread replies by time ahead of newer read replies unless the overview explicitly reports none', () => {
        const read = {
            ...recent,
            id: entityId<'recommendation'>('read'),
            lastClientReplyAtUtc: utcInstant('2026-05-25T08:00:00Z'),
            hasUnreadReplies: false,
        };
        dietologistService.getRecommendationsForClient.mockReturnValue(of([advice, recent, read]));
        createComponent('client-1');
        expect(component['latestReply']()).toBe(recent);
        dietologistService.getClientProfile.mockReturnValueOnce(of(createClient({ latestReply: null })));
        component['retry']();
        expect(component['latestReply']()).toBeNull();
    });

    it('reloads the selected topic by id when a refresh pushes it past page one', () => {
        dietologistService.getRecommendationsForClient
            .mockReturnValueOnce(of([advice]))
            .mockReturnValueOnce(of([recent]))
            .mockReturnValueOnce(of([advice]));
        createComponent('client-1');
        component['showDiscussion'](advice.id);
        component['retry']();
        expect(dietologistService.getRecommendationsForClient).toHaveBeenLastCalledWith('client-1', 1, advice.id);
        expect(component['recommendations']()).toEqual([recent, advice]);
        expect(component['selectedTopic']()).toBe(advice);
    });

    it.each([true, false])('reconciles a failed receipt with the server without touching another thread, found = %s', found => {
        markAsRead.mockReturnValueOnce(throwError(() => new Error('response lost')));
        const confirmed = { ...advice, hasUnreadReplies: false };
        dietologistService.getRecommendationsForClient
            .mockReturnValueOnce(of([advice, recent]))
            .mockReturnValueOnce(of(found ? [confirmed] : []));
        createComponent('client-1');
        component['showDiscussion'](advice.id);
        component['markOpened']({ recommendationId: advice.id, lastCommentId: advice.lastCommentId ?? null });
        expect(component['recommendations']()).toEqual([found ? confirmed : advice, recent]);
        expect(component['sectionLoadError']() !== null).toBe(!found);
    });
});

describe('Client task updates during pagination', () => {
    const { task } = createOverviewScenario();
    it('uses fresh overlapping page values but keeps a cancellation made while the page was pending', () => {
        const other = { ...task, id: entityId<'client-task'>('other') };
        const retained = { ...task, id: entityId<'client-task'>('retained') };
        const added = { ...task, id: entityId<'client-task'>('added') };
        const fresh = { ...other, title: 'Revised task' };
        const cancelled = { ...task, status: 'Cancelled' as const };
        const pending = new Subject<ClientTask[]>();
        dietologistService.getTasksForClient.mockReturnValueOnce(of([task, other, retained])).mockReturnValueOnce(pending);
        dietologistService.cancelTask.mockReturnValueOnce(of(cancelled));
        createComponent('client-1');
        component['loadTasks'](2);
        component['cancelTask'](task);
        pending.next([task, fresh, added]);
        pending.complete();
        expect(component['tasks']()).toEqual([cancelled, fresh, retained, added]);
        expect(component['taskPage']()).toBe(2);
    });

    it('updates a server-provided preview immediately while replacing the previous profile refresh', async () => {
        const first = new Subject<ClientSummary>();
        const second = new Subject<ClientSummary>();
        const older = { ...task, id: entityId<'client-task'>('older') };
        dietologistService.getClientProfile
            .mockReturnValueOnce(of(createClient({ taskPreview: [older], openTaskCount: 1 })))
            .mockReturnValueOnce(first)
            .mockReturnValueOnce(second);
        dietologistService.createTask.mockReturnValueOnce(of(task));
        dietologistService.cancelTask.mockReturnValueOnce(of({ ...task, status: 'Cancelled' }));
        createComponent('client-1');
        component['taskModel'].set({ title: task.title, details: '', dueDate: '' });
        await component['submitTaskAsync']();
        expect(component['visibleTasks']()).toEqual([task, older]);
        expect(first.observed).toBe(true);
        component['cancelTask'](task);
        expect(first.observed).toBe(false);
        expect(component['visibleTasks']()).toEqual([older]);
        expect(component['taskCount']().open).toBe(1);
        second.next(createClient({ taskPreview: [], completedTaskCount: 1 }));
        second.complete();
        expect(component['visibleTasks']()).toEqual([]);
        expect(component['taskCount']()).toEqual({ open: 0, done: 1 });
    });
});

describe('Client dashboard editor lifetime', () => {
    it('skips a duplicate request for the applied period', () => {
        createComponent('client-1');
        component['openPanel']('period');
        component['applyDateFilter']();
        fixture.detectChanges();
        expect(dietologistService.getClientDashboard).toHaveBeenCalledOnce();
    });

    it('refreshes the selected task without dropping other rows', () => {
        const { task } = createOverviewScenario();
        const other = { ...task, id: entityId<'client-task'>('other') };
        dietologistService.getTasksForClient.mockReturnValueOnce(of([task, other]));
        createComponent('client-1');
        const updated = { ...task, status: 'Completed' as const };
        component['showTask'](updated);
        expect(component['selectedTask']()).toEqual(updated);
        expect(component['tasks']()).toEqual([updated, other]);
    });

    it('rejects whitespace-only advice without dropping the optional template name', async () => {
        createComponent('client-1');
        component['recommendationModel'].set({ text: '  \t ', templateName: 'Keep' });
        await component['submitRecommendationAsync']();
        expect(component['recommendationModel']()).toEqual({ text: '', templateName: 'Keep' });
        expect(component['recommendationForm'].text().touched()).toBe(true);
        expect(dietologistService.createRecommendation).not.toHaveBeenCalled();
    });

    it.each(['task', 'advice'] as const)('blocks close while saving %s and suppresses a failure after destruction', async action => {
        const request = new Subject<never>();
        const closed = new Subject<void>();
        let canClose: (() => boolean) | undefined;
        dialogService.open.mockImplementationOnce((_template: TemplateRef<unknown>, options: { closePredicate: () => boolean }) => {
            canClose = options.closePredicate;
            return { afterClosed: (): Observable<void> => closed, close: vi.fn() };
        });
        dietologistService.createTask.mockReturnValueOnce(request);
        dietologistService.createRecommendation.mockReturnValueOnce(request);
        createComponent('client-1');
        component['openPanel'](action === 'task' ? 'task' : 'write');
        expect(canClose?.()).toBe(true);
        component['recommendationModel'].set({ text: 'Drink water', templateName: '' });
        component['taskModel'].set({ title: 'Log lunch', details: '', dueDate: '' });
        const saving = action === 'task' ? component['submitTaskAsync']() : component['submitRecommendationAsync']();
        expect(canClose?.()).toBe(false);
        expect(request.observed).toBe(true);
        request.error(new Error('offline'));
        fixture.destroy();
        await saving;
        expect(toastService.error).not.toHaveBeenCalled();
    });
});
