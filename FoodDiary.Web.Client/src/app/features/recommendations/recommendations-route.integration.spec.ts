import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, firstValueFrom, of } from 'rxjs';
import { afterEach, assert, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { waitForAsyncTasksAsync } from '../../../testing/async-testing';
import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { AuthService } from '../../services/auth.service';
import type { ClientTaskHttpResponse } from '../../shared/api/sdk/generated/model/client-task-http-response';
import type { ClientTaskPlanHttpResponse } from '../../shared/api/sdk/generated/model/client-task-plan-http-response';
import type { RecommendationCommentHttpResponse } from '../../shared/api/sdk/generated/model/recommendation-comment-http-response';
import type { RecommendationCommentHttpResponsePagedHttpResponse } from '../../shared/api/sdk/generated/model/recommendation-comment-http-response-paged-http-response';
import type { RecommendationHttpResponse } from '../../shared/api/sdk/generated/model/recommendation-http-response';
import { UserService } from '../../shared/api/user.service';
import { DIETOLOGIST_RELATIONSHIP_ACTIONS } from '../dietologist/contracts/relationship-actions';
import recommendationsRoutes from './recommendations.routes';

const RECOMMENDATIONS_PATH = '/recommendations';
const RECOMMENDATIONS_URL = environment.apiUrls.recommendations;
const TASKS_URL = environment.apiUrls.clientTasks;
const PLAN_URL = `${TASKS_URL}/plan`;
const DIETOLOGIST_ID = 'fb6fc74b-9645-42a9-a3bc-48d30e21c38d';
const CLIENT_ID = '72ba5e43-e29e-4b21-82e8-72956044a11e';
const FIRST_RECOMMENDATION_ID = '090324f0-eec0-4e5d-901a-8bda90381c46';
const SECOND_RECOMMENDATION_ID = 'ff504da4-61fc-4a97-a9c9-11dbd5ba7420';
const FIRST_TASK_ID = '4d275748-886b-434d-8329-0c14ffdfe8c0';
const SECOND_TASK_ID = '4658f792-28ca-4107-8023-d30a70047703';
const COMMENT_ID = '194ca0f0-2c2d-47d9-8ae1-000000000001';
const TIMESTAMP = '2026-05-01T10:15:00Z';
const FIRST_RECOMMENDATION_TEXT = 'Include fruit in breakfast.';
const SECOND_RECOMMENDATION_TEXT = 'Plan something easy for dinner.';
const FIRST_TASK_TITLE = 'Log breakfast today';
const SECOND_TASK_TITLE = 'Plan an afternoon snack';
const COMMENT_PAGE_SIZE = 20;

afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
});

async function renderRecommendationsAsync(url = RECOMMENDATIONS_PATH): Promise<RouterTestingHarness> {
    TestBed.configureTestingModule({
        providers: [
            { provide: AuthService, useValue: { getUserId: (): string => CLIENT_ID } },
            { provide: UserService, useValue: { user: vi.fn(() => ({ timeZoneId: 'America/Los_Angeles' })) } },
            { provide: DIETOLOGIST_RELATIONSHIP_ACTIONS, useValue: { getRelationship: vi.fn(() => of({ status: 'Accepted' })) } },
            provideRouter([{ path: 'recommendations', children: recommendationsRoutes }], withComponentInputBinding()),
            provideTranslateTesting(),
            provideHttpClient(),
            provideHttpClientTesting(),
        ],
    });

    return RouterTestingHarness.create(url);
}

function view(harness: RouterTestingHarness): HTMLElement {
    TestBed.tick();
    harness.detectChanges();
    const root = harness.routeNativeElement;
    if (!(root instanceof HTMLElement)) {
        throw new Error('Expected the recommendations route to be rendered');
    }
    return root;
}

async function changeSelectionAsync(element: Element | null): Promise<string> {
    assert.instanceOf(element, HTMLButtonElement);
    const navigation = firstValueFrom(TestBed.inject(Router).events.pipe(filter(event => event instanceof NavigationEnd)));
    element.click();
    const completed = await navigation;
    return completed.urlAfterRedirects;
}

function expectComments(http: HttpTestingController, recommendationId: string): TestRequest {
    const url = `${RECOMMENDATIONS_URL}/${recommendationId}/comments`;
    return http.expectOne(request => request.method === 'GET' && request.url === url && request.params.get('page') === '1');
}

function deliverComments(request: TestRequest, data: RecommendationCommentHttpResponse[]): void {
    request.flush({
        data,
        page: 1,
        limit: COMMENT_PAGE_SIZE,
        totalPages: 1,
        totalItems: data.length,
    } satisfies RecommendationCommentHttpResponsePagedHttpResponse);
}

const firstTask = {
    id: FIRST_TASK_ID,
    clientUserId: CLIENT_ID,
    dietologistUserId: DIETOLOGIST_ID,
    title: FIRST_TASK_TITLE,
    createdAtUtc: TIMESTAMP,
    dueAtUtc: TIMESTAMP,
    status: 'Open',
    canChangeStatus: true,
    isOverdue: true,
} satisfies ClientTaskHttpResponse;

const secondTask = {
    ...firstTask,
    id: SECOND_TASK_ID,
    title: SECOND_TASK_TITLE,
    dueAtUtc: null,
    status: 'Completed',
    isOverdue: false,
} satisfies ClientTaskHttpResponse;

const author = { dietologistUserId: DIETOLOGIST_ID, createdAtUtc: TIMESTAMP, isRead: false, canComment: true };
const list = [
    { ...author, id: FIRST_RECOMMENDATION_ID, text: FIRST_RECOMMENDATION_TEXT },
    { ...author, id: SECOND_RECOMMENDATION_ID, text: SECOND_RECOMMENDATION_TEXT, isRead: true, hasUnreadReplies: true },
] satisfies RecommendationHttpResponse[];
function loadBase(
    http: HttpTestingController,
    items: RecommendationHttpResponse[] = list,
    scheduled: ClientTaskHttpResponse[] = [],
): TestRequest {
    http.expectOne(r => r.url === RECOMMENDATIONS_URL && r.params.get('archived') === 'false').flush(items);
    const week = http.expectOne(r => r.method === 'GET' && r.url === PLAN_URL && r.params.has('fromUtc') && r.params.has('toUtc'));
    expect(week.request.params.get('limit')).toBe('12');
    week.flush({ nearest: firstTask, hasTasks: true, undated: [secondTask], scheduled } satisfies ClientTaskPlanHttpResponse);
    return week;
}
function loadSelected(http: HttpTestingController, id: string): void {
    http.expectOne(r => r.url === RECOMMENDATIONS_URL && r.params.get('recommendationId') === id).flush(
        list.filter(item => item.id === id),
    );
    http.expectOne(r => r.url === TASKS_URL && r.params.get('recommendationId') === id).flush([]);
}
describe('Recommendations route', () => {
    it('cancels the previous discussion and only acknowledges replies after rendering their page', async () => {
        const path = `${RECOMMENDATIONS_PATH}?recommendationId=`;
        const harness = await renderRecommendationsAsync(path + FIRST_RECOMMENDATION_ID);
        const http = TestBed.inject(HttpTestingController);
        loadBase(http);
        loadSelected(http, FIRST_RECOMMENDATION_ID);
        await waitForAsyncTasksAsync();
        view(harness);
        const first = expectComments(http, FIRST_RECOMMENDATION_ID);
        expect(first.request.params.get('newestFirst')).toBe('true');
        http.expectNone(r => r.method === 'PUT');
        await harness.navigateByUrl(path + SECOND_RECOMMENDATION_ID);
        loadSelected(http, SECOND_RECOMMENDATION_ID);
        await waitForAsyncTasksAsync();
        view(harness);
        expect(first.cancelled).toBe(true);
        deliverComments(expectComments(http, SECOND_RECOMMENDATION_ID), [
            {
                id: COMMENT_ID,
                authorUserId: DIETOLOGIST_ID,
                recommendationId: SECOND_RECOMMENDATION_ID,
                text: 'Dinner reply',
                createdAtUtc: TIMESTAMP,
            },
        ]);
        await waitForAsyncTasksAsync();
        expect(view(harness).textContent).toContain('Dinner reply');
        http.expectOne(
            r =>
                r.method === 'PUT' &&
                r.url === `${RECOMMENDATIONS_URL}/${SECOND_RECOMMENDATION_ID}/read` &&
                r.params.get('lastCommentId') === COMMENT_ID,
        ).flush(null);
        // The reply that arrived during the PUT has not been displayed.
        http.expectOne(r => r.url === RECOMMENDATIONS_URL && r.params.get('recommendationId') === SECOND_RECOMMENDATION_ID).flush([
            { ...list[1], lastCommentId: '194ca0f0-2c2d-47d9-8ae1-000000000002', hasUnreadReplies: true },
        ]);
        await harness.navigateByUrl(RECOMMENDATIONS_PATH);
        expect(view(harness).querySelectorAll('.advice .dot:not([hidden])')).toHaveLength(list.length);
        expect(view(harness).querySelector('fd-recommendation-thread')).toBeNull();
    });
    it('finds a new answer beyond a full read page without loading every discussion', async () => {
        const harness = await renderRecommendationsAsync();
        const http = TestBed.inject(HttpTestingController);
        const items = Array.from({ length: 12 }, (_, index) => ({ ...list[0], id: String(index), isRead: true }));
        loadBase(http, items);
        await waitForAsyncTasksAsync();
        view(harness);
        http.expectOne(
            r =>
                r.url === RECOMMENDATIONS_URL &&
                r.params.get('unreadOnly') === 'true' &&
                r.params.get('limit') === '1' &&
                r.params.get('archived') === 'false',
        ).flush([list[1]]);
        await waitForAsyncTasksAsync();
        expect(view(harness).querySelector('.pill:not([hidden])')?.textContent).toContain('RECOMMENDATIONS.PLAN.HAS_UNREAD');
        expect(view(harness).querySelectorAll('.advice')).toHaveLength(items.length);
    });
});

describe('Recommendation task calendar', () => {
    it('keeps meals on their assigned Sunday and shows the full Monday deadline after a zone change', async () => {
        const harness = await renderRecommendationsAsync(`${RECOMMENDATIONS_PATH}?day=2026-03-08`);
        const http = TestBed.inject(HttpTestingController);
        const scheduled = { ...firstTask, mealDate: '2026-03-08', mealType: 'Lunch', dueAtUtc: '2026-03-09T09:59:59Z' };
        loadBase(http, list, [scheduled]);
        await waitForAsyncTasksAsync();
        const root = view(harness);
        const deadline = root.querySelector('fd-task-week fd-task-deadline');
        assert.instanceOf(deadline, HTMLElement);
        expect(deadline.textContent).toContain('9 Mar 2026');
        expect(deadline.textContent).toContain('02:59');
        expect(root.querySelector('.days button:last-child')?.getAttribute('aria-pressed')).toBe('true');
    });
    it('keeps a Sunday appointment and its time in the client calendar across the DST boundary', async () => {
        const harness = await renderRecommendationsAsync(`${RECOMMENDATIONS_PATH}?day=2026-03-08`);
        const http = TestBed.inject(HttpTestingController);
        const scheduled = { ...firstTask, mealDate: '2026-03-08', mealType: 'Lunch', dueAtUtc: '2026-03-09T06:59:59Z' };
        const week = loadBase(http, list, [scheduled]);
        expect(week.request.params.get('fromUtc')).toBe('2026-03-02T08:00:00.000Z');
        expect(week.request.params.get('toUtc')).toBe('2026-03-09T07:00:00.000Z');
        await waitForAsyncTasksAsync();
        const root = view(harness);
        expect(root.querySelector('.days button:last-child')?.getAttribute('aria-pressed')).toBe('true');
        expect(root.querySelector('fd-task-week fd-task-deadline')?.textContent).toContain('23:59');
        const url = await changeSelectionAsync(root.querySelector('.days button:first-child'));
        expect(url).toBe(`${RECOMMENDATIONS_PATH}?day=2026-03-02`);
        expect(view(harness).querySelector('fd-task-week fd-task-deadline')).toBeNull();
        http.expectNone(request => request.url === TASKS_URL || request.url === PLAN_URL);
    });
    it('can restore the full week without selecting a day and return to today', async () => {
        const harness = await renderRecommendationsAsync(`${RECOMMENDATIONS_PATH}?week=2026-11-01`);
        const http = TestBed.inject(HttpTestingController);
        const week = loadBase(http);
        expect(week.request.params.get('fromUtc')).toBe('2026-10-26T07:00:00.000Z');
        expect(week.request.params.get('toUtc')).toBe('2026-11-02T08:00:00.000Z');
        await waitForAsyncTasksAsync();
        const root = view(harness);
        expect(root.querySelector('.days [aria-pressed="true"]')).toBeNull();
        const url = await changeSelectionAsync(root.querySelector('fd-task-week .nav fd-ui-button:last-child button'));
        expect(url).toBe(RECOMMENDATIONS_PATH);
        view(harness);
        http.match(request => request.url === TASKS_URL && request.params.has('fromUtc')).forEach(read => {
            read.flush([]);
        });
        expect(view(harness).querySelector('.days [aria-current="date"][aria-pressed="true"]')).toBeInstanceOf(HTMLButtonElement);
    });
});

describe('Recommendation task routes', () => {
    it('opens the precise notification task even outside this week and serializes a double click', async () => {
        const harness = await renderRecommendationsAsync(`${RECOMMENDATIONS_PATH}?taskId=${FIRST_TASK_ID}`);
        const http = TestBed.inject(HttpTestingController);
        loadBase(http);
        http.expectOne(r => r.url === TASKS_URL && r.params.get('taskId') === FIRST_TASK_ID).flush([firstTask]);
        await waitForAsyncTasksAsync();
        const page = view(harness);
        expect(page.textContent).toContain(FIRST_TASK_TITLE);
        expect(page.textContent).toContain('RECOMMENDATIONS.PLAN.LATE');
        const action = page.querySelector<HTMLButtonElement>('.actions button');
        expect(action).toBeTruthy();
        action?.click();
        action?.click();
        view(harness);
        const complete = http.expectOne(r => r.method === 'PUT' && r.url === `${TASKS_URL}/${FIRST_TASK_ID}/status`);
        expect(complete.request.body).toEqual({ status: 'Completed', expectedStatusChangedAtUtc: null });
        const stamp = '2026-05-01T11:00:00.123456Z';
        complete.flush({ ...firstTask, status: 'Completed', statusChangedAtUtc: stamp, isOverdue: false });
        await waitForAsyncTasksAsync();
        expect(view(harness).textContent).toContain('RECOMMENDATIONS.PLAN.REOPEN');
        http.expectOne(r => r.url === TASKS_URL && r.params.get('openOnly') === 'true').flush([]);
        await waitForAsyncTasksAsync();
        const reopen = view(harness).querySelector('.hero .actions button');
        assert.instanceOf(reopen, HTMLButtonElement);
        reopen.click();
        view(harness);
        const undo = http.expectOne(r => r.method === 'PUT' && r.url === `${TASKS_URL}/${FIRST_TASK_ID}/status`);
        expect(undo.request.body).toEqual({ status: 'Open', expectedStatusChangedAtUtc: stamp });
        undo.flush({ ...firstTask, statusChangedAtUtc: '2026-05-01T11:02:00Z' });
        await waitForAsyncTasksAsync();
        expect(view(harness).textContent).toContain('RECOMMENDATIONS.PLAN.DONE');
        http.expectOne(r => r.url === TASKS_URL && r.params.get('openOnly') === 'true').flush([firstTask]);
    });
    it('shows archived items without active task controls or a week request', async () => {
        const harness = await renderRecommendationsAsync(`${RECOMMENDATIONS_PATH}?archive=1`);
        const http = TestBed.inject(HttpTestingController);
        http.expectOne(r => r.url === TASKS_URL && r.params.get('archived') === 'true').flush([{ ...firstTask, canChangeStatus: false }]);
        http.expectOne(r => r.url === RECOMMENDATIONS_URL && r.params.get('archived') === 'true').flush([]);
        await waitForAsyncTasksAsync();
        const page = view(harness);
        expect(page.textContent).toContain(FIRST_TASK_TITLE);
        expect(page.querySelector('fd-task-rows [aria-pressed]')).toBeNull();
        http.expectNone(request => request.url === PLAN_URL);
    });
});
