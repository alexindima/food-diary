import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FdTourService } from 'fd-tour';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { WebmcpScreenRegistry } from 'fd-webmcp';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { AuthService } from '../../services/auth.service';
import { DEVELOPMENT_SCREENS } from '../../shared/development/development-tools';
import type { AttentionSignal, ClientSummary } from '../../shared/models/dietologist.data';
import { utcInstant } from '../../shared/models/semantics/date-value';
import { entityId } from '../../shared/models/semantics/entity-id';
import { DietologistService } from './api/dietologist.service';
import { dietologistRoutes } from './dietologist.routes';
import { createClient } from './pages/clients/dietologist-clients-lib/dietologist-clients.test-data';

const DIRECTORY = '/dietologist';
const RETURN_PAGE = '/other';
const FIRST_CLIENT = createClient({
    userId: entityId<'user'>('fixture-alex'),
    permissions: { ...createClient().permissions, shareMeals: false },
});
const SECOND_CLIENT = createClient({
    userId: entityId<'user'>('fixture-mira'),
    invitationId: entityId<'dietologist-invitation'>('fixture-invitation-mira'),
    firstName: 'Mira',
    permissions: FIRST_CLIENT.permissions,
});
const INACTIVITY_DAYS = 5;
const SIGNAL_CLIENTS = [FIRST_CLIENT, SECOND_CLIENT].map(client => ({
    ...client,
    permissions: { ...client.permissions, shareMeals: true, shareWeight: true },
}));

const ACKNOWLEDGED: AttentionSignal = {
    id: entityId<'attention-signal'>('fixture-acknowledged'),
    clientUserId: FIRST_CLIENT.userId,
    clientDisplayName: 'Acknowledge this client',
    type: 'DiaryInactivity',
    severity: 'Medium',
    reason: 'NoRecentDiaryEntries',
    detectedAtUtc: utcInstant('2026-05-10T10:10:00Z'),
    snoozedUntilUtc: null,
};
const OTHER_SIGNAL: AttentionSignal = {
    ...ACKNOWLEDGED,
    id: entityId<'attention-signal'>('fixture-other-signal'),
    clientUserId: SECOND_CLIENT.userId,
    clientDisplayName: 'Other pending attention',
    type: 'MaterialWeightChange',
    reason: 'MaterialWeightChange',
};
const NEW_SIGNAL: AttentionSignal = {
    ...OTHER_SIGNAL,
    id: entityId<'attention-signal'>('fixture-new-signal'),
    type: 'DiaryInactivity',
    reason: 'NoRecentDiaryEntries',
    clientDisplayName: 'Newly loaded attention',
};

@Component({ template: '<h1>Other test destination</h1>', changeDetection: ChangeDetectionStrategy.OnPush })
class OtherDestinationComponent {}

beforeEach(() => {
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
});

afterEach(() => {
    TestBed.inject(FdUiDialogService).closeAll();
    vi.unstubAllGlobals();
});

type DirectoryMethod = 'getMyClients' | 'getAttentionSignals' | 'setAttentionSignalState' | 'bulkCreateRecommendations';
type DirectoryApi = { [Method in DirectoryMethod]: Mock<DietologistService[Method]> };
type DirectoryFixture = { api: DirectoryApi; registry: WebmcpScreenRegistry; showSuccess: Mock<FdUiToastService['success']> };

function configureDirectory(): DirectoryFixture {
    const registry = new WebmcpScreenRegistry();
    const showSuccess = vi.fn<FdUiToastService['success']>();
    const api: DirectoryApi = {
        getMyClients: vi.fn<DietologistService['getMyClients']>().mockReturnValue(of([FIRST_CLIENT, SECOND_CLIENT])),
        getAttentionSignals: vi.fn<DietologistService['getAttentionSignals']>().mockReturnValue(of([])),
        setAttentionSignalState: vi.fn<DietologistService['setAttentionSignalState']>(),
        bulkCreateRecommendations: vi.fn<DietologistService['bulkCreateRecommendations']>(),
    };
    TestBed.configureTestingModule({
        providers: [
            provideRouter([
                { path: 'dietologist', children: dietologistRoutes },
                { path: 'other', component: OtherDestinationComponent },
            ]),
            provideTranslateTesting(),
            { provide: AuthService, useValue: { getUserId: (): null => null } },
            { provide: DEVELOPMENT_SCREENS, useValue: registry },
            {
                provide: DietologistService,
                useValue: {
                    ...api,
                    getClientProfile: vi.fn<DietologistService['getClientProfile']>().mockReturnValue(of(SECOND_CLIENT)),
                    getTasksForClient: vi.fn<DietologistService['getTasksForClient']>().mockReturnValue(of([])),
                    getRecommendationsForClient: vi.fn<DietologistService['getRecommendationsForClient']>().mockReturnValue(of([])),
                    searchRecommendationTemplates: vi.fn<DietologistService['searchRecommendationTemplates']>().mockReturnValue(of([])),
                },
            },
            { provide: FdUiToastService, useValue: { success: showSuccess, error: vi.fn() } },
        ],
    });
    return { api, registry, showSuccess };
}

function root(harness: RouterTestingHarness): HTMLElement {
    harness.detectChanges();
    const outlet = harness.routeNativeElement;
    if (outlet === null) {
        throw new Error('Expected the dietologist route to be rendered');
    }
    return outlet;
}

function button(parent: ParentNode, label: string): HTMLButtonElement {
    const control = [...parent.querySelectorAll('button')].find(
        candidate => candidate.textContent.trim() === label || candidate.getAttribute('aria-label') === label,
    );
    if (control === undefined) {
        throw new Error(`Expected the directory action ${label}`);
    }
    return control;
}

function action(host: ParentNode, id: string): HTMLButtonElement {
    const control = host.querySelector(`[data-testid="${id}"] button`);
    if (!(control instanceof HTMLButtonElement)) {
        throw new Error(`Missing control ${id}`);
    }
    return control;
}

function openBulkComposer(harness: RouterTestingHarness): HTMLElement {
    action(root(harness), 'clients-bulk').click();
    harness.detectChanges();
    const composer = document.querySelector('fd-bulk-recommendation-dialog');
    if (!(composer instanceof HTMLElement)) {
        throw new Error('Expected the bulk recommendation dialog');
    }
    return composer;
}

function selectUnnamedClient(host: HTMLElement, clientId: string): HTMLInputElement {
    const recipient = host.querySelector(`#bulk-client-${clientId}`);
    if (!(recipient instanceof HTMLInputElement)) {
        throw new Error('Expected the unnamed client to be selectable');
    }
    const label = recipient.labels?.item(0);
    if (!(label instanceof HTMLLabelElement)) {
        throw new Error('Expected the unnamed client label');
    }
    expect(label.textContent.trim()).toBe('ATTENTION.UNNAMED_CLIENT');
    label.click();
    return recipient;
}

function fillDraft(harness: RouterTestingHarness, text: string): void {
    const control = document.querySelector<HTMLTextAreaElement>('fd-bulk-recommendation-dialog textarea');
    if (control === null) {
        throw new Error('Expected the bulk recommendation draft');
    }
    control.value = text;
    control.dispatchEvent(new Event('input', { bubbles: true }));
    harness.detectChanges();
}

function openInactivityFilter(harness: RouterTestingHarness): HTMLInputElement {
    action(root(harness), 'signal-settings').click();
    harness.detectChanges();
    const input = document.querySelector<HTMLInputElement>('#attention-inactivity');
    if (input === null) {
        throw new Error('Expected configurable attention thresholds');
    }
    return input;
}

function applyInactivityFilter(harness: RouterTestingHarness, input: HTMLInputElement, value = String(INACTIVITY_DAYS)): void {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    action(document, 'apply-settings').click();
    harness.detectChanges();
}

function clientRow(harness: RouterTestingHarness, client: ClientSummary): HTMLButtonElement {
    const rows = [...root(harness).querySelectorAll('button.dietologist-clients__card-content')];
    const match = rows.find(row => row.textContent.includes(`${client.firstName} ${client.lastName}`));
    if (!(match instanceof HTMLButtonElement)) {
        throw new Error('Missing client row');
    }
    return match;
}

describe('Dietologist registered directory', () => {
    it('publishes only listed clients, gates an unsaved draft, and opens the selected real dashboard', async () => {
        const { api, registry } = configureDirectory();
        const harness = await RouterTestingHarness.create(DIRECTORY);
        expect(registry.read()).toMatchObject({
            kind: 'dietologist-clients',
            dirty: false,
            actions: { openEntityAsync: true, fillDraft: false },
            data: {
                loading: false,
                items: [
                    { id: FIRST_CLIENT.userId, permissions: FIRST_CLIENT.permissions },
                    { id: SECOND_CLIENT.userId, permissions: SECOND_CLIENT.permissions },
                ],
            },
        });
        expect(clientRow(harness, FIRST_CLIENT).disabled).toBe(false);
        expect(clientRow(harness, SECOND_CLIENT).disabled).toBe(false);
        const open = registry.current()?.openEntityAsync;
        if (open === undefined) {
            throw new Error('Expected the published client navigation action');
        }
        await expect(open('unknown-client')).rejects.toThrow('Client ID is not in the current list');
        expect(TestBed.inject(Router).url).toBe(DIRECTORY);
        const composer = openBulkComposer(harness);
        fillDraft(harness, 'A local recommendation draft');
        expect(registry.read()).toMatchObject({ dirty: true });
        expect(() => {
            registry.prepareNavigation();
        }).toThrow('Unsaved draft exists');
        expect(api.bulkCreateRecommendations).not.toHaveBeenCalled();

        fillDraft(harness, '');
        button(composer, 'COMMON.CANCEL').click();
        harness.detectChanges();
        registry.prepareNavigation();
        await open(SECOND_CLIENT.userId);
        expect(TestBed.inject(Router).url).toBe(`${DIRECTORY}/clients/${SECOND_CLIENT.userId}`);
        expect(root(harness).querySelector('[data-tour-id="client-dashboard-profile"]')).not.toBeNull();
        expect(registry.read()).toMatchObject({
            kind: 'client-dashboard',
            data: { clientId: SECOND_CLIENT.userId, permissions: SECOND_CLIENT.permissions },
        });
        await harness.navigateByUrl(RETURN_PAGE);
        expect(registry.read()).toBeNull();
    });

    it('launches the directory tour with the actual toolbar button', async () => {
        configureDirectory();
        const harness = await RouterTestingHarness.create(DIRECTORY);
        const start = vi.spyOn(TestBed.inject(FdTourService), 'start').mockReturnValue(true);
        button(root(harness), 'DIETOLOGIST.CLIENTS.TOUR.START_TOUR').click();
        expect(start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'dietologist-clients' }), { force: true });
    });
});

describe('Dietologist attention threshold settings', () => {
    it.each(['', '0', '1.5', '31'])('keeps invalid inactivity threshold %j in the dialog and accepts the correction', async value => {
        const { api } = configureDirectory();
        const harness = await RouterTestingHarness.create(DIRECTORY);
        await harness.fixture.whenStable();
        const input = openInactivityFilter(harness);
        applyInactivityFilter(harness, input, value);
        await harness.fixture.whenStable();
        expect(document.querySelector('#attention-inactivity')).toBe(input);
        expect(document.activeElement).toBe(input);
        expect(api.getAttentionSignals).toHaveBeenCalledTimes(1);
        applyInactivityFilter(harness, input);
        await harness.fixture.whenStable();
        expect(document.querySelector('#attention-inactivity')).toBeNull();
        expect(api.getAttentionSignals).toHaveBeenCalledTimes(2);
        expect(api.getAttentionSignals).toHaveBeenLastCalledWith(expect.objectContaining({ inactivityDays: INACTIVITY_DAYS }));
    });

    it.each(['success', 'error'])('cancels outdated threshold reads despite a stale %s', async outcome => {
        const { api } = configureDirectory();
        const stale = new Subject<AttentionSignal[]>();
        api.getMyClients.mockReturnValueOnce(of(SIGNAL_CLIENTS));
        api.getAttentionSignals
            .mockReturnValueOnce(of([]))
            .mockReturnValueOnce(stale)
            .mockReturnValueOnce(of([OTHER_SIGNAL]));
        const harness = await RouterTestingHarness.create(DIRECTORY);
        await harness.fixture.whenStable();
        applyInactivityFilter(harness, openInactivityFilter(harness));
        expect(stale.observed).toBe(true);
        applyInactivityFilter(harness, openInactivityFilter(harness), '7');
        expect(stale.observed).toBe(false);
        if (outcome === 'success') {
            stale.next([]);
            stale.complete();
        } else {
            stale.error(new Error('Late failure'));
        }
        await harness.fixture.whenStable();
        clientRow(harness, SECOND_CLIENT).click();
        expect(root(harness).textContent).toContain('DIETOLOGIST.ROSTER.REASONS.MaterialWeightChange');
        expect(root(harness).textContent).not.toContain('ATTENTION.LOAD_ERROR');
    });
});

describe('Dietologist attention panel recovery', () => {
    it('retries a failed attention request without reloading the usable client directory', async () => {
        const { api } = configureDirectory();
        api.getMyClients.mockReturnValueOnce(of(SIGNAL_CLIENTS));
        api.getAttentionSignals
            .mockReturnValueOnce(throwError(() => new Error('Attention service unavailable')))
            .mockReturnValueOnce(of([OTHER_SIGNAL]));
        const harness = await RouterTestingHarness.create(DIRECTORY);
        await harness.fixture.whenStable();
        const panel = root(harness);
        expect(panel.querySelector('[role="alert"]')?.textContent).toContain('ATTENTION.LOAD_ERROR');
        expect(clientRow(harness, FIRST_CLIENT).disabled).toBe(false);

        action(panel, 'retry-signals').click();
        await harness.fixture.whenStable();
        expect(root(harness).querySelector('[data-testid="retry-signals"]')).toBeNull();
        expect(clientRow(harness, SECOND_CLIENT).querySelector('[data-tag="ALERTS"]')?.textContent).toContain('DIETOLOGIST.ROSTER.ALERTS');
        expect(api.getAttentionSignals).toHaveBeenCalledTimes(2);
        expect(api.getAttentionSignals.mock.calls[0]).toEqual(api.getAttentionSignals.mock.calls[1]);
        expect(api.getMyClients).toHaveBeenCalledOnce();
        expect(clientRow(harness, FIRST_CLIENT).disabled).toBe(false);
    });

    it('keeps an acknowledged signal out of an attention result requested before the change completed', async () => {
        const { api, showSuccess } = configureDirectory();
        api.getMyClients.mockReturnValueOnce(of(SIGNAL_CLIENTS));
        const acknowledgement = new Subject<void>();
        const staleRead = new Subject<AttentionSignal[]>();
        const freshRead = new Subject<AttentionSignal[]>();
        api.getAttentionSignals
            .mockReturnValueOnce(of([ACKNOWLEDGED, OTHER_SIGNAL]))
            .mockReturnValueOnce(staleRead)
            .mockReturnValue(freshRead);
        api.setAttentionSignalState.mockReturnValueOnce(acknowledgement);
        const harness = await RouterTestingHarness.create(DIRECTORY);
        await harness.fixture.whenStable();
        clientRow(harness, FIRST_CLIENT).click();
        const row = root(harness).querySelector('button.dietologist-clients__signal');
        if (!(row instanceof HTMLButtonElement)) {
            throw new Error('Expected the first attention signal');
        }
        row.click();
        harness.detectChanges();
        action(document, 'ack').click();
        expect(api.setAttentionSignalState).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ id: ACKNOWLEDGED.id, clientUserId: ACKNOWLEDGED.clientUserId }),
            'Acknowledge',
            null,
        );
        applyInactivityFilter(harness, openInactivityFilter(harness));
        harness.detectChanges();
        expect(staleRead.observed).toBe(true);
        expect(api.getAttentionSignals).toHaveBeenLastCalledWith(expect.objectContaining({ inactivityDays: INACTIVITY_DAYS }));

        acknowledgement.next();
        acknowledgement.complete();
        harness.detectChanges();
        expect(showSuccess).toHaveBeenCalledExactlyOnceWith('ATTENTION.ACKNOWLEDGE_SUCCESS');
        expect(staleRead.observed).toBe(false);
        staleRead.next([ACKNOWLEDGED, OTHER_SIGNAL]);
        staleRead.complete();
        expect(root(harness).textContent).not.toContain('DIETOLOGIST.ROSTER.REASONS.NoRecentDiaryEntries');
        expect(freshRead.observed).toBe(true);

        freshRead.next([OTHER_SIGNAL, NEW_SIGNAL]);
        freshRead.complete();
        await harness.fixture.whenStable();
        clientRow(harness, SECOND_CLIENT).click();
        expect(root(harness).textContent).toContain('DIETOLOGIST.ROSTER.REASONS.MaterialWeightChange');
        expect(root(harness).textContent).toContain('DIETOLOGIST.ROSTER.REASONS.NoRecentDiaryEntries');
        expect(clientRow(harness, FIRST_CLIENT).querySelector('[data-tag="ALERTS"]')).toBeNull();
        expect(api.getAttentionSignals.mock.calls[1]).toEqual(api.getAttentionSignals.mock.calls[2]);
    });
});

describe('Dietologist bulk review for a client without a name or email', () => {
    it('shows the unnamed recipient, preserves their selection on cancel, and submits only their current invitation and ID', async () => {
        const { api, showSuccess } = configureDirectory();
        const client = createClient({ userId: entityId<'user'>('unnamed-client'), firstName: null, lastName: null, email: null });
        api.getMyClients.mockReturnValueOnce(of([FIRST_CLIENT, client]));
        api.bulkCreateRecommendations.mockImplementationOnce((_ids, _text, idempotencyKey) =>
            of({
                idempotencyKey,
                recipients: [
                    {
                        clientUserId: client.userId,
                        succeeded: true,
                        recommendationId: entityId<'recommendation'>('unnamed-client-recommendation'),
                        wasAlreadyProcessed: false,
                        errorCode: null,
                    },
                ],
            }),
        );
        const harness = await RouterTestingHarness.create(DIRECTORY);
        const initial = openBulkComposer(harness);
        selectUnnamedClient(initial, client.userId);
        const text = 'Try the meal planning suggestions';
        fillDraft(harness, ` ${text} `);
        button(initial, 'COMMON.CANCEL').click();
        harness.detectChanges();
        expect(initial.isConnected).toBe(false);
        expect(api.bulkCreateRecommendations).not.toHaveBeenCalled();
        const host = openBulkComposer(harness);
        const recipient = host.querySelector(`#bulk-client-${client.userId}`);
        if (!(recipient instanceof HTMLInputElement)) {
            throw new Error('Expected the restored selection');
        }
        expect(recipient.checked).toBe(true);
        expect(host.querySelector('textarea')?.value).toBe(` ${text} `);
        const send = button(host, 'DIETOLOGIST.BULK.REVIEW');
        send.click();
        const firstReview = await bulkReviewAsync(harness);
        expect(firstReview.querySelector('.bulk-review__recipients strong')?.textContent).toBe('ATTENTION.UNNAMED_CLIENT');
        expect(firstReview.querySelector('.bulk-review__recipients li span')).toBeNull();
        expect(firstReview.querySelector('.bulk-review__text')?.textContent).toBe(text);

        button(host, 'DIETOLOGIST.BULK.BACK').click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(firstReview.isConnected).toBe(false);
        });
        expect(recipient.checked).toBe(true);
        expect(host.querySelector('textarea')?.value).toBe(` ${text} `);
        expect(api.bulkCreateRecommendations).not.toHaveBeenCalled();

        button(host, 'DIETOLOGIST.BULK.REVIEW').click();
        const reopened = await bulkReviewAsync(harness);
        expect(reopened.querySelector('.bulk-review__recipients strong')?.textContent).toBe('ATTENTION.UNNAMED_CLIENT');
        button(host, 'BULK_RECOMMENDATIONS.CONFIRM').click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(showSuccess).toHaveBeenCalledExactlyOnceWith('BULK_RECOMMENDATIONS.SUCCESS');
        });
        expect(api.bulkCreateRecommendations).toHaveBeenCalledExactlyOnceWith([client.userId], text, expect.any(String), [
            client.invitationId,
        ]);
        expect(host.isConnected).toBe(false);
        const cleared = openBulkComposer(harness);
        expect(cleared.querySelector<HTMLInputElement>(`#bulk-client-${client.userId}`)?.checked).toBe(false);
        expect(cleared.querySelector('textarea')?.value).toBe('');
    });
});

async function bulkReviewAsync(harness: RouterTestingHarness): Promise<HTMLElement> {
    return vi.waitFor(() => {
        harness.detectChanges();
        const review = document.querySelector('fd-bulk-recommendation-review');
        if (!(review instanceof HTMLElement)) {
            throw new Error('Expected the bulk recommendation review');
        }
        return review;
    });
}
