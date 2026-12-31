import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { AuthService } from '../../services/auth.service';
import type { AttentionSignalHttpResponse } from '../../shared/api/sdk/generated/model/attention-signal-http-response';
import type { BulkRecommendationRecipientResultHttpResponse } from '../../shared/api/sdk/generated/model/bulk-recommendation-recipient-result-http-response';
import type { BulkRecommendationResultHttpResponse } from '../../shared/api/sdk/generated/model/bulk-recommendation-result-http-response';
import type { ClientProfileHttpResponse } from '../../shared/api/sdk/generated/model/client-profile-http-response';
import type { ClientTaskHttpResponse } from '../../shared/api/sdk/generated/model/client-task-http-response';
import type { RecommendationHttpResponse } from '../../shared/api/sdk/generated/model/recommendation-http-response';
import type { RecommendationTemplateHttpResponse } from '../../shared/api/sdk/generated/model/recommendation-template-http-response';
import { getStringProperty } from '../../shared/lib/unknown-value.utils';
import { entityId } from '../../shared/models/semantics/entity-id';
import { dietologistRoutes } from './dietologist.routes';
import { createClient } from './pages/clients/dietologist-clients-lib/dietologist-clients.test-data';

const BASE_URL = environment.apiUrls.dietologist;
const CLIENTS_API = `${BASE_URL}/clients`;
const CLIENTS_URL = '/dietologist';
const ATTENTION_API = `${CLIENTS_API}/attention`;
const TEMPLATES_API = `${BASE_URL}/recommendation-templates`;
const BULK_API = `${BASE_URL}/recommendations/bulk`;
const BULK_SECTION = 'fd-bulk-recommendation-dialog';
const TASK_SECTION = '[data-section="tasks"]';
const TASK_CREATE = 'CLIENT_TASKS.FORM.CREATE';
const TASK_CANCEL = 'CLIENT_TASKS.CANCEL';
const TASK_OPEN = 'CLIENT_CARD.OPEN';
const SNOOZE = '[data-testid="snooze"] button';
const RECOMMENDATION_LIST = '[data-section="recommendations"]';
const CREATED_AT = '2026-05-17T09:00:00.000Z';
const NOW = '2026-05-17T12:00:00.000Z';
const SNOOZED_UNTIL = '2026-05-24T12:00:00.000Z';
const CLIENT = createClient({
    firstName: 'Mira',
    permissions: { ...createClient().permissions, shareMeals: false, shareStatistics: true, shareGoals: true },
});
const SECOND_BULK_CLIENT = createClient({
    userId: entityId<'user'>('second-client'),
    invitationId: entityId<'dietologist-invitation'>('second-invitation'),
    firstName: 'Yuri',
    email: 'second-client@example.test',
});
const CLIENT_API = `${CLIENTS_API}/${CLIENT.userId}`;
const CLIENT_URL = `${CLIENTS_URL}/clients/${CLIENT.userId}`;
const TASKS_API = `${CLIENT_API}/tasks`;
const RECOMMENDATIONS_API = `${CLIENT_API}/recommendations`;
const ATTENTION_SIGNAL = {
    id: 'attention-1',
    clientUserId: CLIENT.userId,
    type: 'DiaryInactivity',
    severity: 'High',
    reason: 'NoRecentDiaryEntries',
    detectedAtUtc: CREATED_AT,
} satisfies AttentionSignalHttpResponse;
const TASK = {
    id: 'check-in-1',
    clientUserId: CLIENT.userId,
    dietologistUserId: 'dietologist-1',
    title: 'Check in after lunch',
    details: 'Review the last three meals.',
    dueAtUtc: null,
    status: 'Open',
    isOverdue: false,
    canChangeStatus: true,
    createdAtUtc: CREATED_AT,
} satisfies ClientTaskHttpResponse;
const OTHER_TASK = { ...TASK, id: 'check-in-2', title: 'Keep the activity reminder', statusChangedAtUtc: '2026-05-17T10:05:04.123456Z' };
const TEMPLATE = {
    id: 'protein-template',
    name: 'Protein guide',
    text: 'Include beans at lunch.',
    isArchived: false,
    createdAtUtc: CREATED_AT,
} satisfies RecommendationTemplateHttpResponse;
const RECOMMENDATION = {
    id: 'recommendation-1',
    dietologistUserId: TASK.dietologistUserId,
    text: TEMPLATE.text,
    isRead: false,
    createdAtUtc: CREATED_AT,
} satisfies RecommendationHttpResponse;

let http: HttpTestingController;
const toastSuccess = vi.fn<FdUiToastService['success']>();
const toastError = vi.fn<FdUiToastService['error']>();
const toastInfo = vi.fn<FdUiToastService['info']>();

beforeEach(() => {
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
    const pushState = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
    onTestFinished(() => {
        pushState.mockRestore();
    });
    toastSuccess.mockClear();
    toastError.mockClear();
    toastInfo.mockClear();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            provideRouter([{ path: 'dietologist', children: dietologistRoutes }]),
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: AuthService, useValue: { getUserId: (): string => TASK.dietologistUserId } },
            { provide: FdUiToastService, useValue: { success: toastSuccess, error: toastError, info: toastInfo } },
        ],
    });
    http = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    TestBed.inject(FdUiDialogService).closeAll();
    vi.unstubAllGlobals();
    http.verify();
});

it('keeps an unresolved batch identity after confirming a different recommendation', async () => {
    const harness = await openBulkDirectoryAsync();
    const composer = openBulkComposer(harness);
    const draft = element(composer, 'textarea', HTMLTextAreaElement);
    const recipient = bulkCheckbox(composer, CLIENT.userId);
    const originalText = 'Review the last three meals.';
    const separateText = 'Add an afternoon walk.';

    recipient.click();
    setText(draft, originalText);
    const lost = sendBulkRecommendation(harness, composer);
    const originalKey = expectBulkRequest(lost, [CLIENT.userId], originalText);
    lost.error(new ProgressEvent('error'));
    harness.detectChanges();
    expect(toastError).toHaveBeenCalledExactlyOnceWith('BULK_RECOMMENDATIONS.ERROR');
    expect(recipient.checked).toBe(true);
    expect(draft.value).toBe(originalText);

    setText(draft, separateText);
    const separate = sendBulkRecommendation(harness, composer);
    const separateKey = expectBulkRequest(separate, [CLIENT.userId], separateText);
    expect(separateKey).not.toBe(originalKey);
    completeBulk(separate, separateKey, [deliveredBulkRecipient(CLIENT.userId)]);
    harness.detectChanges();
    expect(composer.isConnected).toBe(false);

    const reopened = openBulkComposer(harness);
    const retainedRecipient = bulkCheckbox(reopened, CLIENT.userId);
    const retainedDraft = element(reopened, 'textarea', HTMLTextAreaElement);
    expect(retainedRecipient.checked).toBe(false);
    expect(retainedDraft.value).toBe('');
    retainedRecipient.click();
    setText(retainedDraft, `  ${originalText}  `);
    const replay = sendBulkRecommendation(harness, reopened);
    const replayKey = expectBulkRequest(replay, [CLIENT.userId], originalText);
    expect(replayKey).toBe(originalKey);
    completeBulk(replay, replayKey, [deliveredBulkRecipient(CLIENT.userId, true)]);
    harness.detectChanges();

    expect(reopened.isConnected).toBe(false);
    expect(toastSuccess).toHaveBeenCalledTimes(2);

    const fresh = openBulkComposer(harness);
    bulkCheckbox(fresh, CLIENT.userId).click();
    setText(element(fresh, 'textarea', HTMLTextAreaElement), originalText);
    const later = sendBulkRecommendation(harness, fresh);
    const laterKey = expectBulkRequest(later, [CLIENT.userId], originalText);
    expect(laterKey).not.toBe(originalKey);
    completeBulk(later, laterKey, [deliveredBulkRecipient(CLIENT.userId)]);
});

it('reviews checked recipients and retries only the recipient who was not sent the recommendation', async () => {
    const harness = await openBulkDirectoryAsync();
    const composer = openBulkComposer(harness);
    const draft = element(composer, 'textarea', HTMLTextAreaElement);
    const first = bulkCheckbox(composer, CLIENT.userId);
    const second = bulkCheckbox(composer, SECOND_BULK_CLIENT.userId);
    const text = 'Keep a regular lunch schedule.';
    first.click();
    second.click();
    setText(draft, text);

    const review = openBulkReview(harness, composer);
    expect(review.textContent).toContain(CLIENT.firstName);
    expect(review.textContent).toContain(SECOND_BULK_CLIENT.firstName);
    expect(review.textContent).toContain(text);
    button(composer, 'DIETOLOGIST.BULK.BACK').click();
    harness.detectChanges();
    http.expectNone(BULK_API);
    expect(first.checked && second.checked).toBe(true);
    expect(draft.value).toBe(text);

    const initial = sendBulkRecommendation(harness, composer);
    const initialKey = expectBulkRequest(initial, [CLIENT.userId, SECOND_BULK_CLIENT.userId], text);
    harness.detectChanges();
    expect(first.disabled && second.disabled && draft.disabled).toBe(true);
    completeBulk(initial, initialKey, [
        deliveredBulkRecipient(CLIENT.userId),
        { clientUserId: SECOND_BULK_CLIENT.userId, succeeded: false, wasAlreadyProcessed: false, errorCode: 'ClientNotFound' },
    ]);
    harness.detectChanges();

    expect(toastError).toHaveBeenCalledExactlyOnceWith('BULK_RECOMMENDATIONS.PARTIAL_ERROR');
    expect(first.checked).toBe(false);
    expect(second.checked).toBe(true);
    expect(draft.value).toBe(text);
    const retry = sendBulkRecommendation(harness, composer);
    const retryKey = expectBulkRequest(retry, [SECOND_BULK_CLIENT.userId], text);
    expect(retryKey).not.toBe(initialKey);
    completeBulk(retry, retryKey, [deliveredBulkRecipient(SECOND_BULK_CLIENT.userId)]);
    harness.detectChanges();
    expect(composer.isConnected).toBe(false);
    expect(toastSuccess).toHaveBeenCalledExactlyOnceWith('BULK_RECOMMENDATIONS.SUCCESS');
});

it('applies the directory attention threshold and lets the dietologist retry a failed snooze', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    onTestFinished(() => {
        vi.useRealTimers();
    });

    const harness = await RouterTestingHarness.create(CLIENTS_URL);
    firstPage(CLIENTS_API).flush([
        { ...CLIENT, firstName: null, lastName: null, email: null, permissions: { ...CLIENT.permissions, shareMeals: true } },
    ]);
    attentionRequest('3').flush([]);
    element(render(harness), '[data-testid="signal-settings"] button', HTMLButtonElement).click();
    harness.detectChanges();
    const inactivityDays = element(document, '#attention-inactivity', HTMLInputElement);
    inactivityDays.value = '5';
    inactivityDays.dispatchEvent(new Event('input', { bubbles: true }));
    element(document, '[data-testid="apply-settings"] button', HTMLButtonElement).click();
    harness.detectChanges();
    attentionRequest('5').flush([ATTENTION_SIGNAL]);
    await harness.fixture.whenStable();
    harness.detectChanges();

    const attention = element(render(harness), '.dietologist-clients__signal', HTMLButtonElement);
    expect(render(harness).textContent).toContain('ATTENTION.UNNAMED_CLIENT');
    expect(attention.textContent).toContain('DIETOLOGIST.ROSTER.REASONS.NoRecentDiaryEntries');
    expect(render(harness).textContent).not.toContain(CLIENT.firstName);

    attention.click();
    harness.detectChanges();
    const detected = element(document, '[role="dialog"] time', HTMLTimeElement);
    const translate = TestBed.inject(TranslateService);
    await firstValueFrom(translate.use('ru'));
    harness.detectChanges();
    expect(detected.textContent).toContain('мая');
    await firstValueFrom(translate.use('en'));
    harness.detectChanges();
    expect(detected.textContent).toContain('May');
    expect(detected.dateTime).toBe(CREATED_AT);
    expect(element(document, '[role="dialog"]', HTMLElement).textContent).toContain('ATTENTION.REASON.NoRecentDiaryEntries');
    element(document, SNOOZE, HTMLButtonElement).click();
    const request = snoozeRequest();
    harness.detectChanges();
    expect(document.querySelector(SNOOZE)).toBeNull();
    expect(element(render(harness), '.dietologist-clients__signal', HTMLButtonElement).disabled).toBe(true);
    unavailable(request);
    harness.detectChanges();

    expect(toastError).toHaveBeenCalledExactlyOnceWith('ATTENTION.ACTION_ERROR');
    expect(render(harness).textContent).toContain('ATTENTION.UNNAMED_CLIENT');
    element(render(harness), '.dietologist-clients__signal', HTMLButtonElement).click();
    harness.detectChanges();
    expect(element(document, SNOOZE, HTMLButtonElement).disabled).toBe(false);
    element(document, SNOOZE, HTMLButtonElement).click();
    snoozeRequest().flush(null);
    harness.detectChanges();

    expect(render(harness).querySelector('.dietologist-clients__signal')).toBeNull();
    expect(document.querySelector(SNOOZE)).toBeNull();
    expect(toastSuccess).toHaveBeenCalledExactlyOnceWith('ATTENTION.SNOOZE_SUCCESS');
});

it('does not request private client resources when the deep link is absent from accepted connections', async () => {
    const unlistedId = 'unlisted-client';
    const unlistedUrl = `${CLIENTS_URL}/clients/${unlistedId}`;
    const harness = await RouterTestingHarness.create(unlistedUrl);
    requestFor('GET', `${CLIENTS_API}/${unlistedId}`).flush(
        { error: 'Dietologist.AccessDenied' },
        { status: HttpStatusCode.Forbidden, statusText: 'Forbidden' },
    );
    http.expectNone(CLIENTS_API);

    const dashboard = render(harness);
    expect(TestBed.inject(Router).url).toBe(unlistedUrl);
    expect(dashboard.textContent).toContain('DIETOLOGIST.CLIENT_DASHBOARD.NOT_FOUND');
    expect(dashboard.querySelector(TASK_SECTION)).toBeNull();
    http.expectNone(candidate => candidate.url.startsWith(`${CLIENTS_API}/${unlistedId}/`) || candidate.url === TEMPLATES_API);
});

it('keeps a failed reminder draft and applies the accepted task states only to its own row', async () => {
    const harness = await openDashboardAsync();
    selectSection(harness, 'tasks');
    const tasks = element(render(harness), TASK_SECTION, HTMLElement);
    const editor = openEditor(harness, 'new-task');
    const title = element(editor, 'input[type="text"]', HTMLInputElement);
    const details = element(editor, 'textarea', HTMLTextAreaElement);
    setText(title, `  ${TASK.title}  `);
    setText(details, `  ${TASK.details}  `);
    harness.detectChanges();

    button(editor, TASK_CREATE).click();
    const first = createTaskRequest();
    const key = first.request.headers.get('Idempotency-Key');
    expect(key).toBeTruthy();
    vi.useFakeTimers();
    try {
        unavailable(first);
        await vi.runOnlyPendingTimersAsync();
        const retry = createTaskRequest();
        expect(retry.request.headers.get('Idempotency-Key')).toBe(key);
        expect(retry.request.body).toEqual(first.request.body);
        expect(toastError).not.toHaveBeenCalled();
        unavailable(retry);
    } finally {
        vi.useRealTimers();
    }
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(toastError).toHaveBeenCalledExactlyOnceWith('CLIENT_TASKS.CREATE_ERROR');
    });
    expect(title.value).toBe(`  ${TASK.title}  `);
    expect(details.value).toBe(`  ${TASK.details}  `);
    expect(tasks.textContent).not.toContain(TASK.title);

    button(editor, TASK_CREATE).click();
    createTaskRequest().flush(TASK);
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(taskRow(tasks, TASK.title).textContent).toContain(TASK_OPEN);
    });
    expect(editor.isConnected).toBe(false);
    expect(element(tasks, '.detail', HTMLElement).textContent).toContain(TASK.details);
    expect(toastSuccess).toHaveBeenCalledExactlyOnceWith('CLIENT_TASKS.CREATED');

    confirmCancellation(harness, tasks);
    const cancellation = requestFor('PUT', `${CLIENTS_API}/tasks/${TASK.id}/cancel`);
    expect(cancellation.request.body).toEqual({ expectedStatusChangedAtUtc: null });
    cancellation.flush({
        ...TASK,
        status: 'Cancelled',
        statusChangedAtUtc: NOW,
    } satisfies ClientTaskHttpResponse);
    harness.detectChanges();

    const cancelled = taskRow(tasks, TASK.title);
    expect(cancelled.textContent).toContain('CLIENT_CARD.CANCELLED');
    expect(element(tasks, '.detail', HTMLElement).textContent).not.toContain(TASK_CANCEL);
    expandTask(harness, taskRow(tasks, OTHER_TASK.title));
    expect(taskRow(tasks, OTHER_TASK.title).textContent).toContain(TASK_OPEN);
    expect(button(element(tasks, '.detail', HTMLElement), TASK_CANCEL).disabled).toBe(false);
});

it('sends the exact reopened task revision and reloads a concurrent completion without cancelling it', async () => {
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { CLIENT_CARD: { PROGRESS: '{{done}} of {{total}}' } });
    await firstValueFrom(translate.use('en'));
    const harness = await openDashboardAsync();
    expect(element(render(harness), 'fd-client-tasks-preview .badge', HTMLElement).textContent.trim()).toBe('0 of 1');
    selectSection(harness, 'tasks');
    const tasks = element(render(harness), TASK_SECTION, HTMLElement);
    const other = taskRow(tasks, OTHER_TASK.title);
    expandTask(harness, other);
    confirmCancellation(harness, tasks);
    const cancellation = requestFor('PUT', `${CLIENTS_API}/tasks/${OTHER_TASK.id}/cancel`);
    expect(cancellation.request.body).toEqual({ expectedStatusChangedAtUtc: OTHER_TASK.statusChangedAtUtc });
    cancellation.flush({ error: 'Dietologist.TaskStatusChanged' }, { status: HttpStatusCode.Conflict, statusText: 'Conflict' });
    flushProfile(CLIENT, { openTaskCount: 0, completedTaskCount: 1 });
    firstPage(TASKS_API, '12').flush([
        { ...OTHER_TASK, status: 'Completed', statusChangedAtUtc: NOW, canChangeStatus: false } satisfies ClientTaskHttpResponse,
    ]);
    harness.detectChanges();
    const completed = taskRow(tasks, OTHER_TASK.title);
    expect(completed.textContent).toContain('CLIENT_CARD.DONE');
    expandTask(harness, completed);
    expect(element(tasks, '.detail', HTMLElement).textContent).not.toContain(TASK_CANCEL);
    expect(toastInfo).toHaveBeenCalledExactlyOnceWith('CLIENT_CARD.TASK_CHANGED');
    expect(toastSuccess).not.toHaveBeenCalled();
    selectSection(harness, 'overview');
    expect(element(render(harness), 'fd-client-tasks-preview .badge', HTMLElement).textContent.trim()).toBe('1 of 1');
});

it('cancels the pending reminder from the previous client and lets the next client save independently', async () => {
    const harness = await openDashboardAsync();
    selectSection(harness, 'tasks');
    const originalTasks = openEditor(harness, 'new-task');
    setText(element(originalTasks, 'input[type="text"]', HTMLInputElement), TASK.title);
    setText(element(originalTasks, 'textarea', HTMLTextAreaElement), TASK.details);
    harness.detectChanges();
    button(originalTasks, TASK_CREATE).click();
    const previous = createTaskRequest();

    const replacement = createClient({
        userId: entityId<'user'>('replacement-client'),
        firstName: 'Nina',
        permissions: { ...createClient().permissions, shareMeals: false },
    });
    const replacementApi = `${CLIENTS_API}/${replacement.userId}`;
    await harness.navigateByUrl(`${CLIENTS_URL}/clients/${replacement.userId}`);
    flushProfile(replacement, { openTaskCount: 0, completedTaskCount: 0 });
    firstPage(`${replacementApi}/recommendations`, '12').flush([]);
    firstPage(`${replacementApi}/tasks`, '12').flush([]);
    http.expectNone(TEMPLATES_API);

    const dashboard = render(harness);
    expect(dashboard.querySelector('.client-title')?.textContent).toContain(replacement.firstName);
    expect(previous.cancelled).toBe(true);
    expect(toastError).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();

    selectSection(harness, 'tasks');
    const replacementTasks = element(dashboard, TASK_SECTION, HTMLElement);
    expect(originalTasks.isConnected).toBe(false);
    const replacementForm = openEditor(harness, 'new-task');
    const title = element(replacementForm, 'input[type="text"]', HTMLInputElement);
    expect(title.value).toBe('');
    expect(element(replacementForm, 'textarea', HTMLTextAreaElement).value).toBe('');
    const nextTask = {
        ...TASK,
        id: 'replacement-task',
        clientUserId: replacement.userId,
        title: 'Review next week',
        details: null,
    } satisfies ClientTaskHttpResponse;
    setText(title, nextTask.title);
    harness.detectChanges();
    button(replacementForm, TASK_CREATE).click();
    const pending = requestFor('POST', `${replacementApi}/tasks`);
    expect(pending.request.body).toEqual({ title: nextTask.title, details: null, dueAtUtc: null });
    pending.flush(nextTask);

    await vi.waitFor(() => {
        harness.detectChanges();
        expect(taskRow(replacementTasks, nextTask.title).textContent).toContain(TASK_OPEN);
    });
    expect(replacementTasks.textContent).not.toContain(TASK.title);
    expect(toastSuccess).toHaveBeenCalledExactlyOnceWith('CLIENT_TASKS.CREATED');
});

it('can reuse a stored recommendation and archive its template without removing the sent recommendation', async () => {
    const harness = await openDashboardAsync();
    selectSection(harness, 'recommendations');
    const dashboard = render(harness);
    const composer = openEditor(harness, 'new-advice');
    const templates = firstPage(TEMPLATES_API);
    expect(templates.request.params.get('search')).toBe('');
    expect(templates.request.params.get('includeArchived')).toBe('false');
    templates.flush([]);
    harness.detectChanges();
    const message = element(composer, 'textarea', HTMLTextAreaElement);
    setText(message, `  ${TEMPLATE.text}  `);
    setText(element(composer, 'input[type="text"]', HTMLInputElement), `  ${TEMPLATE.name}  `);
    harness.detectChanges();

    button(composer, 'RECOMMENDATION_TEMPLATES.SAVE').click();
    const create = requestFor('POST', TEMPLATES_API);
    expect(create.request.body).toEqual({ name: TEMPLATE.name, text: TEMPLATE.text });
    create.flush(TEMPLATE);
    harness.detectChanges();

    setText(message, '');
    button(document.body, TEMPLATE.name).click();
    harness.detectChanges();
    expect(message.value).toBe(TEMPLATE.text);
    button(composer, 'DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.SEND').click();
    const send = requestFor('POST', RECOMMENDATIONS_API);
    expect(send.request.body).toEqual({ text: TEMPLATE.text });
    send.flush(RECOMMENDATION);
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(element(dashboard, RECOMMENDATION_LIST, HTMLElement).textContent).toContain(RECOMMENDATION.text);
    });
    expect(composer.isConnected).toBe(false);
    const comments = requestFor('GET', `${environment.apiUrls.recommendations}/${RECOMMENDATION.id}/comments`);
    expect(comments.request.params.get('newestFirst')).toBe('true');
    comments.flush({ page: 1, limit: 20, data: [], totalPages: 0, totalItems: 0 });
    harness.detectChanges();

    const next = openEditor(harness, 'new-advice');
    expect(element(next, 'textarea', HTMLTextAreaElement).value).toBe('');
    button(document.body, 'RECOMMENDATION_TEMPLATES.ARCHIVE_SHORT').click();
    requestFor('DELETE', `${TEMPLATES_API}/${TEMPLATE.id}`).flush(null);
    harness.detectChanges();

    expect(document.body.textContent).toContain('RECOMMENDATION_TEMPLATES.EMPTY');
    expect(element(dashboard, RECOMMENDATION_LIST, HTMLElement).textContent).toContain(RECOMMENDATION.text);
});

function requestFor(method: string, url: string): TestRequest {
    return http.expectOne(request => request.method === method && request.url === url, `${method} ${url}`);
}

async function openBulkDirectoryAsync(): Promise<RouterTestingHarness> {
    const harness = await RouterTestingHarness.create(CLIENTS_URL);
    firstPage(CLIENTS_API).flush([CLIENT, SECOND_BULK_CLIENT]);
    attentionRequest('3').flush([]);
    harness.detectChanges();
    await harness.fixture.whenStable();
    return harness;
}

function openBulkComposer(harness: RouterTestingHarness): HTMLElement {
    element(render(harness), '[data-testid="clients-bulk"] button', HTMLButtonElement).click();
    harness.detectChanges();
    return element(document, BULK_SECTION, HTMLElement);
}

function bulkCheckbox(composer: ParentNode, clientId: string): HTMLInputElement {
    return element(composer, `#bulk-client-${clientId}`, HTMLInputElement);
}

function openBulkReview(harness: RouterTestingHarness, composer: ParentNode): HTMLElement {
    harness.detectChanges();
    button(composer, 'DIETOLOGIST.BULK.REVIEW').click();
    harness.detectChanges();
    http.expectNone(BULK_API);
    return element(document, 'fd-bulk-recommendation-review', HTMLElement);
}

function sendBulkRecommendation(harness: RouterTestingHarness, composer: ParentNode): TestRequest {
    openBulkReview(harness, composer);
    button(composer, 'BULK_RECOMMENDATIONS.CONFIRM').click();
    return requestFor('POST', BULK_API);
}

function expectBulkRequest(request: TestRequest, clientUserIds: string[], text: string): string {
    const key = getStringProperty(request.request.body, 'idempotencyKey');
    if (key === undefined || key.length === 0) {
        throw new Error('Expected the bulk recommendation request identity');
    }
    const expectedInvitationIds = clientUserIds.map(id => (id === CLIENT.userId ? CLIENT.invitationId : SECOND_BULK_CLIENT.invitationId));
    expect(request.request.body).toEqual({ clientUserIds, text, idempotencyKey: key, expectedInvitationIds });
    return key;
}

function deliveredBulkRecipient(clientUserId: string, wasAlreadyProcessed = false): BulkRecommendationRecipientResultHttpResponse {
    return { clientUserId, succeeded: true, wasAlreadyProcessed, recommendationId: `confirmed-${clientUserId}` };
}

function completeBulk(request: TestRequest, idempotencyKey: string, recipients: BulkRecommendationRecipientResultHttpResponse[]): void {
    request.flush({ idempotencyKey, recipients } satisfies BulkRecommendationResultHttpResponse);
}

function firstPage(url: string, limit = '100'): TestRequest {
    const request = requestFor('GET', url);
    expect(request.request.params.get('page')).toBe('1');
    expect(request.request.params.get('limit')).toBe(limit);
    return request;
}

function attentionRequest(inactivityDays: string): TestRequest {
    const request = requestFor('GET', ATTENTION_API);
    expect(request.request.params.get('inactivityDays')).toBe(inactivityDays);
    expect(request.request.params.get('calorieDeviationPercent')).toBe('25');
    expect(request.request.params.get('sustainedDays')).toBe('3');
    expect(request.request.params.get('weightChangePercent')).toBe('3');
    expect(request.request.params.get('lookbackDays')).toBe('14');
    return request;
}

function snoozeRequest(): TestRequest {
    const request = requestFor('PUT', `${ATTENTION_API}/${ATTENTION_SIGNAL.id}/state`);
    expect(request.request.body).toEqual({
        clientUserId: CLIENT.userId,
        action: 'Snooze',
        snoozedUntilUtc: SNOOZED_UNTIL,
    });
    return request;
}

function createTaskRequest(): TestRequest {
    const request = requestFor('POST', TASKS_API);
    expect(request.request.body).toEqual({ title: TASK.title, details: TASK.details, dueAtUtc: null });
    return request;
}

function unavailable(request: TestRequest): void {
    request.flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service Unavailable' });
}

async function openDashboardAsync(): Promise<RouterTestingHarness> {
    const harness = await RouterTestingHarness.create(CLIENT_URL);
    flushProfile(CLIENT, { openTaskCount: 1, completedTaskCount: 0 });
    harness.detectChanges();
    flushDashboard();
    requestFor('GET', `${CLIENT_API}/goals`).flush({ id: CLIENT.userId, dailyCalorieTarget: 2100 });
    firstPage(RECOMMENDATIONS_API, '12').flush([]);
    firstPage(TASKS_API, '12').flush([OTHER_TASK]);
    http.expectNone(TEMPLATES_API);

    expect(render(harness).querySelector('.client-title')?.textContent).toContain(CLIENT.firstName);
    return harness;
}

function flushProfile(client: typeof CLIENT, counts: Pick<ClientProfileHttpResponse, 'openTaskCount' | 'completedTaskCount'>): void {
    http.expectNone(CLIENTS_API);
    requestFor('GET', `${CLIENTS_API}/${client.userId}`).flush({
        client,
        timeZoneId: 'Asia/Tokyo',
        calendarToday: '2026-05-17',
        signals: [],
        ...counts,
    } satisfies ClientProfileHttpResponse);
}

function selectSection(harness: RouterTestingHarness, section: 'overview' | 'tasks' | 'recommendations'): void {
    element(render(harness), `fd-ui-segmented-toggle button[value="${section}"]`, HTMLButtonElement).click();
    harness.detectChanges();
}

function openEditor(harness: RouterTestingHarness, action: 'new-task' | 'new-advice'): HTMLFormElement {
    element(render(harness), `[data-action="${action}"] button`, HTMLButtonElement).click();
    harness.detectChanges();
    return element(document.body, '[role="dialog"] form', HTMLFormElement);
}

function flushDashboard(): void {
    const request = requestFor('GET', `${CLIENT_API}/dashboard`);
    const params = request.request.params;
    const from = params.get('dateFrom');
    const to = params.get('dateTo');
    expect(from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(to).toBe('2026-05-17');
    request.flush({
        date: from,
        dateTo: to,
        dailyGoal: 2100,
        weeklyCalorieGoal: 14700,
        statistics: { totalCalories: 0, averageProteins: 0, averageFats: 0, averageCarbs: 0, averageFiber: 0 },
        weeklyCalories: [],
        weight: { latest: null, previous: null, desiredWeightKg: null },
        waist: { latest: null, previous: null, desiredWaistCm: null },
        meals: { items: [], total: 0 },
    });
}

function render(harness: RouterTestingHarness): HTMLElement {
    harness.detectChanges();
    if (harness.routeNativeElement === null) {
        throw new Error('Expected the Dietologist route to render');
    }
    return harness.routeNativeElement;
}

function button(host: ParentNode, label: string): HTMLButtonElement {
    const match = Array.from(host.querySelectorAll('button')).find(candidate => candidate.textContent.trim() === label);
    if (match === undefined) {
        throw new Error(`Expected the Dietologist action «${label}»`);
    }
    return match;
}

function taskRow(host: ParentNode, title: string): HTMLElement {
    const match = Array.from(host.querySelectorAll<HTMLElement>('[data-item="task"]')).find(candidate =>
        candidate.textContent.includes(title),
    );
    if (match === undefined) {
        throw new Error(`Expected the reminder «${title}»`);
    }
    return match;
}

function confirmCancellation(harness: RouterTestingHarness, section: HTMLElement): void {
    button(element(section, '.detail', HTMLElement), TASK_CANCEL).click();
    harness.detectChanges();
    const confirmation = element(document.body, 'fd-ui-confirm-dialog', HTMLElement);
    button(confirmation, 'CLIENT_CARD.CANCEL_TASK').click();
}

function expandTask(harness: RouterTestingHarness, row: HTMLElement): void {
    row.click();
    harness.detectChanges();
}

function element<T extends HTMLElement>(host: ParentNode, selector: string, type: new () => T): T {
    const match = host.querySelector(selector);
    if (!(match instanceof type)) {
        throw new Error(`Expected the Dietologist element ${selector}`);
    }
    return match;
}

function setText(control: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    control.value = value;
    control.dispatchEvent(new Event('input', { bubbles: true }));
}
