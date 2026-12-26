import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { CycleDayViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';
import { CycleDaysCardComponent } from './cycle-days-card';

const ITEMS: CycleDayViewModel[] = [
    {
        date: calendarDate('2026-04-02T00:00:00.000Z'),
        bleedingEntries: [
            {
                id: entityId<'bleeding-entry'>('bleeding-1'),
                cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                date: calendarDate('2026-04-02T00:00:00.000Z'),
                type: 0,
                flow: 2,
                painImpact: 5,
                notes: 'felt tired',
            },
        ],
        symptoms: [
            {
                id: entityId<'cycle-symptom-entry'>('symptom-1'),
                cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                date: calendarDate('2026-04-02T00:00:00.000Z'),
                category: 0,
                intensity: 5,
                tags: [],
                note: null,
            },
            {
                id: entityId<'cycle-symptom-entry'>('symptom-2'),
                cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                date: calendarDate('2026-04-02T00:00:00.000Z'),
                category: 3,
                intensity: 6,
                tags: [],
                note: null,
            },
        ],
        bleedingSummaryItems: [
            {
                id: 'bleeding-1',
                typeLabelKey: 'CYCLE_TRACKING.BLEEDING_TYPE_BLEEDING',
                flowLabelKey: 'CYCLE_TRACKING.FLOW_MEDIUM',
                painSeverityKey: 'CYCLE_TRACKING.SEVERITY_MODERATE',
            },
        ],
        symptomSummaryItems: [
            {
                id: 'symptom-2',
                labelKey: 'CYCLE_TRACKING.SYMPTOM_SLEEP',
                severityKey: 'CYCLE_TRACKING.SEVERITY_MODERATE',
            },
            {
                id: 'symptom-1',
                labelKey: 'CYCLE_TRACKING.SYMPTOM_PAIN',
                severityKey: 'CYCLE_TRACKING.SEVERITY_MODERATE',
            },
        ],
        additionalSymptomCount: 0,
        fertilitySignal: {
            id: entityId<'fertility-signal'>('signal-1'),
            cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
            date: calendarDate('2026-04-02T00:00:00.000Z'),
            basalBodyTemperatureCelsius: 36.62,
            ovulationTestResult: 1,
            cervicalFluid: 'egg white',
            hadSex: true,
            notes: null,
        },
        fertilitySignalItems: [
            {
                textKey: 'CYCLE_TRACKING.BBT_SUMMARY',
                params: { value: '36.62' },
            },
            {
                textKey: 'CYCLE_TRACKING.OVULATION_TEST_POSITIVE_SUMMARY',
            },
        ],
        carePromptItems: [
            {
                id: 'heavy-flow',
                textKey: 'CYCLE_TRACKING.CARE_HEAVY_FLOW',
            },
        ],
        notes: 'felt tired',
        dateLabel: 'Apr 2, 2026',
        accentColor: 'var(--fd-color-red-600)',
        badgeLabelKey: 'CYCLE_TRACKING.BADGE_PERIOD',
    },
];

let fixture: ComponentFixture<CycleDaysCardComponent>;

beforeEach(() => {
    TestBed.configureTestingModule({
        imports: [CycleDaysCardComponent],
        providers: [provideTranslateTesting()],
    });

    fixture = TestBed.createComponent(CycleDaysCardComponent);
});

describe('CycleDaysCardComponent', () => {
    it.each([
        { title: 'shows loading state', isLoading: true, visible: 'CYCLE_TRACKING.LOADING', hidden: 'CYCLE_TRACKING.NO_DAYS' },
        {
            title: 'shows empty state when there are no days',
            isLoading: false,
            visible: 'CYCLE_TRACKING.NO_DAYS',
            hidden: 'CYCLE_TRACKING.LOADING',
        },
    ])('$title', ({ isLoading, visible, hidden }) => {
        fixture.componentRef.setInput('isLoading', isLoading);
        fixture.componentRef.setInput('items', []);
        fixture.detectChanges();

        expect(getText()).toContain(visible);
        expect(getText()).not.toContain(hidden);
    });

    it('renders day symptoms and notes', () => {
        fixture.componentRef.setInput('isLoading', false);
        fixture.componentRef.setInput('items', ITEMS);
        fixture.detectChanges();

        expect(getText()).toContain('Apr 2, 2026');
        expect(getText()).toContain('CYCLE_TRACKING.BLEEDING_TYPE_BLEEDING');
        expect(getText()).toContain('CYCLE_TRACKING.SYMPTOM_SLEEP');
        expect(getText()).toContain('CYCLE_TRACKING.SEVERITY_MODERATE');
        expect(getText()).not.toContain('CYCLE_TRACKING.SYMPTOM_VALUE');
        expect(getText()).toContain('CYCLE_TRACKING.BBT_SUMMARY');
        expect(getText()).toContain('CYCLE_TRACKING.CARE_HEAVY_FLOW');
        expect(getText()).toContain('felt tired');
    });

    it('emits clear day when day delete action is clicked', () => {
        const clearDay = vi.fn();
        fixture.componentInstance.clearDay.subscribe(clearDay);
        fixture.componentRef.setInput('isLoading', false);
        fixture.componentRef.setInput('items', ITEMS);
        fixture.detectChanges();

        getDeleteButton().click();

        expect(clearDay).toHaveBeenCalledWith('2026-04-02T00:00:00.000Z');
    });

    it('emits edit day when day edit action is clicked', () => {
        const editDay = vi.fn();
        fixture.componentInstance.editDay.subscribe(editDay);
        fixture.componentRef.setInput('isLoading', false);
        fixture.componentRef.setInput('items', ITEMS);
        fixture.detectChanges();

        getEditButton().click();

        expect(editDay).toHaveBeenCalledWith('2026-04-02T00:00:00.000Z');
    });
});

describe('Journal row actions', () => {
    it('keeps the inferred start confirmation accessible and blocks overlapping writes', () => {
        const confirm = vi.fn();
        fixture.componentInstance.confirmPeriodStart.subscribe(confirm);
        fixture.componentRef.setInput('isLoading', false);
        fixture.componentRef.setInput(
            'items',
            ITEMS.map(item => ({ ...item, isPeriodStart: true, isPeriodStartConfirmed: false })),
        );
        fixture.detectChanges();
        const button = (fixture.nativeElement as HTMLElement).querySelector('button[aria-label="CYCLE_TRACKING.CONFIRM_PERIOD_START"]');
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error('Expected a confirm action on the inferred start');
        }
        button.click();
        expect(confirm).toHaveBeenCalledExactlyOnceWith('2026-04-02T00:00:00.000Z');
        fixture.componentRef.setInput('confirmingDate', '2026-04-02T00:00:00.000Z');
        fixture.detectChanges();
        expect(button.disabled).toBe(true);
        expect(getDeleteButton().disabled).toBe(true);
        expect(getEditButton().disabled).toBe(true);
    });

    it('shows a confirmed period with no daily log as an add-only entry', () => {
        fixture.componentRef.setInput('isLoading', false);
        fixture.componentRef.setInput(
            'items',
            ITEMS.map(item => ({ ...item, episodeOnly: true, isPeriodStart: true, isPeriodStartConfirmed: true })),
        );
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
        expect(host.querySelector('button[aria-label="CYCLE_TRACKING.LOG_SELECTED_DAY"]')).toBeInstanceOf(HTMLButtonElement);
        expect(host.querySelector('button[aria-label="CYCLE_TRACKING.CLEAR_DAY"]')).toBeNull();
    });
});

function getText(): string {
    return (fixture.nativeElement as HTMLElement).textContent;
}

function getDeleteButton(): HTMLButtonElement {
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[aria-label="CYCLE_TRACKING.CLEAR_DAY"]');
    if (button === null) {
        throw new Error('Expected clear day button to be rendered.');
    }

    return button;
}

function getEditButton(): HTMLButtonElement {
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[aria-label="CYCLE_TRACKING.EDIT_DAY"]');
    if (button === null) {
        throw new Error('Expected edit day button to be rendered.');
    }

    return button;
}
