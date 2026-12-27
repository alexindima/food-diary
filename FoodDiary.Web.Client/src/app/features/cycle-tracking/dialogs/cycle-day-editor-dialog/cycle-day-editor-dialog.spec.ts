import { type Signal, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { BLEEDING_TYPE_BLEEDING, BLEEDING_TYPE_SPOTTING, CYCLE_FLOW_HEAVY, CYCLE_FLOW_LIGHT } from '../../../../shared/models/cycle.data';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { CYCLE_SYMPTOM_FIELDS } from '../../lib/cycle-tracking.config';
import type { CycleDayFormModel } from '../../lib/cycle-tracking.facade';
import { CycleDayEditorDialogComponent } from './cycle-day-editor-dialog';

const MILD_SYMPTOM_INTENSITY = 3;
const MODERATE_SYMPTOM_INTENSITY = 5;
const SEVERE_SYMPTOM_INTENSITY = 9;
const PICKER = '.cycle-day-editor__symptom-picker';
const SEVERITIES = '.cycle-day-editor__intensities';
const BLEEDING = '.cycle-day-editor__bleeding';
const FLOW = '.cycle-day-editor__flow';

function choice(group: string, key: string): HTMLButtonElement {
    const button = Array.from(document.querySelectorAll(`${group} button`)).find(element =>
        element.textContent.includes(`CYCLE_TRACKING.${key}`),
    );
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Missing choice ${key} in ${group}`);
    }
    return button;
}

const INITIAL_DAY: CycleDayFormModel = {
    date: calendarDate('2026-08-17'),
    isBleeding: false,
    bleedingType: BLEEDING_TYPE_BLEEDING,
    flow: CYCLE_FLOW_LIGHT,
    pain: 0,
    mood: 0,
    energy: 0,
    sleepQuality: 0,
    appetite: 0,
    craving: 0,
    bloating: 0,
    headache: 0,
    skin: 0,
    stool: 0,
    nausea: 0,
    libido: 0,
    basalBodyTemperatureCelsius: null,
    ovulationTestResult: null,
    cervicalFluid: null,
    hadSex: false,
    notes: null,
};

describe('cycle day editor calendar bounds', () => {
    it.each([
        ['2026-10-31', '2026-11-01'],
        ['2026-12-31', '2027-01-01'],
        ['2028-02-29', '2028-03-01'],
    ])('allows %s and blocks %s until the local day advances', async (today, tomorrow) => {
        const localDay = signal(new Date(`${today}T23:59:00`));
        TestBed.configureTestingModule({
            imports: [CycleDayEditorDialogComponent],
            providers: [provideTranslateTesting(), { provide: CurrentLocalDayService, useValue: { today: localDay.asReadonly() } }],
        });
        const fixture = TestBed.createComponent(CycleDayEditorDialogComponent);
        const dayForm = TestBed.runInInjectionContext(() => form(signal({ ...INITIAL_DAY, date: calendarDate(today) })));
        fixture.componentRef.setInput('dayForm', dayForm);
        fixture.componentRef.setInput('isSaving', false);
        fixture.componentRef.setInput('ovulationTestOptions', []);
        fixture.detectChanges();
        await fixture.whenStable();

        const host = document.body;
        const dateInput = host.querySelector<HTMLInputElement>('fd-ui-date-input input');
        expect(dateInput?.value).toBe('CYCLE_JOURNAL.TODAY');
        host.querySelector<HTMLButtonElement>('fd-ui-date-input button')?.click();
        fixture.detectChanges();
        const currentDate = document.querySelector<HTMLButtonElement>(`[data-date="${today}"]`);
        const futureDate = document.querySelector<HTMLButtonElement>(`[data-date="${tomorrow}"]`);
        expect(currentDate?.disabled).toBe(false);
        expect(futureDate?.disabled).toBe(true);

        localDay.set(new Date(`${tomorrow}T00:01:00`));
        fixture.detectChanges();
        expect(futureDate?.disabled).toBe(false);
        expect(dateInput?.value).toMatch(/\d/u);
        expect(dayForm.date().value()).toBe(today);
    });
});

function createEditor(isMobile: Signal<boolean> = signal(false)): ComponentFixture<CycleDayEditorDialogComponent> {
    TestBed.configureTestingModule({
        imports: [CycleDayEditorDialogComponent],
        providers: [provideTranslateTesting(), { provide: ViewportService, useValue: { isMobile } }],
    });
    const fixture = TestBed.createComponent(CycleDayEditorDialogComponent);
    const dayForm = TestBed.runInInjectionContext(() => form(signal({ ...INITIAL_DAY })));
    fixture.componentRef.setInput('dayForm', dayForm);
    fixture.componentRef.setInput('isSaving', false);
    fixture.componentRef.setInput('ovulationTestOptions', []);
    fixture.detectChanges();
    return fixture;
}

describe('cycle day editor mobile layout', () => {
    it('keeps all symptoms accessible and the selected intensity intact when switching layouts', () => {
        const isMobile = signal(true);
        const fixture = createEditor(isMobile);
        expect(document.querySelectorAll(`${PICKER} button`)).toHaveLength(CYCLE_SYMPTOM_FIELDS.length);
        const appetite = choice(PICKER, 'SYMPTOM_APPETITE_SHORT');
        expect(appetite.getAttribute('aria-label')).toBe('CYCLE_TRACKING.SYMPTOM_APPETITE_SHORT (CYCLE_TRACKING.SYMPTOM_APPETITE)');
        appetite.click();
        fixture.detectChanges();
        expect(document.querySelector(`${SEVERITIES} [data-symptom="appetite"] span`)?.textContent).toBe('CYCLE_TRACKING.SYMPTOM_APPETITE');
        choice(SEVERITIES, 'SYMPTOM_IMPACT_9').click();
        isMobile.set(false);
        fixture.detectChanges();
        expect(appetite.textContent).not.toContain('SHORT');
        expect(appetite.getAttribute('aria-pressed')).toBe('true');
        expect(choice(SEVERITIES, 'SYMPTOM_IMPACT_9').getAttribute('aria-pressed')).toBe('true');
    });
});

describe('CycleDayEditorDialogComponent', () => {
    let fixture: ComponentFixture<CycleDayEditorDialogComponent>;
    beforeEach(() => {
        fixture = createEditor();
    });

    it('only shows the flow choices for recorded bleeding', () => {
        expect(document.querySelector(FLOW)).toBeNull();
        choice(BLEEDING, 'BLEEDING_TYPE_SPOTTING').click();
        fixture.detectChanges();

        expect(fixture.componentInstance.dayForm().isBleeding().value()).toBe(true);
        expect(fixture.componentInstance.dayForm().bleedingType().value()).toBe(BLEEDING_TYPE_SPOTTING);

        choice(FLOW, 'FLOW_HEAVY').click();
        fixture.detectChanges();
        expect(fixture.componentInstance.dayForm().flow().value()).toBe(CYCLE_FLOW_HEAVY);
        expect(choice(FLOW, 'FLOW_HEAVY').getAttribute('aria-pressed')).toBe('true');
        choice(BLEEDING, 'BLEEDING_NONE').click();
        fixture.detectChanges();
        expect(document.querySelector(FLOW)).toBeNull();
        expect(fixture.componentInstance.dayForm().isBleeding().value()).toBe(false);
    });

    it('emits close from the dialog cancel action', () => {
        const closed = vi.fn();
        fixture.componentInstance.closed.subscribe(closed);

        const host = fixture.nativeElement as HTMLElement;
        host.querySelector<HTMLButtonElement>('.fd-ui-dialog__footer button[type="button"]')?.click();

        expect(closed).toHaveBeenCalledOnce();
    });

    it('blocks closing and editing the rendered form while saving', () => {
        const closed = vi.fn();
        fixture.componentInstance.closed.subscribe(closed);
        fixture.componentRef.setInput('isSaving', true);
        fixture.detectChanges();
        const root = document.body;
        expect(root.querySelector('textarea')?.matches(':disabled')).toBe(true);
        expect(choice(PICKER, 'SYMPTOM_PAIN').matches(':disabled')).toBe(true);
        expect(choice(BLEEDING, 'BLEEDING_NONE').matches(':disabled')).toBe(true);
        fixture.componentInstance['close']();
        expect(closed).not.toHaveBeenCalled();
        fixture.componentRef.setInput('isSaving', false);
        fixture.detectChanges();
        fixture.componentInstance['close']();
        expect(closed).toHaveBeenCalledOnce();
    });

    it('offers every symptom without preselecting pain and only asks about the selected symptoms', () => {
        const choices = document.querySelectorAll(`${PICKER} button`);
        expect(choices).toHaveLength(CYCLE_SYMPTOM_FIELDS.length);
        expect(Array.from(choices).every(button => button.getAttribute('aria-pressed') === 'false')).toBe(true);
        expect(document.querySelector(SEVERITIES)).toBeNull();
        choice(PICKER, 'SYMPTOM_PAIN').click();
        choice(PICKER, 'SYMPTOM_NAUSEA').click();
        fixture.detectChanges();
        expect(document.querySelectorAll(`${SEVERITIES} fieldset`)).toHaveLength(2);
        expect(fixture.componentInstance.dayForm().pain().value()).toBe(MILD_SYMPTOM_INTENSITY);
        expect(fixture.componentInstance.dayForm().nausea().value()).toBe(MILD_SYMPTOM_INTENSITY);
        choice('[data-symptom="nausea"]', 'SYMPTOM_IMPACT_9').click();
        fixture.detectChanges();
        expect(fixture.componentInstance.dayForm().nausea().value()).toBe(SEVERE_SYMPTOM_INTENSITY);
        expect(choice('[data-symptom="pain"]', 'SYMPTOM_IMPACT_3').getAttribute('aria-pressed')).toBe('true');
        choice(PICKER, 'SYMPTOM_NAUSEA').click();
        fixture.detectChanges();
        expect(document.querySelector('[data-symptom="nausea"]')).toBeNull();
        expect(fixture.componentInstance.dayForm().nausea().value()).toBe(0);
        choice(PICKER, 'SYMPTOM_PAIN').click();
        fixture.detectChanges();
        expect(document.querySelector(SEVERITIES)).toBeNull();
    });

    it.each(['pain', 'headache'] as const)('keeps the precise intensity of %s when reselecting its current level', key => {
        const symptom = fixture.componentInstance.dayForm()[key]();
        symptom.value.set(MODERATE_SYMPTOM_INTENSITY);
        fixture.detectChanges();
        const moderate = choice(`[data-symptom="${key}"]`, 'SYMPTOM_IMPACT_6');
        expect(moderate.getAttribute('aria-pressed')).toBe('true');
        moderate.click();
        expect(symptom.value()).toBe(MODERATE_SYMPTOM_INTENSITY);
    });
});

beforeEach(() =>
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false, addListener: vi.fn(), removeListener: vi.fn() })),
    ),
);
afterEach(() => vi.unstubAllGlobals());
