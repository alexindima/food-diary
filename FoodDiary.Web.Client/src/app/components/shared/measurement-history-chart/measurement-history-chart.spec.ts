import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import type { HistoryCustomRange } from '../../../shared/lib/history-range.utils';
import {
    buildMeasurementChartPeriod,
    buildMeasurementChartPoints,
    type MeasurementChartPoint,
} from '../../../shared/measurements/measurement-chart.mapper';
import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { MeasurementHistoryChartComponent } from './measurement-history-chart';
import { MeasurementHistoryPlotComponent } from './measurement-history-plot';

const PLOT_WIDTH = 100;
const LAST_X = 96;
const CHART_VALUE = 74.2;
const DESIRED_WEIGHT = 70;
const DAY_ONE = calendarDate('2026-11-06');
const DAY_TWO = calendarDate('2026-11-07');
const POINTS = buildMeasurementChartPoints(
    [
        { startDate: DAY_ONE, endDate: DAY_ONE, reading: CHART_VALUE - 1 },
        { startDate: DAY_TWO, endDate: DAY_TWO, reading: CHART_VALUE },
    ],
    'en',
    point => point.reading,
);

describe('MeasurementHistoryChartComponent', () => {
    it.each(['2026-11-07', '2026-11-07T00:00:00', '2026-11-07T00:00:00.000Z'])(
        'preserves the latest calendar day from %s when the period is empty',
        async latestDate => {
            const { fixture, root } = await setupComponentAsync([]);
            fixture.componentRef.setInput('latestValue', CHART_VALUE);
            fixture.componentRef.setInput('latestDate', latestDate);
            fixture.detectChanges();
            expect(root.textContent).toContain('7 November 2026');
        },
    );

    it('shows a retry action instead of an empty period on load failure', async () => {
        const { component, fixture, root } = await setupComponentAsync([]);
        const retry = vi.fn();
        component.retry.subscribe(retry);
        fixture.componentRef.setInput('hasError', true);
        fixture.detectChanges();
        expect(root.querySelector('[role="alert"]')?.textContent).toContain('MEASUREMENT_HISTORY.ERROR_LOAD_CHART');
        clickEmptyAction(root);
        expect(retry).toHaveBeenCalledOnce();
    });

    it('shows only skeletons during initial loading and preserves the loaded plot on refresh', async () => {
        const { fixture, root } = await setupComponentAsync([], true);
        expect(root.querySelector('fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(root.querySelector('button')).toBeNull();
        fixture.componentRef.setInput('loading', 'idle');
        fixture.componentRef.setInput('chartPoints', POINTS);
        fixture.detectChanges();
        const plot = root.querySelector('fd-measurement-history-plot');
        expect(plot).toBeInstanceOf(HTMLElement);
        fixture.componentRef.setInput('loading', 'refreshing');
        fixture.detectChanges();
        expect(root.querySelector('.fd-ui-card')?.getAttribute('aria-busy')).toBe('true');
        expect(root.querySelector('fd-measurement-history-plot')).toBe(plot);
        expect(root.querySelector('fd-skeleton')).toBeNull();
    });

    it('offers the latest measurement when the selected period is empty', async () => {
        const { component, fixture, root } = await setupComponentAsync([]);
        expect(root.textContent).toContain('MEASUREMENT_HISTORY.EMPTY_TITLE');
        const showLatest = vi.fn();
        component.showLatest.subscribe(showLatest);
        fixture.componentRef.setInput('latestValue', CHART_VALUE);
        fixture.componentRef.setInput('latestDate', DAY_TWO);
        fixture.detectChanges();
        expect(root.textContent).toContain('MEASUREMENT_HISTORY.EMPTY_PERIOD_TITLE');
        clickEmptyAction(root);
        expect(showLatest).toHaveBeenCalledOnce();
    });

    it('offers to add another day when a single weight exists', async () => {
        const { component, root } = await setupComponentAsync(POINTS.slice(1));
        const add = vi.fn();
        component.addEntry.subscribe(add);
        expect(root.textContent).toContain('MEASUREMENT_HISTORY.SINGLE_DESCRIPTION');
        expect(root.textContent).toContain('74.2');
        expect(root.querySelectorAll('.dot')).toHaveLength(1);
        expect(root.querySelector('.change fd-ui-icon')).toBeNull();
        const button = root.querySelector<HTMLButtonElement>('.single button');
        expect(button).toBeInstanceOf(HTMLButtonElement);
        button?.click();
        expect(add).toHaveBeenCalledOnce();
    });
});

describe('Measurement history plot', () => {
    it('updates the label and marker positions when the period grows without more measurements', async () => {
        const { component, fixture, root } = await setupComponentAsync(POINTS);
        const highlight = vi.fn();
        component.highlightDate.subscribe(highlight);
        expect(root.querySelector<HTMLElement>('.dot')?.style.left).toBe('0%');
        fixture.componentRef.setInput('period', buildMeasurementChartPeriod({ dateFrom: '2026-08-07', dateTo: DAY_TWO }));
        fixture.detectChanges();
        expect(root.querySelector('.summary')?.textContent).toContain('August');
        expect(root.querySelector<HTMLElement>('.dot')?.style.left).not.toBe('0%');
        const plot = root.querySelector<HTMLElement>('[role=slider]');
        if (plot === null) {
            throw new Error('Missing chart');
        }
        vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, PLOT_WIDTH, PLOT_WIDTH));
        fixture.componentRef.setInput('highlightedDate', DAY_ONE);
        fixture.detectChanges();
        plot.dispatchEvent(new MouseEvent('pointermove', { clientX: 0 }));
        expect(highlight).toHaveBeenLastCalledWith(null);
    });
});

describe('Measurement history display and interactions', () => {
    it('displays a gain with the correct arrow, signed value, and unit conversion', async () => {
        const { fixture, root } = await setupComponentAsync(POINTS);
        expect(root.querySelector('.change')?.textContent).toContain('+1');
        expect(root.querySelector('.change fd-ui-icon')?.textContent).toContain('trending_up');
        TestBed.inject(MeasurementSystemService).setSystem('imperial');
        fixture.detectChanges();
        expect(root.querySelector('.change')?.textContent).toContain('+2.2');
        expect(root.querySelector('.change')?.textContent).toContain('GENERAL.UNITS.LB');
    });

    it('uses the waist title, centimetres and inches for the same dates', async () => {
        const { fixture, root } = await setupComponentAsync(POINTS);
        fixture.componentRef.setInput('metric', 'waist');
        fixture.detectChanges();
        expect(root.textContent).toContain('WAIST_HISTORY.CHART_TITLE');
        expect(root.querySelector('.change')?.textContent).toContain('GENERAL.UNITS.CM');
        expect(root.querySelector('[data-tour-id="waist-history-period"]')).toBeInstanceOf(HTMLElement);
        TestBed.inject(MeasurementSystemService).setSystem('imperial');
        fixture.detectChanges();
        expect(root.querySelector('.change')?.textContent).toContain('GENERAL.UNITS.IN');
        expect(root.querySelector('.change')?.textContent).toContain('+0.39');
    });

    it('synchronizes calendar focus, keyboard navigation, and pointer selection', async () => {
        const { component, fixture, root } = await setupComponentAsync(POINTS);
        const highlight = vi.fn();
        component.highlightDate.subscribe(highlight);
        const plot = root.querySelector<HTMLElement>('[role=slider]');
        if (plot === null) {
            throw new Error('Missing chart');
        }
        expect(root.querySelectorAll('.dot')).toHaveLength(2);
        expect(root.querySelector('.tip')).toBeNull();
        plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
        expect(highlight).toHaveBeenLastCalledWith(DAY_ONE);
        fixture.componentRef.setInput('highlightedDate', DAY_ONE);
        fixture.detectChanges();
        expect(root.querySelector('.tip')?.textContent).toContain('73.2');
        expect(plot.getAttribute('aria-valuetext')).toContain('November 6');
        vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, PLOT_WIDTH, PLOT_WIDTH));
        plot.dispatchEvent(new MouseEvent('pointermove', { clientX: LAST_X }));
        expect(highlight).toHaveBeenLastCalledWith(DAY_TWO);
        plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(highlight).toHaveBeenLastCalledWith(null);
    });

    it('displays a labeled goal and hides it if the goal is removed', async () => {
        const { fixture, root } = await setupComponentAsync(POINTS);
        expect(root.querySelector('.goal')?.textContent).toContain('Goal: 70 kg');
        fixture.componentRef.setInput('goalValue', null);
        fixture.detectChanges();
        expect(root.querySelector('.goal')).toBeNull();
    });

    it('emits preset changes and offers date inputs only for a custom range', async () => {
        const { fixture, root, component } = await setupComponentAsync(POINTS);
        const change = vi.fn();
        component.rangeChange.subscribe(change);
        const week = root.querySelector<HTMLButtonElement>('fd-ui-segmented-toggle button');
        expect(week).toBeInstanceOf(HTMLButtonElement);
        week?.click();
        expect(change).toHaveBeenCalledWith('week');
        expect(root.querySelector('fd-ui-date-range-input')).toBeNull();
        fixture.componentRef.setInput('selectedRange', 'custom');
        fixture.detectChanges();
        expect(root.querySelector('fd-ui-date-range-input')).toBeInstanceOf(HTMLElement);
    });
});

async function setupComponentAsync(
    chartPoints: readonly MeasurementChartPoint[],
    isLoading = false,
): Promise<{
    component: MeasurementHistoryChartComponent;
    fixture: ComponentFixture<MeasurementHistoryChartComponent>;
    root: HTMLElement;
}> {
    await TestBed.configureTestingModule({
        imports: [MeasurementHistoryChartComponent],
        providers: [provideRouter([]), provideTranslateTesting()],
    }).compileComponents();
    const rangeField = TestBed.runInInjectionContext(() => form(signal<{ range: HistoryCustomRange | null }>({ range: null })).range);
    const fixture = TestBed.createComponent(MeasurementHistoryChartComponent);
    fixture.componentRef.setInput('metric', 'weight');
    fixture.componentRef.setInput('selectedRange', 'month');
    fixture.componentRef.setInput('rangeField', rangeField);
    fixture.componentRef.setInput('loading', isLoading ? 'initial' : 'idle');
    fixture.componentRef.setInput('period', buildMeasurementChartPeriod({ dateFrom: DAY_ONE, dateTo: DAY_TWO }));
    fixture.componentRef.setInput('chartPoints', chartPoints);
    fixture.componentRef.setInput('goalValue', DESIRED_WEIGHT);
    fixture.componentRef.setInput('goalLabel', 'Goal: 70 kg');
    fixture.detectChanges();

    return { component: fixture.componentInstance, fixture, root: fixture.nativeElement as HTMLElement };
}

function clickEmptyAction(root: HTMLElement): void {
    const button = root.querySelector<HTMLButtonElement>('.empty button');
    expect(button).toBeInstanceOf(HTMLButtonElement);
    button?.click();
}

describe('Measurement plot interactions', () => {
    it('keeps the last touch selection, ignores unrelated keys and clears a mouse preview on exit', async () => {
        const { fixture, root, component } = await setupComponentAsync(POINTS);
        const plot = root.querySelector<HTMLElement>('[role=slider]');
        if (plot === null) {
            throw new Error('Missing plot');
        }
        const change = vi.fn();
        component.highlightDate.subscribe(change);
        plot.dispatchEvent(new MouseEvent('pointermove'));
        plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
        plot.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'touch' }));
        expect(change).not.toHaveBeenCalled();
        fixture.componentRef.setInput('highlightedDate', DAY_TWO);
        fixture.detectChanges();
        vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, PLOT_WIDTH, PLOT_WIDTH));
        plot.dispatchEvent(new MouseEvent('pointermove', { clientX: LAST_X }));
        expect(change).not.toHaveBeenCalled();
        plot.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
        expect(change).toHaveBeenCalledExactlyOnceWith(null);
    });

    it('shows direction for a goal above or below the series and none for an unset goal', async () => {
        const { fixture } = await setupComponentAsync(POINTS);
        const plot = fixture.debugElement
            .query(By.directive(MeasurementHistoryPlotComponent))
            .injector.get(MeasurementHistoryPlotComponent);
        const aboveRange = 200;
        for (const [goal, direction] of [
            [aboveRange, '↑'],
            [1, '↓'],
            [null, ''],
        ] as const) {
            fixture.componentRef.setInput('goalValue', goal);
            fixture.detectChanges();
            expect(plot['goalDirection']()).toBe(direction);
        }
    });

    it('uses zero for an empty chart count', async () => {
        const { component } = await setupComponentAsync([]);
        expect(component['countKey']()).toBe('MEASUREMENT_HISTORY.MEASUREMENT_COUNT.other');
    });
});
