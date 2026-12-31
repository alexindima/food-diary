import { getDebugNode } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormRoot } from '@angular/forms/signals';
import { GuardsCheckEnd, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { filter, firstValueFrom, of, Subject, take } from 'rxjs';
import { afterEach, describe, expect, it, type Mock, onTestFinished, vi } from 'vitest';

import { nutritionMealFixture, nutritionSnapshotFixture } from '../../../testing/nutrition-details.fixtures';
import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { AuthService } from '../../services/auth.service';
import { parseLocalDateInputValue } from '../../shared/lib/local-date.utils';
import type { ClientSummary, ClientTask, DietologistRecommendation } from '../../shared/models/dietologist.data';
import { calendarDate, utcInstant } from '../../shared/models/semantics/date-value';
import { entityId } from '../../shared/models/semantics/entity-id';
import { RecommendationsFacade } from '../recommendations/contracts/recommendation-thread';
import { DietologistService } from './api/dietologist.service';
import { dietologistRoutes } from './dietologist.routes';
import type { DietologistDashboardSnapshot } from './lib/dietologist-dashboard.data';
import { createClient } from './pages/clients/dietologist-clients-lib/dietologist-clients.test-data';

const CLIENTS_URL = '/dietologist';
const FIRST_DASHBOARD_URL = '/dietologist/clients/alex';
const SECOND_DASHBOARD_URL = '/dietologist/clients/mira';
const CONFIRM_DIALOG = 'fd-ui-confirm-dialog';
const CONFIRM_DISCONNECT_ACTION = 'DIETOLOGIST.CLIENT_DASHBOARD.DISCONNECT_CONFIRM';
const CLIENTS_HEADING = 'DIETOLOGIST.CLIENTS.HEADING';
const PROFILE_PERMISSIONS = { ...createClient().permissions, shareMeals: false };
const PROFILE_CALENDAR = { calendarToday: '2026-05-26', timeZoneId: 'UTC', signals: [], openTaskCount: 0, completedTaskCount: 0 };
const FIRST_CLIENT = createClient({
    ...PROFILE_CALENDAR,
    firstName: 'Alex',
    userId: entityId<'user'>('alex'),
    permissions: PROFILE_PERMISSIONS,
});
const SECOND_CLIENT = createClient({
    ...PROFILE_CALENDAR,
    invitationId: entityId<'dietologist-invitation'>('invitation-2'),
    firstName: 'Mira',
    userId: entityId<'user'>('mira'),
    gender: 'Female',
    permissions: PROFILE_PERMISSIONS,
});

afterEach(() => {
    TestBed.inject(FdUiDialogService).closeAll();
    vi.unstubAllGlobals();
});

function setupDashboardRouter(): {
    listClients: Mock<DietologistService['getMyClients']>;
    loadProfile: Mock<DietologistService['getClientProfile']>;
    loadDashboard: Mock<DietologistService['getClientDashboard']>;
    disconnect: Mock<DietologistService['disconnectClient']>;
    createTask: Mock<DietologistService['createTask']>;
    loadRecommendations: Mock<DietologistService['getRecommendationsForClient']>;
    createRecommendation: Mock<DietologistService['createRecommendation']>;
    toastError: Mock<FdUiToastService['error']>;
    toastInfo: Mock<FdUiToastService['info']>;
    toastSuccess: Mock<FdUiToastService['success']>;
} {
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false, addListener: vi.fn(), removeListener: vi.fn() })),
    );
    // The harness owns navigation. A delayed jsdom popstate from a closed overlay can dismiss the next client's editor.
    const pushState = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
    onTestFinished(() => {
        pushState.mockRestore();
    });
    const listClients = vi.fn<DietologistService['getMyClients']>().mockReturnValue(of([FIRST_CLIENT, SECOND_CLIENT]));
    const loadProfile = vi.fn<DietologistService['getClientProfile']>().mockImplementation(clientId => {
        const client = [FIRST_CLIENT, SECOND_CLIENT].find(item => item.userId === clientId);
        if (client === undefined) {
            throw new Error(`Unexpected client ID ${clientId}`);
        }
        return of(client);
    });
    const loadDashboard = vi.fn<DietologistService['getClientDashboard']>();
    const disconnect = vi.fn<DietologistService['disconnectClient']>().mockReturnValue(of(void 0));
    const createTask = vi.fn<DietologistService['createTask']>();
    const loadRecommendations = vi.fn<DietologistService['getRecommendationsForClient']>().mockReturnValue(of([]));
    const createRecommendation = vi.fn<DietologistService['createRecommendation']>();
    const toastError = vi.fn<FdUiToastService['error']>();
    const toastInfo = vi.fn<FdUiToastService['info']>();
    const toastSuccess = vi.fn<FdUiToastService['success']>();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            provideRouter([{ path: 'dietologist', children: dietologistRoutes }]),
            { provide: AuthService, useValue: { getUserId: (): string => 'coach' } },
            {
                provide: RecommendationsFacade,
                useValue: { getCommentPage: vi.fn(() => of({ page: 1, data: [], totalPages: 0, totalItems: 0 })) },
            },
            {
                provide: DietologistService,
                useValue: {
                    getMyClients: listClients,
                    getClientProfile: loadProfile,
                    getClientDashboard: loadDashboard,
                    getAttentionSignals: vi.fn(() => of([])),
                    getTasksForClient: vi.fn(() => of([])),
                    createTask,
                    getRecommendationsForClient: loadRecommendations,
                    createRecommendation,
                    searchRecommendationTemplates: vi.fn(() => of([])),
                    disconnectClient: disconnect,
                },
            },
            { provide: FdUiToastService, useValue: { info: toastInfo, error: toastError, success: toastSuccess } },
        ],
    });
    return {
        listClients,
        loadProfile,
        loadDashboard,
        disconnect,
        createTask,
        loadRecommendations,
        createRecommendation,
        toastError,
        toastInfo,
        toastSuccess,
    };
}

describe('Dietologist dashboard route interactions', () => {
    it('dismisses the original confirmation after client change and away navigation', async () => {
        const { disconnect } = setupDashboardRouter();
        const harness = await RouterTestingHarness.create(FIRST_DASHBOARD_URL);
        openDisconnect(harness);
        expect(document.querySelector(CONFIRM_DIALOG)).not.toBeNull();

        await harness.navigateByUrl(SECOND_DASHBOARD_URL);
        expect(dashboardHost(harness).querySelector('.client-title')?.textContent).toContain('Mira');
        expect(document.querySelector(CONFIRM_DIALOG)).toBeNull();
        expect(disconnect).not.toHaveBeenCalled();

        openDisconnect(harness);
        expect(document.querySelector(CONFIRM_DIALOG)).not.toBeNull();
        await harness.navigateByUrl(CLIENTS_URL);
        expect(dashboardHost(harness).textContent).toContain(CLIENTS_HEADING);
        expect(document.querySelector(CONFIRM_DIALOG)).toBeNull();
        expect(disconnect).not.toHaveBeenCalled();

        await harness.navigateByUrl(SECOND_DASHBOARD_URL);
        openDisconnect(harness);
        const confirmation = document.querySelector(CONFIRM_DIALOG);
        if (confirmation === null) {
            throw new Error('Expected a new disconnect confirmation');
        }
        buttonByLabel(confirmation, CONFIRM_DISCONNECT_ACTION).click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(TestBed.inject(Router).url).toBe(CLIENTS_URL);
        });
        expect(disconnect).toHaveBeenCalledExactlyOnceWith(SECOND_CLIENT.userId, SECOND_CLIENT.invitationId);
    });

    it('updates shared profile labels in place when the application language changes', async () => {
        const { listClients, loadProfile } = setupDashboardRouter();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', {
            USER_MANAGE: { GENDER_OPTIONS: { F: 'Female' }, ACTIVITY_LEVEL_OPTIONS: { MODERATE: 'Moderate' } },
        });
        translate.setTranslation('ru', {
            USER_MANAGE: { GENDER_OPTIONS: { F: 'Женский' }, ACTIVITY_LEVEL_OPTIONS: { MODERATE: 'Умеренный' } },
        });
        await firstValueFrom(translate.use('en'));
        const harness = await RouterTestingHarness.create(SECOND_DASHBOARD_URL);
        actionButton(dashboardHost(harness), 'more').click();
        harness.detectChanges();
        const header = document.body.querySelector('[role="dialog"]');
        expect(header?.textContent).toContain('Female');
        expect(header?.textContent).toContain('Moderate');

        await firstValueFrom(translate.use('ru'));
        harness.detectChanges();
        expect(header?.textContent).toContain('Женский');
        expect(header?.textContent).toContain('Умеренный');
        expect(loadProfile).toHaveBeenCalledExactlyOnceWith(SECOND_CLIENT.userId);
        expect(listClients).not.toHaveBeenCalled();
    });
});

describe('Dietologist dashboard profile', () => {
    it('cancels an earlier profile and loads private sections only for the accepted client', async () => {
        const { listClients, loadProfile, loadRecommendations } = setupDashboardRouter();
        const pending = new Subject<ClientSummary>();
        loadProfile.mockReturnValueOnce(pending);
        const harness = await RouterTestingHarness.create(FIRST_DASHBOARD_URL);
        expect(pending.observed).toBe(true);
        expect(loadRecommendations).not.toHaveBeenCalled();
        await harness.navigateByUrl(SECOND_DASHBOARD_URL);
        expect(pending.observed).toBe(false);
        pending.next(FIRST_CLIENT);
        pending.complete();
        harness.detectChanges();

        expect(listClients).not.toHaveBeenCalled();
        expect(loadProfile.mock.calls).toEqual([[FIRST_CLIENT.userId], [SECOND_CLIENT.userId]]);
        expect(loadRecommendations).toHaveBeenCalledExactlyOnceWith(SECOND_CLIENT.userId, 1, undefined);
        expect(dashboardHost(harness).querySelector('.client-title')?.textContent).toContain('Mira');
        expect(dashboardHost(harness).textContent).not.toContain('Alex');
    });

    it('uses the configured fallback language for meal and serving counts until the active language changes', async () => {
        const { loadProfile, loadDashboard } = setupDashboardRouter();
        const count = 5;
        const meal = nutritionMealFixture({
            items: [{ id: 'soup-item', mealId: 'meal-1', amount: count, recipeId: 'shared-soup', recipeName: 'Tomato soup' }],
        });
        const otherMeals = Array.from({ length: count - 1 }, (_, index) => nutritionMealFixture({ id: `meal-${index + 2}` }));
        loadProfile.mockReturnValueOnce(
            of({ ...FIRST_CLIENT, calendarToday: '2026-10-28', permissions: { ...PROFILE_PERMISSIONS, shareMeals: true } }),
        );
        loadDashboard.mockReturnValue(of(nutritionSnapshotFixture([meal, ...otherMeals])));

        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('ru', {
            DIETOLOGIST: { CLIENT_DASHBOARD: { MEALS: { COUNT_MANY: '{{count}} приёмов', COUNT_OTHER: '{{count}} приёма' } } },
            QUICK_MEAL: { SERVINGS_MANY: 'порций', SERVINGS_OTHER: 'порции' },
        });
        translate.setTranslation('en', {
            DIETOLOGIST: { CLIENT_DASHBOARD: { MEALS: { COUNT_OTHER: '{{count}} meals' } } },
            QUICK_MEAL: { SERVINGS_OTHER: 'servings' },
        });
        await firstValueFrom(translate.setFallbackLang('ru'));
        expect(translate.getCurrentLang()).toBeNull();

        const harness = await RouterTestingHarness.create(FIRST_DASHBOARD_URL);
        selectSection(harness, 'diary');
        checkMealLabels(harness, '5 приёмов', '5 порций');

        await firstValueFrom(translate.use('en'));
        harness.detectChanges();
        checkMealLabels(harness, '5 meals', '5 servings');
    });
});

function checkMealLabels(harness: RouterTestingHarness, count: string, servings: string): void {
    const card = dashboardHost(harness).querySelector('fd-client-diary-meal-list');
    expect(card?.querySelector('.meal-count')?.textContent.trim()).toBe(count);
    expect(card?.querySelector('.ingredient span')?.textContent.trim()).toBe('Tomato soup');
    expect(card?.querySelector('.ingredient strong')?.textContent.trim()).toBe(servings);
}

function openDisconnect(harness: RouterTestingHarness): void {
    disconnectButton(harness).click();
    harness.detectChanges();
}

function actionButton(host: ParentNode, action: string): HTMLButtonElement {
    const button = host.querySelector(`[data-action="${action}"] button`);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Expected client action ${action}`);
    }
    return button;
}

function disconnectButton(harness: RouterTestingHarness): HTMLButtonElement {
    actionButton(dashboardHost(harness), 'more').click();
    harness.detectChanges();
    return actionButton(document.body, 'disconnect');
}

function selectSection(harness: RouterTestingHarness, section: 'diary' | 'tasks' | 'recommendations'): void {
    const selected = dashboardHost(harness).querySelector(`fd-ui-segmented-toggle button[value="${section}"]`);
    if (!(selected instanceof HTMLButtonElement)) {
        throw new Error(`Expected a dashboard tab for ${section}`);
    }
    selected.click();
    harness.detectChanges();
}

function openEditor(harness: RouterTestingHarness, action: 'new-task' | 'new-advice'): HTMLFormElement {
    selectSection(harness, action === 'new-task' ? 'tasks' : 'recommendations');
    actionButton(dashboardHost(harness), action).click();
    harness.detectChanges();
    const form = document.body.querySelector('[role="dialog"] form');
    if (!(form instanceof HTMLFormElement)) {
        throw new Error(`Expected the ${action} dialog form`);
    }
    return form;
}

describe('Dietologist dashboard task ownership', () => {
    it('cancels the old task request when switching clients and keeps only the active client’s saved task', async () => {
        const { createTask, toastSuccess } = setupDashboardRouter();
        const firstSave = new Subject<ClientTask>();
        const secondSave = new Subject<ClientTask>();
        createTask.mockReturnValueOnce(firstSave).mockReturnValueOnce(secondSave);
        const harness = await RouterTestingHarness.create(FIRST_DASHBOARD_URL);
        const firstTitle = 'Log breakfast';
        const secondTitle = 'Track water';

        submitDashboardTask(harness, firstTitle);
        expect(createTask).toHaveBeenCalledExactlyOnceWith(FIRST_CLIENT.userId, { title: firstTitle, details: null, dueAtUtc: null });
        expect(firstSave.observed).toBe(true);

        await harness.navigateByUrl(SECOND_DASHBOARD_URL);
        expect(dashboardHost(harness).querySelector('.client-title')?.textContent).toContain('Mira');
        expect(firstSave.observed).toBe(false);
        submitDashboardTask(harness, secondTitle);
        expect(createTask).toHaveBeenLastCalledWith(SECOND_CLIENT.userId, { title: secondTitle, details: null, dueAtUtc: null });
        expect(secondSave.observed).toBe(true);

        const saved: ClientTask = {
            id: entityId<'client-task'>('saved-task'),
            dietologistUserId: entityId<'user'>('coach'),
            clientUserId: SECOND_CLIENT.userId,
            title: secondTitle,
            details: null,
            dueAtUtc: null,
            status: 'Open',
            isOverdue: false,
            createdAtUtc: utcInstant('2026-05-20T00:00:00Z'),
            statusChangedAtUtc: null,
        };
        firstSave.next({ ...saved, clientUserId: FIRST_CLIENT.userId, title: firstTitle });
        firstSave.complete();
        expect(toastSuccess).not.toHaveBeenCalled();
        secondSave.next(saved);
        secondSave.complete();

        await vi.waitFor(() => {
            harness.detectChanges();
            expect(dashboardHost(harness).querySelector('[data-section="tasks"] [data-item="task"]')?.textContent).toContain(secondTitle);
        });
        expect(dashboardHost(harness).textContent).not.toContain(firstTitle);
        expect(toastSuccess).toHaveBeenCalledExactlyOnceWith('CLIENT_TASKS.CREATED');
    });
});

function submitDashboardTask(harness: RouterTestingHarness, title: string): HTMLInputElement {
    const form = openEditor(harness, 'new-task');
    const input = form.querySelector<HTMLInputElement>('fd-ui-input input');
    if (input === null) {
        throw new Error('Expected the client task form');
    }
    expect(input.value).toBe('');
    expect(input.disabled).toBe(false);
    input.value = title;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    harness.detectChanges();
    form.requestSubmit();
    return input;
}

function recommendationFixture(id: string, text: string): DietologistRecommendation {
    return {
        id: entityId<'recommendation'>(id),
        dietologistUserId: entityId<'user'>('coach'),
        dietologistFirstName: null,
        dietologistLastName: null,
        text,
        isRead: false,
        createdAtUtc: utcInstant('2026-05-20T00:00:00Z'),
        readAtUtc: null,
    };
}

describe('Dietologist dashboard recommendation delivery', () => {
    it('retries the draft and retains the saved recommendation when the initial list arrives late', async () => {
        const { loadRecommendations, createRecommendation, toastError, toastSuccess } = setupDashboardRouter();
        const initialRead = new Subject<DietologistRecommendation[]>();
        const firstSave = new Subject<DietologistRecommendation>();
        const note = 'Check in again next week';
        const saved = recommendationFixture('new-recommendation', note);
        const earlier = {
            ...saved,
            id: entityId<'recommendation'>('earlier-recommendation'),
            createdAtUtc: utcInstant('2026-05-19T00:00:00Z'),
            text: 'Earlier recommendation',
        };
        loadRecommendations.mockReturnValueOnce(initialRead);
        createRecommendation.mockReturnValueOnce(firstSave).mockReturnValueOnce(of(saved));

        const harness = await RouterTestingHarness.create(FIRST_DASHBOARD_URL);
        const host = dashboardHost(harness);
        const form = openEditor(harness, 'new-advice');
        const initial = recommendationFields(form);
        const formRoot = getDebugNode(form)?.injector.get(FormRoot);
        if (formRoot === undefined) {
            throw new Error('Expected the recommendation form binding');
        }
        expect(initialRead.observed).toBe(true);

        enterRecommendation(harness, initial.draft, '   ');
        initial.send.click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(recommendationFields(form).draft.value).toBe('');
            expect(formRoot.fieldTree()().submitting()).toBe(false);
        });
        expect(createRecommendation).not.toHaveBeenCalled();

        const { draft } = recommendationFields(form);
        enterRecommendation(harness, draft, `  ${note}  `);
        const { send } = recommendationFields(form);
        expect(formRoot.fieldTree()().valid()).toBe(true);
        expect(send.disabled).toBe(false);
        send.click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(createRecommendation).toHaveBeenCalledOnce();
            expect(firstSave.observed).toBe(true);
            expect(send.disabled).toBe(true);
        });
        expect(draft.disabled).toBe(true);
        send.click();
        expect(createRecommendation).toHaveBeenCalledExactlyOnceWith(FIRST_CLIENT.userId, { text: note });

        firstSave.error(new Error('Recommendation delivery unavailable'));
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(send.disabled).toBe(false);
            expect(formRoot.fieldTree()().submitting()).toBe(false);
        });
        expect(draft.value).toBe(`  ${note}  `);
        expect(toastError).toHaveBeenCalledExactlyOnceWith('DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.SEND_ERROR');

        send.click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(draft.isConnected).toBe(false);
            expect(recommendationTexts(host)).toEqual([note]);
        });
        expect(createRecommendation.mock.calls).toEqual([
            [FIRST_CLIENT.userId, { text: note }],
            [FIRST_CLIENT.userId, { text: note }],
        ]);

        expect(initialRead.observed).toBe(true);
        initialRead.next([saved, earlier]);
        initialRead.complete();
        harness.detectChanges();
        expect(recommendationTexts(host)).toEqual([note, earlier.text]);
        expect(toastSuccess).toHaveBeenCalledExactlyOnceWith('DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.SENT');
    });
});

function enterRecommendation(harness: RouterTestingHarness, draft: HTMLTextAreaElement, value: string): void {
    draft.value = value;
    draft.dispatchEvent(new Event('input', { bubbles: true }));
    harness.detectChanges();
}

it.each(['task', 'advice'] as const)('keeps a late %s error and draft out of the next client’s dialog', async kind => {
    const { createTask, createRecommendation, toastError, toastSuccess } = setupDashboardRouter();
    const oldTask = new Subject<ClientTask>();
    const oldRecommendation = new Subject<DietologistRecommendation>();
    const activeTask = new Subject<ClientTask>();
    const activeRecommendation = new Subject<DietologistRecommendation>();
    createTask.mockReturnValueOnce(oldTask).mockReturnValueOnce(activeTask);
    createRecommendation.mockReturnValueOnce(oldRecommendation).mockReturnValueOnce(activeRecommendation);
    const previous = kind === 'task' ? oldTask : oldRecommendation;
    const current = kind === 'task' ? activeTask : activeRecommendation;
    const harness = await RouterTestingHarness.create(FIRST_DASHBOARD_URL);

    function submitDraft(value: string): HTMLInputElement | HTMLTextAreaElement {
        if (kind === 'task') {
            return submitDashboardTask(harness, value);
        }
        const { draft, send } = recommendationFields(openEditor(harness, 'new-advice'));
        expect(draft.value).toBe('');
        expect(draft.disabled).toBe(false);
        enterRecommendation(harness, draft, value);
        send.click();
        return draft;
    }

    const previousDraft = submitDraft('Review breakfast');
    await vi.waitFor(() => {
        expect(previous.observed).toBe(true);
    });

    let responseWasPending = false;
    // Settle the old request between route activation and handling the form rejection.
    TestBed.inject(Router)
        .events.pipe(
            filter(event => event instanceof GuardsCheckEnd && event.urlAfterRedirects === SECOND_DASHBOARD_URL),
            take(1),
        )
        .subscribe(() => {
            responseWasPending = previous.observed;
            previous.error(new Error('Previous client service unavailable'));
        });
    await harness.navigateByUrl(SECOND_DASHBOARD_URL);
    expect(responseWasPending).toBe(true);
    expect(previousDraft.isConnected).toBe(false);
    expect(dashboardHost(harness).querySelector('.client-title')?.textContent).toContain('Mira');
    expect(toastError).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();

    const nextDraft = 'Review water intake';
    submitDraft(nextDraft);
    await vi.waitFor(() => {
        expect(current.observed).toBe(true);
    });
    if (kind === 'task') {
        expect(createTask).toHaveBeenLastCalledWith(SECOND_CLIENT.userId, { title: nextDraft, details: null, dueAtUtc: null });
    } else {
        expect(createRecommendation).toHaveBeenLastCalledWith(SECOND_CLIENT.userId, { text: nextDraft });
    }

    current.error(new Error('Active client service unavailable'));
    await vi.waitFor(() => {
        TestBed.tick();
        expect(toastError).toHaveBeenCalledExactlyOnceWith(
            kind === 'task' ? 'CLIENT_TASKS.CREATE_ERROR' : 'DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.SEND_ERROR',
        );
        const field = kind === 'task' ? 'fd-ui-input input' : 'textarea';
        const activeDraft = document.body.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[role="dialog"] form ${field}`);
        expect(activeDraft?.value).toBe(nextDraft);
        expect(activeDraft?.disabled).toBe(false);
    });
});

function recommendationFields(form: HTMLFormElement): { draft: HTMLTextAreaElement; send: HTMLButtonElement } {
    const draft = form.querySelector('textarea');
    const send = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (draft === null || send === null) {
        throw new Error('Expected the client recommendation form');
    }
    return { draft, send };
}

function recommendationTexts(host: HTMLElement): string[] {
    return Array.from(host.querySelectorAll('[data-section="recommendations"] [data-item="advice"] strong'), item =>
        item.textContent.trim(),
    );
}

describe('Dietologist dashboard initial recommendation ownership', () => {
    it.each([false, true])('gates the discussion’s meal link on current meal sharing (%s)', async shareMeals => {
        const { loadProfile, loadDashboard, loadRecommendations } = setupDashboardRouter();
        const meal = nutritionMealFixture({ id: 'lunch' });
        const topic = {
            ...recommendationFixture('menu-review', 'Review lunch'),
            linkedMealDate: calendarDate('2026-10-28'),
            linkedMealId: entityId<'meal'>('lunch'),
            hasUnreadReplies: true,
        };
        loadProfile.mockReturnValueOnce(
            of({
                ...FIRST_CLIENT,
                calendarToday: '2026-10-28',
                permissions: { ...PROFILE_PERMISSIONS, shareMeals },
            }),
        );
        loadRecommendations.mockReturnValueOnce(of([topic]));
        loadDashboard.mockReturnValue(of(nutritionSnapshotFixture([meal])));
        const harness = await RouterTestingHarness.create(FIRST_DASHBOARD_URL);
        selectSection(harness, 'recommendations');
        const host = dashboardHost(harness);
        const row = host.querySelector<HTMLButtonElement>('[data-item="advice"]');
        expect(row?.querySelector('.unread')).toBeTruthy();
        row?.click();
        harness.detectChanges();
        expect(host.querySelector('fd-recommendation-thread')).toBeTruthy();
        const link = host.querySelector<HTMLButtonElement>('.detail fd-client-meal-link button');
        if (!shareMeals) {
            expect(link).toBeNull();
            expect(loadDashboard).not.toHaveBeenCalled();
            return;
        }
        expect(link?.textContent).toContain('CLIENT_CARD.MEAL');
        link?.click();
        harness.detectChanges();
        expect(host.querySelector('fd-client-diary-meal-list')).toBeTruthy();
        expect(loadDashboard).toHaveBeenLastCalledWith(
            FIRST_CLIENT.userId,
            expect.objectContaining({
                dateFrom: parseLocalDateInputValue(topic.linkedMealDate),
                dateTo: parseLocalDateInputValue(topic.linkedMealDate),
            }),
        );
    });

    it.each(['success', 'error'] as const)('keeps only the active client’s recommendation after a late initial %s', async outcome => {
        const { loadRecommendations } = setupDashboardRouter();
        const pendingRead = new Subject<DietologistRecommendation[]>();
        const current = recommendationFixture('mira-current-note', 'Plan the next check-in');
        loadRecommendations.mockReturnValueOnce(pendingRead).mockReturnValueOnce(of([current]));

        const harness = await RouterTestingHarness.create(FIRST_DASHBOARD_URL);
        const firstHost = dashboardHost(harness);
        selectSection(harness, 'recommendations');
        expect(firstHost.querySelector('.client-title')?.textContent).toContain('Alex');
        expect(pendingRead.observed).toBe(true);
        expect(recommendationTexts(firstHost)).toEqual([]);

        await harness.navigateByUrl(SECOND_DASHBOARD_URL);
        const activeHost = dashboardHost(harness);
        selectSection(harness, 'recommendations');
        expect(activeHost).toBe(firstHost);
        expect(activeHost.querySelector('.client-title')?.textContent).toContain('Mira');
        expect(pendingRead.observed).toBe(false);
        expect(loadRecommendations.mock.calls).toEqual([
            [FIRST_CLIENT.userId, 1, undefined],
            [SECOND_CLIENT.userId, 1, undefined],
        ]);
        expect(recommendationTexts(activeHost)).toEqual([current.text]);

        if (outcome === 'success') {
            pendingRead.next([{ ...current, id: entityId<'recommendation'>('alex-old-note'), text: 'Previous client’s private note' }]);
            pendingRead.complete();
        } else {
            pendingRead.error(new Error('Previous client’s recommendations are unavailable'));
        }
        harness.detectChanges();

        expect(recommendationTexts(activeHost)).toEqual([current.text]);
        expect(activeHost.textContent).not.toContain('DIETOLOGIST.CLIENT_DASHBOARD.PARTIAL_LOAD_ERROR');
    });
});

describe('Dietologist dashboard first read', () => {
    it('displays the period summary while recommendations are still loading', async () => {
        const { loadProfile, loadDashboard, loadRecommendations } = setupDashboardRouter();
        const calories = 180;
        const recommendations = new Subject<DietologistRecommendation[]>();
        loadProfile.mockReturnValueOnce(of({ ...FIRST_CLIENT, permissions: { ...PROFILE_PERMISSIONS, shareStatistics: true } }));
        loadRecommendations.mockReturnValueOnce(recommendations);
        loadDashboard.mockReturnValueOnce(of(dashboardSnapshot(calories)));

        const harness = await RouterTestingHarness.create(FIRST_DASHBOARD_URL);

        expect(recommendations.observed).toBe(true);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(statisticsText(dashboardHost(harness))).toContain(String(calories));
        });
        expect(recommendations.observed).toBe(true);
        expect(loadDashboard).toHaveBeenCalledOnce();
    });
});

describe('Dietologist dashboard period retry', () => {
    it.each(['initial period', 'selected period'] as const)('retries the exact failed %s from the rendered date form', async failure => {
        const { listClients, loadProfile, loadDashboard, toastError } = setupDashboardRouter();
        const initialCalories = 140;
        const recoveredCalories = 260;
        const unavailable = new Subject<DietologistDashboardSnapshot>();
        const recovery = new Subject<DietologistDashboardSnapshot>();
        const firstAttempt = failure === 'initial period';
        loadProfile.mockReturnValueOnce(of({ ...FIRST_CLIENT, permissions: { ...PROFILE_PERMISSIONS, shareStatistics: true } }));
        if (!firstAttempt) {
            loadDashboard.mockReturnValueOnce(of(dashboardSnapshot(initialCalories)));
        }
        loadDashboard.mockReturnValueOnce(unavailable).mockReturnValueOnce(recovery);

        const harness = await RouterTestingHarness.create(FIRST_DASHBOARD_URL);
        const host = dashboardHost(harness);
        if (!firstAttempt) {
            expect(statisticsText(host)).toContain(String(initialCalories));
            buttonByLabel(openPeriod(harness), 'DIETOLOGIST.CLIENT_DASHBOARD.DATE_FILTER.LAST_14').click();
            harness.detectChanges();
        }
        const attemptsBeforeRetry = firstAttempt ? 1 : 2;
        expect(loadDashboard).toHaveBeenCalledTimes(attemptsBeforeRetry);
        expect(unavailable.observed).toBe(true);
        const failedPeriod = loadDashboard.mock.calls.at(-1);
        unavailable.error(new Error('Shared dashboard unavailable'));
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(buttonByLabel(host, 'CLIENT_CARD.RETRY').closest('fd-ui-button')?.hasAttribute('hidden')).toBe(false);
            expect(toastError).toHaveBeenCalledExactlyOnceWith('DIETOLOGIST.CLIENT_DASHBOARD.PARTIAL_LOAD_ERROR');
        });

        const apply = buttonByLabel(openPeriod(harness), 'DIETOLOGIST.CLIENT_DASHBOARD.DATE_FILTER.APPLY');
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(apply.disabled).toBe(false);
        });
        apply.click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(loadDashboard).toHaveBeenCalledTimes(attemptsBeforeRetry + 1);
        });
        expect(loadDashboard.mock.calls.at(-1)).toEqual(failedPeriod);
        expect(recovery.observed).toBe(true);
        expect(apply.isConnected).toBe(true);
        apply.click();
        harness.detectChanges();
        expect(loadDashboard).toHaveBeenCalledTimes(attemptsBeforeRetry + 1);

        recovery.next(dashboardSnapshot(recoveredCalories));
        recovery.complete();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(statisticsText(host)).toContain(String(recoveredCalories));
            expect(apply.isConnected).toBe(false);
        });
        expect(buttonByLabel(host, 'CLIENT_CARD.RETRY').closest('fd-ui-button')?.hasAttribute('hidden')).toBe(true);
        buttonByLabel(openPeriod(harness), 'DIETOLOGIST.CLIENT_DASHBOARD.DATE_FILTER.APPLY').click();
        harness.detectChanges();
        expect(loadDashboard).toHaveBeenCalledTimes(attemptsBeforeRetry + 1);
        expect(loadProfile).toHaveBeenCalledExactlyOnceWith(FIRST_CLIENT.userId);
        expect(listClients).not.toHaveBeenCalled();
    });
});

function openPeriod(harness: RouterTestingHarness): HTMLElement {
    const button = dashboardHost(harness).querySelector('fd-client-nutrition-period button');
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error('Expected a period picker');
    }
    button.click();
    harness.detectChanges();
    const dialog = document.body.querySelector('[role="dialog"]');
    if (!(dialog instanceof HTMLElement)) {
        throw new Error('Expected the period editor');
    }
    return dialog;
}

function dashboardSnapshot(totalCalories: number): DietologistDashboardSnapshot {
    return {
        date: '2026-05-19',
        dateTo: '2026-05-26',
        dailyGoal: 2000,
        weeklyCalorieGoal: 14000,
        statistics: { totalCalories, averageProteins: 0, averageFats: 0, averageCarbs: 0, averageFiber: 0 },
        weeklyCalories: [{ date: '2026-05-26', calendarDate: '2026-05-26', calories: totalCalories, hasMeals: true }],
        weight: { latest: null, previous: null, desiredWeightKg: null },
        waist: { latest: null, previous: null, desiredWaistCm: null },
        meals: { items: [], total: 0 },
    };
}

function statisticsText(host: HTMLElement): string {
    return host.querySelector('fd-client-nutrition-trend .average')?.textContent ?? '';
}

function buttonByLabel(host: ParentNode, label: string): HTMLButtonElement {
    const button = Array.from(host.querySelectorAll('button')).find(item => item.textContent.trim().endsWith(label));
    if (button === undefined) {
        throw new Error(`Expected dashboard button ${label}`);
    }
    return button;
}

function dashboardHost(harness: RouterTestingHarness): HTMLElement {
    if (harness.routeNativeElement === null) {
        throw new Error('Expected the Dietologist route outlet to be populated');
    }
    return harness.routeNativeElement;
}

describe('Dietologist dashboard disconnect lifecycle', () => {
    it('opens one confirmation for rapid repeat activation and can be opened later after canceling', async () => {
        const { disconnect } = setupDashboardRouter();
        const harness = await RouterTestingHarness.create(FIRST_DASHBOARD_URL);
        const button = disconnectButton(harness);
        button.click();
        button.click();
        harness.detectChanges();

        expect(document.querySelectorAll(CONFIRM_DIALOG)).toHaveLength(1);
        buttonByLabel(disconnectDialog(), 'COMMON.CANCEL').click();
        harness.detectChanges();
        expect(document.querySelector(CONFIRM_DIALOG)).toBeNull();
        expect(disconnect).not.toHaveBeenCalled();

        openDisconnect(harness);
        expect(document.querySelectorAll(CONFIRM_DIALOG)).toHaveLength(1);
    });

    it('opens the client from the actual directory and locks disconnect through a failed request until retry', async () => {
        const { listClients, disconnect, toastError, toastInfo } = setupDashboardRouter();
        const pendingDisconnect = new Subject<void>();
        disconnect.mockReturnValueOnce(pendingDisconnect);
        const harness = await RouterTestingHarness.create(CLIENTS_URL);
        const router = TestBed.inject(Router);
        const choose = Array.from(
            dashboardHost(harness).querySelectorAll<HTMLButtonElement>('button.dietologist-clients__card-content'),
        ).find(button => button.textContent.includes('Alex Ivanov'));
        if (choose === undefined) {
            throw new Error('Expected the first client in the actual directory');
        }
        choose.click();
        harness.detectChanges();
        const openClient = dashboardHost(harness).querySelector<HTMLButtonElement>(
            'fd-ui-card[aria-label="Alex Ivanov"] [data-testid=client-open] button',
        );
        if (openClient === null) {
            throw new Error('Missing open action in selected client preview');
        }
        openClient.click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(router.url).toBe(FIRST_DASHBOARD_URL);
            expect(dashboardHost(harness).querySelector('.client-title')?.textContent).toContain('Alex');
        });

        openDisconnect(harness);
        buttonByLabel(disconnectDialog(), CONFIRM_DISCONNECT_ACTION).click();
        harness.detectChanges();
        expect(disconnect).toHaveBeenCalledExactlyOnceWith(FIRST_CLIENT.userId, FIRST_CLIENT.invitationId);
        expect(document.querySelector(CONFIRM_DIALOG)).toBeNull();
        const action = disconnectButton(harness);
        expect(action.disabled).toBe(true);
        action.click();
        harness.detectChanges();
        expect(document.querySelector(CONFIRM_DIALOG)).toBeNull();

        pendingDisconnect.error(new Error('Disconnect unavailable'));
        harness.detectChanges();
        expect(router.url).toBe(FIRST_DASHBOARD_URL);
        expect(toastError).toHaveBeenCalledExactlyOnceWith('DIETOLOGIST.CLIENT_DASHBOARD.DISCONNECT_ERROR');
        expect(toastInfo).not.toHaveBeenCalled();
        expect(action.disabled).toBe(false);

        listClients.mockReturnValue(of([SECOND_CLIENT]));
        openDisconnect(harness);
        buttonByLabel(disconnectDialog(), CONFIRM_DISCONNECT_ACTION).click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(router.url).toBe(CLIENTS_URL);
            expect(dashboardHost(harness).querySelector('h1')?.textContent).toContain(CLIENTS_HEADING);
        });
        expect(dashboardHost(harness).querySelector('fd-ui-card[aria-label="Alex Ivanov"]')).toBeNull();
        expect(dashboardHost(harness).querySelector('fd-ui-card[aria-label="Mira Ivanov"]')).not.toBeNull();
        expect(disconnect.mock.calls).toEqual([
            [FIRST_CLIENT.userId, FIRST_CLIENT.invitationId],
            [FIRST_CLIENT.userId, FIRST_CLIENT.invitationId],
        ]);
        expect(toastInfo).toHaveBeenCalledExactlyOnceWith('DIETOLOGIST.CLIENT_DASHBOARD.DISCONNECTED');
    });
});

describe('Dietologist dashboard disconnect ownership', () => {
    it('cancels the first client request on route change without leaving the new dashboard or locking its action', async () => {
        const { disconnect, toastInfo, toastError } = setupDashboardRouter();
        const pendingDisconnect = new Subject<void>();
        disconnect.mockReturnValueOnce(pendingDisconnect);
        const harness = await RouterTestingHarness.create(FIRST_DASHBOARD_URL);
        openDisconnect(harness);
        buttonByLabel(disconnectDialog(), CONFIRM_DISCONNECT_ACTION).click();
        expect(pendingDisconnect.observed).toBe(true);
        expect(disconnect).toHaveBeenCalledExactlyOnceWith(FIRST_CLIENT.userId, FIRST_CLIENT.invitationId);

        await harness.navigateByUrl(SECOND_DASHBOARD_URL);
        expect(pendingDisconnect.observed).toBe(false);
        pendingDisconnect.next(undefined);
        pendingDisconnect.complete();
        harness.detectChanges();
        expect(TestBed.inject(Router).url).toBe(SECOND_DASHBOARD_URL);
        expect(dashboardHost(harness).querySelector('.client-title')?.textContent).toContain('Mira');
        expect(toastInfo).not.toHaveBeenCalled();
        expect(toastError).not.toHaveBeenCalled();

        const action = disconnectButton(harness);
        expect(action.disabled).toBe(false);
        action.click();
        harness.detectChanges();
        expect(document.querySelectorAll(CONFIRM_DIALOG)).toHaveLength(1);
    });
});

function disconnectDialog(): HTMLElement {
    const dialog = document.querySelector<HTMLElement>(CONFIRM_DIALOG);
    if (dialog === null) {
        throw new Error('Expected the client disconnect confirmation');
    }
    return dialog;
}
