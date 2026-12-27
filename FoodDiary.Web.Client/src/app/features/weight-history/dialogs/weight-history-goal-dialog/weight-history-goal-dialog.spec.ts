import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type FieldTree, form } from '@angular/forms/signals';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { assert, describe, expect, it, type Mock, vi } from 'vitest';

import { environment } from '../../../../../environments/environment';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { type MeasurementSystem, MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { WeightHistoryFacade } from '../../lib/weight-history.facade';
import { WeightHistoryGoalDialogComponent } from './weight-history-goal-dialog';

const FIXTURE_INITIAL_VERSION = 7;
const FIXTURE_TARGET_MEASUREMENT = 75;
const FIXTURE_METRIC_LIMIT = 500;
const FIXTURE_IMPERIAL_LIMIT = 1102.31;
const createFacade = (): {
    form: FieldTree<{ date: string; weight: string }>;
    desiredWeightForm: FieldTree<{ date: string; weight: string }>;
    isSaving: WritableSignal<boolean>;
    isDesiredWeightSaving: WritableSignal<boolean>;
    goalActionError: WritableSignal<string | null>;
    clearGoalActionError: () => void;
    isEditing: WritableSignal<boolean>;
    entryError: WritableSignal<string | null>;
    entrySaveVersion: WritableSignal<number>;
    desiredWeightSaveVersion: WritableSignal<number>;
    desiredWeightKg: WritableSignal<number | null>;
    cancelEdit: Mock;
    saveDesiredWeight: Mock;
    cancelWeightGoal: Mock;
} => {
    const model = signal({ date: '2026-04-01', weight: '80' });
    const fields = form(model);
    return {
        form: fields,
        desiredWeightForm: fields,
        isSaving: signal(false),
        isDesiredWeightSaving: signal(false),
        goalActionError: signal<string | null>(null),
        clearGoalActionError(): void {
            this.goalActionError.set(null);
        },
        isEditing: signal(false),
        entryError: signal<string | null>(null),
        entrySaveVersion: signal(FIXTURE_INITIAL_VERSION),
        desiredWeightSaveVersion: signal(FIXTURE_INITIAL_VERSION),
        desiredWeightKg: signal<number | null>(FIXTURE_TARGET_MEASUREMENT),
        cancelEdit: vi.fn(),
        saveDesiredWeight: vi.fn(),
        cancelWeightGoal: vi.fn(),
    } as const;
};

function setup(initialError: string | null = null): {
    fixture: ComponentFixture<WeightHistoryGoalDialogComponent>;
    component: WeightHistoryGoalDialogComponent;
    facade: ReturnType<typeof createFacade>;
    close: Mock;
} {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [WeightHistoryGoalDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: WeightHistoryFacade, useFactory: createFacade },
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    });
    const facade = TestBed.inject(WeightHistoryFacade) as unknown as ReturnType<typeof createFacade>;
    facade.goalActionError.set(initialError);
    const fixture = TestBed.createComponent(WeightHistoryGoalDialogComponent);
    fixture.detectChanges();
    return { fixture, facade, component: fixture.componentInstance, close };
}
it('opens goal history only after the active save has finished', () => {
    const { facade, component, close } = setup();
    facade.isDesiredWeightSaving.set(true);
    component['openHistory']();
    expect(close).not.toHaveBeenCalled();
    facade.isDesiredWeightSaving.set(false);
    component['openHistory']();
    expect(close).toHaveBeenCalledExactlyOnceWith('history');
});

describe('Weight goal limit precision', () => {
    it.each([
        ['metric', FIXTURE_METRIC_LIMIT],
        ['imperial', FIXTURE_IMPERIAL_LIMIT],
    ] as const)('shows the limit in %s with input precision', (system, max) => {
        const { component } = setup();
        const measurements = TestBed.inject(MeasurementSystemService);
        const original = measurements.system();
        try {
            measurements.setSystem(system);
            expect(component['goalRange']()).toEqual({ max });
        } finally {
            measurements.setSystem(original);
        }
    });
});

describe('Weight goal dialog lifecycle', () => {
    it('clears a previous dialog error without discarding the goal draft', () => {
        const { fixture, close } = setup('Previous goal failure');
        const root = fixture.nativeElement as HTMLElement;
        expect(root.textContent).not.toContain('Previous goal failure');
        expect(root.querySelector<HTMLInputElement>('fd-ui-input input')?.value).toBe('80');
        expect(close).not.toHaveBeenCalled();
    });
    it('does not close for an old save or loading-state changes', () => {
        const { fixture, facade, close } = setup();
        facade.isDesiredWeightSaving.set(true);
        fixture.detectChanges();
        facade.isDesiredWeightSaving.set(false);
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();
    });
    it('closes only when a new successful save arrives', () => {
        const { fixture, facade, close } = setup();
        facade.desiredWeightSaveVersion.update(v => v + 1);
        fixture.detectChanges();
        expect(close).toHaveBeenCalledOnce();
    });
    it('unsubscribes the save effect when destroyed', () => {
        const { fixture, facade, close } = setup();
        fixture.destroy();
        facade.desiredWeightSaveVersion.update(v => v + 1);
        TestBed.tick();
        expect(close).not.toHaveBeenCalled();
    });
    it('delegates save and cancellation through real buttons', () => {
        const { fixture, facade } = setup();
        const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
        buttons.find(b => b.textContent.includes('WEIGHT_HISTORY.START_NEW_GOAL'))?.click();
        expect(facade.saveDesiredWeight).toHaveBeenCalledOnce();
        buttons.find(b => b.textContent.includes('WEIGHT_HISTORY.CANCEL_GOAL'))?.click();
        expect(facade.cancelWeightGoal).toHaveBeenCalledOnce();
    });
    it('offers creation with no active goal and closes explicitly', () => {
        const { fixture, facade, component, close } = setup();
        facade.desiredWeightKg.set(null);
        fixture.detectChanges();
        const text = (fixture.nativeElement as HTMLElement).textContent;
        expect(text).toContain('WEIGHT_HISTORY.SET_GOAL');
        expect(text).not.toContain('WEIGHT_HISTORY.CANCEL_GOAL');
        component['close']();
        expect(close).toHaveBeenCalledOnce();
    });
});

describe('Weight goal keyboard submission', () => {
    it('preserves comma input and submits without navigation', () => {
        const { fixture, facade } = setup();
        const root = fixture.nativeElement as HTMLElement;
        const value = root.querySelector<HTMLInputElement>('fd-ui-input input');
        expect(value?.type).toBe('text');
        expect(value?.inputMode).toBe('decimal');
        if (value === null) {
            throw new Error('Missing goal input');
        }
        value.value = '72,5';
        value.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        const event = new Event('submit', { bubbles: true, cancelable: true });
        root.querySelector('form')?.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(facade.desiredWeightForm.weight().value()).toBe('72,5');
        expect(facade.saveDesiredWeight).toHaveBeenCalledOnce();
    });
    it('does not submit an empty target or resubmit while saving', () => {
        const { component, facade } = setup();
        facade.desiredWeightForm.weight().value.set('');
        component['save']();
        expect(facade.saveDesiredWeight).not.toHaveBeenCalled();
        expect(facade.cancelWeightGoal).not.toHaveBeenCalled();
        facade.desiredWeightForm.weight().value.set('72');
        facade.isDesiredWeightSaving.set(true);
        component['save']();
        component['cancelGoal']();
        expect(facade.saveDesiredWeight).not.toHaveBeenCalled();
        expect(facade.cancelWeightGoal).not.toHaveBeenCalled();
    });
});

describe('Weight goal dialog during a page refresh', () => {
    it('keeps the rendered draft and submits it after the background summary is delivered', () => {
        const { close, fixture, formElement, http, input } = openRealGoalDialog('metric');
        TestBed.inject(WeightHistoryFacade).retryPageLoad();
        TestBed.tick();
        const summary = http.expectOne(request => request.url === `${environment.apiUrls.weights}/page-summary`);

        input.value = '74,5';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        summary.flush({ entries: [], summary: [], goal: { desiredWeightKg: FIXTURE_TARGET_MEASUREMENT, revision: '8' }, goalHistory: [] });
        fixture.detectChanges();

        expect(input.value).toBe('74,5');
        formElement.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        const request = http.expectOne({ method: 'PUT', url: `${environment.apiUrls.users}/desired-weight?expectedRevision=7` });
        expect(request.request.body).toEqual({ desiredWeightKg: 74.5 });
        request.flush('Changed', { status: 409, statusText: 'Conflict' });
        TestBed.tick();
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();
        expect(input.value).toBe('74,5');
        http.verify();
    });
});

describe('Weight goal dialog with the real measurement facade', () => {
    it('shows a restored invalid target only after interaction and sends the corrected target in kilograms', () => {
        const { close, fixture, formElement, host, http, input } = openRealGoalDialog('metric', '0');
        const errorKey = 'WEIGHT_HISTORY.GOAL_VALUE_RANGE';
        const endpoint = `${environment.apiUrls.users}/desired-weight?expectedRevision=7`;

        expect(host.textContent).not.toContain(errorKey);
        input.dispatchEvent(new FocusEvent('blur'));
        fixture.detectChanges();
        expect(host.textContent).toContain(errorKey);
        formElement.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        http.expectNone(endpoint);
        expect(close).not.toHaveBeenCalled();

        input.value = '72,5';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        expect(host.textContent).not.toContain(errorKey);
        formElement.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        const canonicalGoal = 72.5;
        const goal = { desiredWeightKg: canonicalGoal };
        const request = http.expectOne({ method: 'PUT', url: endpoint });
        expect(request.request.body).toEqual(goal);
        request.flush(goal);
        TestBed.tick();
        http.expectOne(item => item.url === `${environment.apiUrls.weights}/page-summary`).flush({
            entries: [],
            summary: [],
            goal,
            goalHistory: [],
        });
        fixture.detectChanges();

        expect(close).toHaveBeenCalledOnce();
        http.verify();
    });

    it('rejects pounds above the displayed maximum and saves the exact maximum in kilograms', () => {
        const { close, fixture, host, http, input } = openRealGoalDialog('imperial');
        const endpoint = `${environment.apiUrls.users}/desired-weight?expectedRevision=7`;
        const rangeError = 'WEIGHT_HISTORY.GOAL_VALUE_RANGE';
        const submit = findGoalButton(host, 'WEIGHT_HISTORY.SET_GOAL');
        input.value = '1102,32';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        submit.click();

        http.expectNone(endpoint);
        expect(close).not.toHaveBeenCalled();
        expect(host.textContent).toContain(rangeError);

        input.value = '1102,31';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        expect(host.textContent).not.toContain(rangeError);
        submit.click();
        const goal = { desiredWeightKg: FIXTURE_METRIC_LIMIT };
        const request = http.expectOne({ method: 'PUT', url: endpoint });
        expect(request.request.body).toEqual(goal);
        request.flush(goal);
        TestBed.tick();
        http.expectOne(item => item.url === `${environment.apiUrls.weights}/page-summary`).flush({
            entries: [],
            summary: [],
            goal,
            goalHistory: [],
        });
        fixture.detectChanges();
        expect(close).toHaveBeenCalledOnce();
        http.verify();
    });
});

function openRealGoalDialog(
    system: MeasurementSystem,
    initialTarget = '',
): {
    close: Mock;
    fixture: ComponentFixture<WeightHistoryGoalDialogComponent>;
    formElement: HTMLFormElement;
    host: HTMLElement;
    http: HttpTestingController;
    input: HTMLInputElement;
} {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [WeightHistoryGoalDialogComponent],
        providers: [
            provideTranslateTesting(),
            provideHttpClient(),
            provideHttpClientTesting(),
            WeightHistoryFacade,
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    });
    TestBed.inject(MeasurementSystemService).setSystem(system);
    const facade = TestBed.inject(WeightHistoryFacade);
    const http = TestBed.inject(HttpTestingController);
    facade.initialize();
    TestBed.tick();
    http.expectOne(item => item.url === `${environment.apiUrls.weights}/page-summary`).flush({
        entries: [],
        summary: [],
        goal: { desiredWeightKg: null, revision: '7' },
        goalHistory: [],
    });
    TestBed.tick();
    facade.desiredWeightModel.set({ weight: initialTarget });
    const fixture = TestBed.createComponent(WeightHistoryGoalDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const input = host.querySelector('fd-ui-input input');
    const formElement = host.querySelector('form');
    if (!(input instanceof HTMLInputElement) || !(formElement instanceof HTMLFormElement)) {
        throw new Error('Expected the weight goal form');
    }
    return { close, fixture, formElement, host, http, input };
}

describe('Weight goal rendered controls', () => {
    it.each(['', '   '])('disables submission for blank target %j without cancelling the goal', value => {
        const { fixture, facade } = setup();
        facade.desiredWeightForm.weight().value.set(value);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const submitButton = root.querySelector<HTMLButtonElement>('button[type="submit"]');
        expect(submitButton?.disabled).toBe(true);
        const goalForm = root.querySelector('form');
        assert.instanceOf(goalForm, HTMLFormElement);
        goalForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        expect(facade.saveDesiredWeight).not.toHaveBeenCalled();
        expect(facade.cancelWeightGoal).not.toHaveBeenCalled();
        expect(findGoalButton(root, 'WEIGHT_HISTORY.CANCEL_GOAL').disabled).toBe(false);
    });

    it('disables saving, cancellation and dismissal while a request is pending', () => {
        const { fixture, facade, close } = setup();
        expect((fixture.nativeElement as HTMLElement).querySelector('.fd-ui-dialog__close-button')).not.toBeNull();
        facade.isDesiredWeightSaving.set(true);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const save = findGoalButton(root, 'WEIGHT_HISTORY.START_NEW_GOAL');
        const cancel = findGoalButton(root, 'WEIGHT_HISTORY.CANCEL_GOAL');
        expect(save.disabled).toBe(true);
        expect(cancel.disabled).toBe(true);
        expect(root.querySelector('.fd-ui-dialog__close-button')).toBeNull();
        save.click();
        cancel.click();
        expect(facade.saveDesiredWeight).not.toHaveBeenCalled();
        expect(facade.cancelWeightGoal).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
    });

    it('dismisses creation with Cancel without mutating a goal', () => {
        const { fixture, facade, close } = setup();
        facade.desiredWeightKg.set(null);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        findGoalButton(root, 'WEIGHT_HISTORY.CANCEL_EDIT').click();
        expect(close).toHaveBeenCalledOnce();
        expect(facade.saveDesiredWeight).not.toHaveBeenCalled();
        expect(facade.cancelWeightGoal).not.toHaveBeenCalled();
        expect(root.textContent).not.toContain('WEIGHT_HISTORY.GOAL_HISTORY_HINT');
    });

    it('preserves the draft and allows retry when a request ends without success', () => {
        const { fixture, facade, close } = setup();
        const root = fixture.nativeElement as HTMLElement;
        facade.desiredWeightForm.weight().value.set('72,5');
        fixture.detectChanges();
        findGoalButton(root, 'WEIGHT_HISTORY.START_NEW_GOAL').click();
        facade.isDesiredWeightSaving.set(true);
        fixture.detectChanges();
        facade.isDesiredWeightSaving.set(false);
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();
        expect(root.querySelector<HTMLInputElement>('fd-ui-input input')?.value).toBe('72,5');
        const retry = findGoalButton(root, 'WEIGHT_HISTORY.START_NEW_GOAL');
        expect(retry.disabled).toBe(false);
        retry.click();
        expect(facade.saveDesiredWeight).toHaveBeenCalledTimes(2);
    });
});

function findGoalButton(root: HTMLElement, text: string): HTMLButtonElement {
    const button = Array.from(root.querySelectorAll('button')).find(item => item.textContent.includes(text));
    if (button === undefined) {
        throw new Error(`Missing goal button: ${text}`);
    }
    return button;
}

describe('Weight goal pending dismissal', () => {
    it('blocks Escape/backdrop and explicit close until failure releases the dialog', () => {
        const { fixture, facade, component, close } = setup();
        facade.isDesiredWeightSaving.set(true);
        fixture.detectChanges();
        component['close']();
        expect(close).not.toHaveBeenCalled();
        expect(TestBed.inject(FdUiDialogRef).disableClose).toBe(true);
        facade.isDesiredWeightSaving.set(false);
        fixture.detectChanges();
        expect(TestBed.inject(FdUiDialogRef).disableClose).toBe(false);
        component['close']();
        expect(close).toHaveBeenCalledOnce();
    });
});
