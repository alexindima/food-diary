import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { FastingHistorySessionViewModel } from '../../lib/fasting-page.types';
import { FastingHistoryItemComponent } from './fasting-history-item';

describe('FastingHistoryItemComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [FastingHistoryItemComponent],
            providers: [provideTranslateTesting()],
        });
    });

    it('renders session summary and notes', () => {
        const fixture = createComponent(createHistoryItem());
        const text = getElement(fixture).textContent;

        expect(text).toContain('May 16');
        expect(text).toContain('Intermittent');
        expect(text).toContain('16:8');
        expect(text).toContain('Felt good');
    });

    it('emits chart and toggle actions when check-ins are available', () => {
        const fixture = createComponent(createHistoryItem({ canViewChart: true }));
        const chartOpen = vi.fn();
        const historyToggle = vi.fn();
        fixture.componentInstance['chartOpen'].subscribe(chartOpen);
        fixture.componentInstance['historyToggle'].subscribe(historyToggle);
        const element = getElement(fixture);

        const chart = getButtonByText(element, 'FASTING.SHOW_CHECK_IN_CHART');
        const toggle = getButtonByText(element, 'FASTING.SHOW_CHECK_INS');
        expect(chart.classList.contains('fd-ui-button--appearance-inline-action')).toBe(true);
        expect(toggle.classList.contains('fd-ui-button--appearance-inline-action')).toBe(true);
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        chart.click();
        toggle.click();

        expect(chartOpen).toHaveBeenCalledWith(fixture.componentInstance['historyItem']().session);
        expect(historyToggle).toHaveBeenCalledWith('session-1');
    });

    it('does not render check-in controls when the session has no check-ins', () => {
        const fixture = createComponent(createHistoryItem({ hasCheckIns: false, checkInCount: 0, canViewChart: false }));
        const text = getElement(fixture).textContent;

        expect(text).not.toContain('FASTING.HISTORY_CHECK_INS_COUNT');
        expect(text).not.toContain('FASTING.SHOW_CHECK_IN_CHART');
    });

    /* eslint-disable @typescript-eslint/no-magic-numbers -- The table covers Russian pluralization boundaries. */
    it.each([
        [1, 'ONE'],
        [2, 'FEW'],
        [5, 'MANY'],
        [11, 'MANY'],
        [21, 'ONE'],
    ])('selects the correct check-in count form for %i', (count, suffix) => {
        const fixture = createComponent(createHistoryItem({ checkInCount: count }));

        expect(fixture.componentInstance['checkInCountKey']()).toBe(`FASTING.HISTORY_CHECK_INS_COUNT_${suffix}`);
    });
    /* eslint-enable @typescript-eslint/no-magic-numbers -- Re-enable the rule after the boundary table. */
});

function createComponent(historyItem: FastingHistorySessionViewModel): ComponentFixture<FastingHistoryItemComponent> {
    const fixture = TestBed.createComponent(FastingHistoryItemComponent);
    fixture.componentRef.setInput('historyItem', historyItem);
    fixture.detectChanges();

    return fixture;
}

function getElement(fixture: ComponentFixture<FastingHistoryItemComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}

function getButtonByText(element: HTMLElement, text: string): HTMLButtonElement {
    const button = Array.from(element.querySelectorAll('button')).find(item => item.textContent.includes(text));
    if (button === undefined) {
        throw new Error(`Button with text "${text}" was not found.`);
    }

    return button;
}

function createHistoryItem(overrides: Partial<FastingHistorySessionViewModel> = {}): FastingHistorySessionViewModel {
    return {
        session: {
            id: entityId<'fasting-session'>('session-1'),
            startedAtUtc: utcInstant('2026-05-16T08:00:00.000Z'),
            endedAtUtc: utcInstant('2026-05-16T18:00:00.000Z'),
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
            isCompleted: true,
            status: 'Completed',
            notes: 'Felt good',
            checkInAtUtc: null,
            hungerLevel: null,
            energyLevel: null,
            moodLevel: null,
            symptoms: [],
            checkInNotes: null,
            checkIns: [],
        },
        startedAtLabel: 'May 16',
        accentColor: 'green',
        sessionTypeLabel: 'Intermittent',
        protocolDisplay: '16:8',
        badgeKey: 'FASTING.STATUS.COMPLETED',
        hasCheckIns: true,
        checkInCount: 2,
        canViewChart: false,
        isExpanded: false,
        checkInRegionId: 'check-ins-session-1',
        toggleKey: 'FASTING.SHOW_CHECK_INS',
        visibleCheckIns: [],
        canLoadMoreCheckIns: false,
        ...overrides,
    };
}
