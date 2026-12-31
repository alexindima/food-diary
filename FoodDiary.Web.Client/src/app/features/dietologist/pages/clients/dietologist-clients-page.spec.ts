import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import type { Observable } from 'rxjs';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { AttentionSignal, BulkRecommendationResult } from '../../../../shared/models/dietologist.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId, optionalEntityId } from '../../../../shared/models/semantics/entity-id';
import { BulkRecommendationReviewComponent } from '../../dialogs/bulk-recommendation-review/bulk-recommendation-review';
import { DietologistFacade } from '../../lib/dietologist.facade';
import { createClient } from './dietologist-clients-lib/dietologist-clients.test-data';
import { DietologistClientsPageComponent } from './dietologist-clients-page';

let fixture: ComponentFixture<DietologistClientsPageComponent>;
let component: DietologistClientsPageComponent;
let dietologistService: {
    getMyClients: ReturnType<typeof vi.fn>;
    getAttentionSignals: ReturnType<typeof vi.fn>;
    setAttentionSignalState: ReturnType<typeof vi.fn>;
    bulkCreateRecommendations: ReturnType<typeof vi.fn>;
};
let router: { navigate: ReturnType<typeof vi.fn> };
let dialogService: { open: ReturnType<typeof vi.fn> };

const attentionSignal: AttentionSignal = {
    id: entityId<'attention-signal'>('signal-1'),
    clientUserId: entityId<'user'>('client-1'),
    clientDisplayName: 'QA client',
    type: 'MaterialWeightChange',
    severity: 'High',
    reason: 'MaterialWeightChange',
    detectedAtUtc: utcInstant('2026-10-02T12:00:00Z'),
    snoozedUntilUtc: null,
};

beforeEach(() => {
    dietologistService = {
        getMyClients: vi.fn(() => of([createClient()])),
        getAttentionSignals: vi.fn(() => of([])),
        setAttentionSignalState: vi.fn(() => of(undefined)),
        bulkCreateRecommendations: vi.fn(),
    };
    router = {
        navigate: vi.fn().mockResolvedValue(true),
    };
    dialogService = { open: vi.fn(() => ({ afterClosed: (): Observable<boolean> => of(false) })) };
});

describe('Dietologist bulk recommendation validation reset', () => {
    it('resets touched validation after sending successfully so the cleared draft has no visible error', () => {
        prepareBulkRecommendation();
        component['bulkForm'].text().markAsTouched();
        dietologistService.bulkCreateRecommendations.mockReturnValueOnce(
            of({
                idempotencyKey: 'sent-key',
                recipients: [bulkRecipient('client-1', true), bulkRecipient('client-2', true)],
            }),
        );

        component['sendBulkRecommendation']();
        fixture.detectChanges();

        expect(component['bulkModel']().text).toBe('');
        expect(component['bulkForm'].text().touched()).toBe(false);
        expect(component['selectedClientIds']().size).toBe(0);
        expect(
            (fixture.nativeElement as HTMLElement).querySelector('[aria-labelledby="bulk-recommendations-title"] [role="alert"]'),
        ).toBeNull();
        expect((fixture.nativeElement as HTMLElement).querySelector('textarea')?.getAttribute('aria-invalid')).not.toBe('true');
    });
});

describe('Dietologist bulk recommendation recovery', () => {
    it.each(['   ', '\t\n', '\u00A0'])('shows required validation for whitespace-only text %j', text => {
        prepareBulkRecommendation();
        component['bulkModel'].set({ text });
        component['bulkForm'].text().markAsTouched();
        fixture.detectChanges();

        expect(component['bulkForm'].text().errors()).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'required' })]));
        expect((fixture.nativeElement as HTMLElement).querySelector('textarea')?.getAttribute('aria-invalid')).toBe('true');
        expect(
            (fixture.nativeElement as HTMLElement).querySelector('[aria-labelledby="bulk-recommendations-title"] [role="alert"]')
                ?.textContent,
        ).toContain('FORM_ERRORS.REQUIRED');
        expect(
            (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
                '[aria-labelledby="bulk-recommendations-title"] form button',
            )?.disabled,
        ).toBe(false);
        component['sendBulkRecommendation']();
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(dietologistService.bulkCreateRecommendations).not.toHaveBeenCalled();
    });

    it.each([true, false])('keeps failed recipients and text after partial result (first succeeded: %s)', firstSucceeded => {
        prepareBulkRecommendation();
        const result: BulkRecommendationResult = {
            idempotencyKey: 'first-key',
            recipients: [bulkRecipient('client-1', firstSucceeded), bulkRecipient('client-2', false)],
        };
        dietologistService.bulkCreateRecommendations.mockReturnValueOnce(of(result)).mockReturnValueOnce(
            of({
                ...result,
                recipients: result.recipients
                    .filter(recipient => !recipient.succeeded)
                    .map(recipient => bulkRecipient(recipient.clientUserId, true)),
            }),
        );

        component['sendBulkRecommendation']();
        expect(component['bulkModel']().text).toBe('QA recommendation');
        expect([...component['selectedClientIds']()]).toEqual(firstSucceeded ? ['client-2'] : ['client-1', 'client-2']);
        const firstKey = requiredItem(dietologistService.bulkCreateRecommendations.mock.calls, 0)[2] as string;
        component['sendBulkRecommendation']();
        expect(requiredItem(dietologistService.bulkCreateRecommendations.mock.calls, 1)[0]).toEqual(
            firstSucceeded ? ['client-2'] : ['client-1', 'client-2'],
        );
        expect(requiredItem(dietologistService.bulkCreateRecommendations.mock.calls, 1)[2]).not.toBe(firstKey);
        expect(component['bulkModel']().text).toBe('');
        expect(component['selectedClientIds']().size).toBe(0);
    });

    it('locks the draft while pending and preserves the request key for retry after an unknown failure', () => {
        prepareBulkRecommendation();
        const request = new Subject<BulkRecommendationResult>();
        dietologistService.bulkCreateRecommendations.mockReturnValueOnce(request).mockReturnValueOnce(
            of({
                idempotencyKey: 'retry-key',
                recipients: [bulkRecipient('client-1', true), bulkRecipient('client-2', true)],
            }),
        );
        component['sendBulkRecommendation']();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('textarea')?.disabled).toBe(true);
        const checkboxes = Array.from(host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
        expect(checkboxes).toHaveLength(2);
        expect(checkboxes.every(checkbox => checkbox.disabled)).toBe(true);
        component['sendBulkRecommendation']();
        expect(dietologistService.bulkCreateRecommendations).toHaveBeenCalledTimes(1);

        request.error(new Error('response lost'));
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('textarea')?.disabled).toBe(false);
        expect(component['bulkModel']().text).toBe('QA recommendation');
        expect(component['selectedClientIds']().size).toBe(2);
        component['sendBulkRecommendation']();
        expect(dietologistService.bulkCreateRecommendations.mock.calls[1]).toEqual(
            dietologistService.bulkCreateRecommendations.mock.calls[0],
        );
    });
});

describe('Dietologist bulk retry request identity', () => {
    it.each(['text', 'recipients', 'selection-order', 'whitespace'] as const)('handles %s changes after an unknown failure', change => {
        prepareBulkRecommendation();
        dietologistService.bulkCreateRecommendations
            .mockReturnValueOnce(throwError(() => new Error('response lost')))
            .mockReturnValueOnce(of({ idempotencyKey: 'retry-key', recipients: [bulkRecipient('client-1', true)] }));
        component['sendBulkRecommendation']();
        const firstKey = requiredItem(dietologistService.bulkCreateRecommendations.mock.calls, 0)[2] as string;

        if (change === 'text') {
            component['bulkModel'].set({ text: 'QA revised recommendation' });
        } else if (change === 'recipients') {
            component['toggleClientSelection'](entityId<'user'>('client-2'), false);
        } else if (change === 'selection-order') {
            component['toggleClientSelection'](entityId<'user'>('client-1'), false);
            component['toggleClientSelection'](entityId<'user'>('client-1'), true);
        } else {
            component['bulkModel'].set({ text: '  QA recommendation  ' });
        }
        component['sendBulkRecommendation']();
        const secondKey = requiredItem(dietologistService.bulkCreateRecommendations.mock.calls, 1)[2] as string;
        if (change === 'text' || change === 'recipients') {
            expect(secondKey).not.toBe(firstKey);
        } else {
            expect(secondKey).toBe(firstKey);
        }
        expect(requiredItem(dietologistService.bulkCreateRecommendations.mock.calls, 1)[1]).toBe(
            change === 'text' ? 'QA revised recommendation' : 'QA recommendation',
        );
    });
});

function bulkRecipient(clientUserId: string, succeeded: boolean): BulkRecommendationResult['recipients'][number] {
    return {
        clientUserId: entityId<'user'>(clientUserId),
        succeeded,
        recommendationId: optionalEntityId<'recommendation'>(succeeded ? 'recommendation-id' : null),
        wasAlreadyProcessed: false,
        errorCode: succeeded ? null : 'QA.Error',
    };
}

function prepareBulkRecommendation(): void {
    dietologistService.getMyClients.mockReturnValueOnce(of([createClient(), createClient({ userId: entityId<'user'>('client-2') })]));
    dialogService.open.mockReturnValue({ afterClosed: (): Observable<boolean> => of(true) });
    createComponent();
    component['toggleClientSelection'](entityId<'user'>('client-1'), true);
    component['toggleClientSelection'](entityId<'user'>('client-2'), true);
    component['bulkModel'].set({ text: 'QA recommendation' });
}

describe('Dietologist bulk recommendation preview', () => {
    it('reviews recipient identities and sends the exact snapshot despite changes behind the dialog', () => {
        prepareBulkRecommendation();
        const confirmation = new Subject<boolean>();
        dialogService.open.mockReturnValue({ afterClosed: () => confirmation });
        dietologistService.bulkCreateRecommendations.mockReturnValue(
            of({
                idempotencyKey: 'key',
                recipients: [bulkRecipient('client-1', true), bulkRecipient('client-2', true)],
            }),
        );
        component['sendBulkRecommendation']();
        component['sendBulkRecommendation']();
        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(dialogService.open).toHaveBeenCalledWith(BulkRecommendationReviewComponent, {
            preset: 'form',
            data: {
                text: 'QA recommendation',
                recipients: [
                    { id: 'client-1', label: 'Alex Ivanov', email: 'client@example.com' },
                    { id: 'client-2', label: 'Alex Ivanov', email: 'client@example.com' },
                ],
            },
        });
        expect(dietologistService.bulkCreateRecommendations).not.toHaveBeenCalled();
        component['bulkModel'].set({ text: 'Changed draft' });
        component['selectedClientIds'].set(new Set());
        confirmation.next(true);
        confirmation.complete();
        expect(dietologistService.bulkCreateRecommendations).toHaveBeenCalledWith(
            ['client-1', 'client-2'],
            'QA recommendation',
            expect.any(String),
        );
    });

    it('keeps the draft and sends nothing after cancellation', () => {
        prepareBulkRecommendation();
        dialogService.open.mockReturnValue({ afterClosed: () => of(false) });
        component['sendBulkRecommendation']();
        expect(dietologistService.bulkCreateRecommendations).not.toHaveBeenCalled();
        expect(component['bulkModel']().text).toBe('QA recommendation');
        expect(component['selectedClientIds']().size).toBe(2);
    });
});

describe('Dietologist attention action pending state', () => {
    it.each(['success', 'error'] as const)('blocks conflicting attention actions while pending and recovers after %s', async outcome => {
        const request = new Subject<void>();
        dietologistService.getAttentionSignals.mockReturnValueOnce(of([attentionSignal]));
        dietologistService.setAttentionSignalState.mockReturnValueOnce(request);
        createComponent();
        await fixture.whenStable();
        fixture.detectChanges();

        component['acknowledgeSignal'](attentionSignal);
        fixture.detectChanges();
        const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('article button'));
        expect(buttons).toHaveLength(2);
        expect(buttons.every(button => (button as HTMLButtonElement).disabled)).toBe(true);
        component['snoozeSignal'](attentionSignal);
        component['acknowledgeSignal'](attentionSignal);
        expect(dietologistService.setAttentionSignalState).toHaveBeenCalledTimes(1);

        if (outcome === 'success') {
            request.next();
            request.complete();
            expect(component['attentionSignals']()).toEqual([]);
        } else {
            request.error(new Error('failed'));
            fixture.detectChanges();
            expect(component['attentionSignals']()).toEqual([attentionSignal]);
            expect(buttons.every(button => !(button as HTMLButtonElement).disabled)).toBe(true);
            component['snoozeSignal'](attentionSignal);
            expect(dietologistService.setAttentionSignalState).toHaveBeenCalledTimes(2);
            expect(component['attentionSignals']()).toEqual([]);
        }
        expect(component['pendingAttentionIds']().size).toBe(0);
    });

    it('cancels a pre-action read and refreshes the applied settings when acknowledgement finishes', async () => {
        const acknowledgement = new Subject<void>();
        const obsoleteRead = new Subject<AttentionSignal[]>();
        dietologistService.setAttentionSignalState.mockReturnValueOnce(acknowledgement);
        dietologistService.getAttentionSignals.mockReturnValueOnce(of([attentionSignal])).mockReturnValueOnce(obsoleteRead);
        createComponent();
        await fixture.whenStable();
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        clickAttentionAction(host, 'ATTENTION.ACKNOWLEDGE');
        const settings = openAttentionSettings();
        const inactivity = attentionInput(settings, '#attention-inactivity');
        changeAttentionInput(inactivity, '2');
        expect(dietologistService.getAttentionSignals).toHaveBeenCalledOnce();
        clickAttentionAction(settings, 'ATTENTION.APPLY');
        expect(obsoleteRead.observed).toBe(true);
        changeAttentionInput(inactivity, '4');
        expect(dietologistService.getAttentionSignals).toHaveBeenCalledTimes(2);

        acknowledgement.next();
        acknowledgement.complete();
        fixture.detectChanges();
        expect(obsoleteRead.observed).toBe(false);
        obsoleteRead.next([attentionSignal]);
        obsoleteRead.complete();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(dietologistService.getAttentionSignals.mock.calls).toEqual([
            [expect.objectContaining({ inactivityDays: 3 })],
            [expect.objectContaining({ inactivityDays: 2 })],
            [expect.objectContaining({ inactivityDays: 2 })],
        ]);
        expect(inactivity.value).toBe('4');
        expect(host.textContent).toContain('ATTENTION.EMPTY');
        expect(component['attentionSignals']()).toEqual([]);
    });
});

describe('DietologistClientsPageComponent', () => {
    it('updates the rendered attention date when the application language changes', async () => {
        dietologistService.getAttentionSignals.mockReturnValueOnce(of([attentionSignal]));
        createComponent();
        await fixture.whenStable();
        const translate = TestBed.inject(TranslateService);

        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('time')?.textContent).toContain('окт.');

        await firstValueFrom(translate.use('en'));
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('time')?.textContent).toContain('Oct');
        expect((fixture.nativeElement as HTMLElement).querySelector('time')?.getAttribute('datetime')).toBe('2026-10-02T12:00:00Z');
    });

    it('loads client cards on creation', () => {
        createComponent();

        expect(component['loading']()).toBe(false);
        expect(requiredItem(component['clientItems'](), 0).title).toBe('Alex Ivanov');
    });

    it('shows a distinct error state when loading clients fails', () => {
        dietologistService.getMyClients.mockReturnValueOnce(throwError(() => new Error('failed')));

        createComponent();

        expect(component['loading']()).toBe(false);
        expect(component['loadError']()).toBe(true);
        expect(component['clientItems']()).toEqual([]);
        expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).not.toBeNull();
    });

    it('retries loading clients after an error', () => {
        dietologistService.getMyClients
            .mockReturnValueOnce(throwError(() => new Error('failed')))
            .mockReturnValueOnce(of([createClient({ userId: entityId<'user'>('client-retry') })]));
        createComponent();

        component['retryLoad']();
        fixture.detectChanges();

        expect(dietologistService.getMyClients).toHaveBeenCalledTimes(2);
        expect(component['loadError']()).toBe(false);
        expect(requiredItem(component['clientItems'](), 0).client.userId).toBe('client-retry');
    });

    it('navigates to selected client dashboard', () => {
        createComponent();

        component['openClient'](createClient({ userId: entityId<'user'>('client-2') }));

        expect(router.navigate).toHaveBeenCalledWith(['/dietologist', 'clients', 'client-2']);
    });

    it('loads attention signals with configured thresholds', () => {
        createComponent();

        expect(dietologistService.getAttentionSignals).toHaveBeenCalledWith({
            inactivityDays: 3,
            calorieDeviationPercent: 25,
            sustainedDays: 3,
            weightChangePercent: 3,
            lookbackDays: 14,
        });
    });
});

it.each([
    ['#attention-inactivity', 'ATTENTION.INACTIVITY_DAYS', ['1', '30', '1']],
    ['#attention-calories', 'ATTENTION.CALORIE_DEVIATION', ['5', '100', '1']],
    ['#attention-weight', 'ATTENTION.WEIGHT_CHANGE', ['0.5', '20', '0.5']],
] as const)('preserves the accessible label and native number constraints for %s', (selector, label, constraints) => {
    createComponent();
    const input = attentionInput(openAttentionSettings(), selector);
    expect(input.labels?.[0]?.textContent).toBe(label);
    expect(input.type).toBe('number');
    expect(input.required).toBe(true);
    expect([input.min, input.max, input.step]).toEqual(constraints);
});

describe('Dietologist attention settings refresh', () => {
    it.each(['success', 'error'] as const)('cancels the older request and keeps the latest result after a stale %s', async outcome => {
        const initialRequest = new Subject<AttentionSignal[]>();
        const latestRequest = new Subject<AttentionSignal[]>();
        dietologistService.getAttentionSignals.mockReturnValueOnce(initialRequest).mockReturnValueOnce(latestRequest);
        createComponent();
        expect(initialRequest.observed).toBe(true);
        const settings = openAttentionSettings();
        changeAttentionInput(attentionInput(settings, '#attention-inactivity'), '2');
        clickAttentionAction(settings, 'ATTENTION.APPLY');
        expect(dietologistService.getAttentionSignals).toHaveBeenLastCalledWith(expect.objectContaining({ inactivityDays: 2 }));
        expect(initialRequest.observed).toBe(false);
        const latestSignal: AttentionSignal = {
            id: entityId<'attention-signal'>('latest-signal'),
            clientUserId: entityId<'user'>('client-1'),
            clientDisplayName: 'Latest client signal',
            type: 'DiaryInactivity',
            severity: 'High',
            reason: 'NoRecentDiaryEntries',
            detectedAtUtc: utcInstant('2026-10-02T12:00:00Z'),
            snoozedUntilUtc: null,
        };
        latestRequest.next([latestSignal]);
        latestRequest.complete();

        if (outcome === 'success') {
            initialRequest.next([{ ...latestSignal, clientDisplayName: 'Stale client signal' }]);
            initialRequest.complete();
        } else {
            initialRequest.error(new Error('Stale request failed'));
        }
        await fixture.whenStable();
        fixture.detectChanges();

        expect(component['attentionSignals']()).toEqual([latestSignal]);
        expect(component['attentionLoading']()).toBe(false);
        expect(component['attentionError']()).toBe(false);
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('Latest client signal');
        expect(host.textContent).not.toContain('Stale client signal');
    });
});

describe('Dietologist attention settings validation', () => {
    it.each(['', '0', '1.5', '31'])('does not request signals for invalid inactivity value %s', value => {
        createComponent();
        dietologistService.getAttentionSignals.mockClear();
        const settings = openAttentionSettings();
        const inactivity = attentionInput(settings, '#attention-inactivity');
        changeAttentionInput(inactivity, value);
        clickAttentionAction(settings, 'ATTENTION.APPLY');

        expect(inactivity.getAttribute('aria-invalid')).toBe('true');
        expect(inactivity.getAttribute('aria-describedby')).toBe(settings.querySelector('[role="alert"]')?.id);
        expect(inactivity.ownerDocument.activeElement).toBe(inactivity);
        expect(dietologistService.getAttentionSignals).not.toHaveBeenCalled();
    });

    it('focuses the first invalid setting and retries a failed read only after corrections', async () => {
        dietologistService.getAttentionSignals.mockReturnValueOnce(throwError(() => new Error('Attention read failed')));
        createComponent();
        await fixture.whenStable();
        fixture.detectChanges();
        const settings = openAttentionSettings();
        const calories = attentionInput(settings, '#attention-calories');
        const weight = attentionInput(settings, '#attention-weight');
        const host = fixture.nativeElement as HTMLElement;
        changeAttentionInput(weight, '0.4');
        changeAttentionInput(calories, '101');

        clickAttentionAction(settings, 'ATTENTION.APPLY');
        expect(calories.ownerDocument.activeElement).toBe(calories);
        expect(dietologistService.getAttentionSignals).toHaveBeenCalledTimes(1);

        changeAttentionInput(calories, '100');
        settings.open = false;
        clickAttentionAction(host, 'DIETOLOGIST.CLIENTS.RETRY');
        expect(settings.open).toBe(true);
        expect(weight.ownerDocument.activeElement).toBe(weight);
        expect(dietologistService.getAttentionSignals).toHaveBeenCalledTimes(1);

        changeAttentionInput(weight, '0.5');
        clickAttentionAction(host, 'DIETOLOGIST.CLIENTS.RETRY');
        await fixture.whenStable();
        fixture.detectChanges();
        expect(dietologistService.getAttentionSignals).toHaveBeenCalledTimes(2);
        expect(dietologistService.getAttentionSignals).toHaveBeenLastCalledWith(
            expect.objectContaining({ calorieDeviationPercent: 100, weightChangePercent: 0.5 }),
        );
        expect(host.textContent).not.toContain('ATTENTION.LOAD_ERROR');
        expect(settings.querySelector('[role="alert"]')).toBeNull();
    });
});

function openAttentionSettings(): HTMLDetailsElement {
    const host = fixture.nativeElement as HTMLElement;
    const settings = host.querySelector<HTMLDetailsElement>('section[aria-labelledby="attention-title"] details');
    const summary = settings?.querySelector('summary') ?? null;
    if (settings === null || summary === null) {
        throw new Error('Expected the attention settings to be rendered');
    }
    summary.click();
    expect(settings.open).toBe(true);
    return settings;
}

function attentionInput(settings: HTMLDetailsElement, selector: string): HTMLInputElement {
    const input = settings.querySelector<HTMLInputElement>(selector);
    if (input === null) {
        throw new Error(`Expected the attention setting ${selector}`);
    }
    return input;
}

function changeAttentionInput(input: HTMLInputElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
}

function clickAttentionAction(parent: HTMLElement, label: string): void {
    const button = [...parent.querySelectorAll('button')].find(control => control.textContent.trim() === label);
    if (button === undefined) {
        throw new Error(`Expected the attention action ${label}`);
    }
    button.click();
    fixture.detectChanges();
}

function createComponent(): void {
    TestBed.configureTestingModule({
        imports: [DietologistClientsPageComponent],
        providers: [
            provideTranslateTesting(),
            { provide: DietologistFacade, useValue: dietologistService },
            { provide: Router, useValue: router },
            {
                provide: FdUiDialogService,
                useValue: dialogService,
            },
            { provide: FdUiToastService, useValue: { success: vi.fn(), error: vi.fn() } },
        ],
    });

    fixture = TestBed.createComponent(DietologistClientsPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
}
