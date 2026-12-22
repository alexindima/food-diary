import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../src/testing/required-item';
import { FdUiLineChartComponent, type FdUiLineChartPoint } from './fd-ui-line-chart';

const TREND_POINT_COUNT = 3;
const CHART_LEFT_X = 2;
const CHART_RIGHT_X = 98;
const SPARKLINE_CHART_LEFT_X = 0;
const SPARKLINE_CHART_RIGHT_X = 100;
const EDGE_CHART_BOTTOM_Y = 64;
const CHART_TOP_Y = 6;
const CHART_BOTTOM_Y = 58;
const SPARKLINE_AREA_BASELINE_Y = 63.2;
const EXPLICIT_MAX_VALUE = 5;
const GRID_LINE_COUNT = 5;
const GRID_POINT_COUNT = 2;
const LIMITED_LABEL_COUNT = 14;
const MONTH_LABEL_COUNT = 11;
const DEFAULT_MAX_VALUE = 100;
const FLAT_VALUE = 80;
const HIGH_CALORIE_VALUE = 7901;
const SMALL_NUTRIENT_VALUE = 58;
const SMALL_MULTI_SERIES_VALUE = 24;
const X_AXIS_RECT_TOP = 100;
const X_AXIS_RECT_WIDTH = 500;
const X_LABEL_RECT_WIDTH = 80;
const X_LABEL_RECT_GAP = 200;
const LONG_X_LABEL_RECT_HEIGHT = 80;
const SHORT_X_LABEL_RECT_HEIGHT = 40;
const CALENDAR_DATE_LABEL_LENGTH = 10;
const FIRST_ROTATED_LABEL_VALUE = 3;
const LAST_ROTATED_LABEL_VALUE = 5;
const MULTI_SERIES_COUNT = 4;
const MULTI_SERIES_POINT_COUNT = 8;
const GAP_SEGMENT_COUNT = 2;
const QUARTER_POSITION_X = 25;
const REFERENCE_LINE_VALUE = 75;
const REFERENCE_SERIES_MAX_VALUE = 118;
const CALORIE_CHART_MAX = 2500;
const CALORIE_GOAL_NEAR_TOP = 2400;

// eslint-disable-next-line max-lines-per-function -- Line chart primitive behaviors are easier to scan in one component suite.
describe('FdUiLineChartComponent', () => {
    let component: FdUiLineChartComponent;
    let fixture: ComponentFixture<FdUiLineChartComponent>;

    const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const getText = (selector: string): string => getHostText(host(), selector);
    const getPath = (selector: string): string => host().querySelector(selector)?.getAttribute('d') ?? '';

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [FdUiLineChartComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(FdUiLineChartComponent);
        component = fixture.componentInstance;
    });

    it('keeps just the selected marker on a sparkline with a gap', () => {
        fixture.componentRef.setInput('density', 'sparkline');
        fixture.componentRef.setInput('showPoints', false);
        fixture.componentRef.setInput('connectNulls', false);
        fixture.componentRef.setInput('points', [
            { label: 'Mon', value: 80 },
            { label: 'Tue', value: 79, showMarker: true },
            { label: 'Wed', value: null, showMarker: true },
            { label: 'Thu', value: 75 },
            { label: 'Fri', value: 82 },
        ]);
        fixture.detectChanges();
        expect(host().querySelectorAll('.fd-ui-line-chart__line')).toHaveLength(GAP_SEGMENT_COUNT);
        const markers = host().querySelectorAll('.fd-ui-line-chart__point');
        expect(markers).toHaveLength(1);
        expect(requiredItem(markers, 0).getAttribute('title')).toBe('Tue: 79');
    });

    it('renders line path and point titles', () => {
        fixture.componentRef.setInput('title', 'Weight');
        fixture.componentRef.setInput('points', [
            { label: 'Mon', value: 80 },
            { label: 'Tue', value: 79 },
            { label: 'Wed', value: 81 },
        ]);
        fixture.detectChanges();

        expect(component['pointViews']()).toHaveLength(TREND_POINT_COUNT);
        expect(getPath('.fd-ui-line-chart__line')).toMatch(/^M .+ C /u);
        expect(component['pointViews']()[0]?.x).toBe(CHART_LEFT_X);
        expect(component['pointViews']()[TREND_POINT_COUNT - 1]?.x).toBe(CHART_RIGHT_X);
        expect(host().querySelectorAll('.fd-ui-line-chart__point')).toHaveLength(TREND_POINT_COUNT);
        expect(host().querySelector('.fd-ui-line-chart__point')?.getAttribute('title')).toBe('Mon: 80');
        expect(component['ariaLabel']()).toBe('Weight: Mon 80, Tue 79, Wed 81');
    });

    it('reserves the measured height of rotated labels inside the chart flow', async () => {
        const restore = mockXAxisLabelGeometry();
        try {
            fixture.componentRef.setInput('showAxisLabels', true);
            fixture.componentRef.setInput('points', [
                { label: '2026-10-16T00:00:00Z', value: 3 },
                { label: '2026-10-17T00:00:00Z', value: 5 },
            ]);
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();

            expect(host().querySelector<HTMLElement>('.fd-ui-line-chart__x-axis')?.style.minHeight).toContain('84px');
            expect(component['pointViews']().map(point => point.value)).toEqual([FIRST_ROTATED_LABEL_VALUE, LAST_ROTATED_LABEL_VALUE]);
        } finally {
            restore();
        }
    });

    it('releases extra axis height after long labels become shorter', async () => {
        const restore = mockXAxisLabelGeometry();
        try {
            fixture.componentRef.setInput('showAxisLabels', true);
            fixture.componentRef.setInput('points', [{ label: '2026-10-17T00:00:00Z', value: 5 }]);
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(host().querySelector<HTMLElement>('.fd-ui-line-chart__x-axis')?.style.minHeight).toContain('84px');

            fixture.componentRef.setInput('points', [{ label: '2026-10-17', value: 5 }]);
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(host().querySelector<HTMLElement>('.fd-ui-line-chart__x-axis')?.style.minHeight).toContain('44px');
        } finally {
            restore();
        }
    });

    it('uses the stacked baseline after an angled chart changes layout', async () => {
        const restore = mockXAxisLabelGeometry();
        try {
            fixture.componentRef.setInput('showAxisLabels', true);
            fixture.componentRef.setInput('points', [{ label: '2026-10-17T00:00:00Z', value: 5 }]);
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(host().querySelector<HTMLElement>('.fd-ui-line-chart__x-axis')?.style.minHeight).toContain('84px');

            fixture.componentRef.setInput('xAxisLabelLayout', 'stacked');
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(host().querySelector<HTMLElement>('.fd-ui-line-chart__x-axis')?.style.minHeight).toContain(
                '--fd-line-chart-stacked-axis-height',
            );
        } finally {
            restore();
        }
    });

    it('reserves additional wrapped lines in localized stacked labels', async () => {
        const restore = mockXAxisLabelGeometry();
        try {
            fixture.componentRef.setInput('showAxisLabels', true);
            fixture.componentRef.setInput('xAxisLabelLayout', 'stacked');
            fixture.componentRef.setInput('points', [{ label: '20\nсент. – 22\nсент.', value: 5 }]);
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();

            expect(host().querySelector<HTMLElement>('.fd-ui-line-chart__x-axis')?.style.minHeight).toContain('84px');
        } finally {
            restore();
        }
    });

    it('can render an area path', () => {
        fixture.componentRef.setInput('showArea', true);
        fixture.componentRef.setInput('points', [
            { label: 'One', value: 1 },
            { label: 'Two', value: 2 },
        ]);
        fixture.detectChanges();

        expect(getPath('.fd-ui-line-chart__area')).toMatch(/^M .+ Z$/u);
    });

    it('shows an out-of-range target as a directional label without a misleading line', () => {
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('points', [
            { label: 'One', value: 113 },
            { label: 'Two', value: 118 },
        ]);
        fixture.componentRef.setInput('referenceLines', [{ value: REFERENCE_LINE_VALUE, label: 'Goal: 75 kg' }]);
        fixture.detectChanges();

        const referenceLine = host().querySelector('.fd-ui-line-chart__reference-line');
        const referenceLabel = host().querySelector('.fd-ui-line-chart__reference-label');

        expect(referenceLine).toBeNull();
        expect(referenceLabel?.classList.contains('fd-ui-line-chart__reference-label--bottom')).toBe(true);
        expect(referenceLabel?.textContent).toContain('↓ Goal: 75 kg');
        expect(component['pointViews']()[0]?.y).toBeLessThan(CHART_BOTTOM_Y);
        expect(component['gridLines']().at(-1)?.label).not.toBe('113');
        expect(component['resolvedMaxValue']()).toBe(REFERENCE_SERIES_MAX_VALUE);
    });

    it('can hide reference lines outside the data range', () => {
        fixture.componentRef.setInput('points', [
            { label: 'One', value: 113 },
            { label: 'Two', value: 118 },
        ]);
        fixture.componentRef.setInput('referenceLines', [{ value: REFERENCE_LINE_VALUE, outOfRangeBehavior: 'hide' }]);
        fixture.detectChanges();

        expect(host().querySelector('.fd-ui-line-chart__reference-line')).toBeNull();
    });

    it('places a reference label below a line near the top edge', () => {
        fixture.componentRef.setInput('points', [
            { label: 'One', value: 2000 },
            { label: 'Two', value: 500 },
        ]);
        fixture.componentRef.setInput('minValue', 0);
        fixture.componentRef.setInput('maxValue', CALORIE_CHART_MAX);
        fixture.componentRef.setInput('verticalEdgeInset', 'none');
        fixture.componentRef.setInput('referenceLines', [{ value: CALORIE_GOAL_NEAR_TOP, label: 'Goal 2,400' }]);
        fixture.detectChanges();

        expect(host().querySelector('.fd-ui-line-chart__reference-label--top')).not.toBeNull();
    });

    it('uses full horizontal range for sparklines', () => {
        fixture.componentRef.setInput('density', 'sparkline');
        fixture.componentRef.setInput('points', [
            { label: 'One', value: 1 },
            { label: 'Two', value: 2 },
        ]);
        fixture.detectChanges();

        expect(component['pointViews']()[0]?.x).toBe(SPARKLINE_CHART_LEFT_X);
        expect(component['pointViews']()[1]?.x).toBe(SPARKLINE_CHART_RIGHT_X);
    });

    it('supports proportional x positions and value suffixes', () => {
        fixture.componentRef.setInput('valueSuffix', 'kg');
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('points', [
            { label: 'Jul 7', value: 118, xPosition: 0 },
            { label: 'Jul 14', value: 116, xPosition: 0.25 },
            { label: 'Aug 4', value: 113, xPosition: 1 },
        ]);
        fixture.detectChanges();

        expect(component['pointViews']()[1]?.x).toBe(QUARTER_POSITION_X);
        expect(requiredItem(host().querySelectorAll('.fd-ui-line-chart__point'), 1).getAttribute('title')).toBe('Jul 14: 116 kg');
        expect((host().querySelectorAll('.fd-ui-line-chart__x-axis span')[1] as HTMLElement).style.left).toBe('25%');
        expect(component['ariaLabel']()).toContain('Aug 4 113 kg');
    });

    it('shows a localized unit once and aligns the plot with its axis', () => {
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('locale', 'ru');
        fixture.componentRef.setInput('valueSuffix', 'см');
        fixture.componentRef.setInput('points', [{ label: 'June', value: 82.1 }]);
        fixture.detectChanges();
        expect(host().querySelector('.fd-ui-line-chart__y-axis-unit')?.textContent).toBe('см');
        expect(component['gridLines']().every(line => !line.label.includes('см'))).toBe(true);
        expect(host().querySelector('.fd-ui-line-chart__point')?.getAttribute('title')).toContain('82,1 см');
        expect(component['chartLeft']()).toBe(0);
        expect(component['chartRight']()).toBe(SPARKLINE_CHART_RIGHT_X);
    });

    it('extends sparkline area below the zero line stroke', () => {
        fixture.componentRef.setInput('density', 'sparkline');
        fixture.componentRef.setInput('showArea', true);
        fixture.componentRef.setInput('points', [
            { label: 'One', value: 0 },
            { label: 'Two', value: 2 },
        ]);
        fixture.detectChanges();

        const area = getPath('.fd-ui-line-chart__area');
        expect(area).toContain(`100 ${SPARKLINE_AREA_BASELINE_Y}`);
        expect(area).toContain(`0 ${SPARKLINE_AREA_BASELINE_Y}`);
    });

    it('can render multiple line series with a shared y-axis', () => {
        fixture.componentRef.setInput('series', [
            {
                label: 'Proteins',
                color: 'blue',
                points: [
                    { label: 'Mon', value: 10 },
                    { label: 'Tue', value: 20 },
                ],
            },
            {
                label: 'Fats',
                color: 'gold',
                points: [
                    { label: 'Mon', value: 5 },
                    { label: 'Tue', value: 15 },
                ],
            },
            {
                label: 'Carbs',
                color: 'green',
                points: [
                    { label: 'Mon', value: 25 },
                    { label: 'Tue', value: 30 },
                ],
            },
            {
                label: 'Fiber',
                color: 'purple',
                points: [
                    { label: 'Mon', value: 2 },
                    { label: 'Tue', value: 4 },
                ],
            },
        ]);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('showGrid', true);
        fixture.detectChanges();

        expect(host().querySelectorAll('.fd-ui-line-chart__line')).toHaveLength(MULTI_SERIES_COUNT);
        expect(host().querySelectorAll('.fd-ui-line-chart__point')).toHaveLength(MULTI_SERIES_POINT_COUNT);
        expect(host().querySelectorAll('.fd-ui-line-chart__legend .fd-ui-chart-legend__item')).toHaveLength(MULTI_SERIES_COUNT);
        expect(host().querySelector('.fd-ui-line-chart__legend')?.textContent).toContain('Proteins');
        expect(component['ariaLabel']()).toContain('Proteins Mon 10');
    });

    it('connects line and area paths across null values by default', () => {
        fixture.componentRef.setInput('showArea', true);
        fixture.componentRef.setInput('points', [
            { label: 'Mon', value: 1 },
            { label: 'Tue', value: 2 },
            { label: 'Wed', value: null },
            { label: 'Thu', value: 4 },
            { label: 'Fri', value: 5 },
        ]);
        fixture.detectChanges();

        expect(host().querySelectorAll('.fd-ui-line-chart__line')).toHaveLength(1);
        expect(host().querySelectorAll('.fd-ui-line-chart__area')).toHaveLength(1);
        expect(getPath('.fd-ui-line-chart__line').match(/\bM\b/g)).toHaveLength(1);
    });

    it('can break line and area paths around null values', () => {
        fixture.componentRef.setInput('connectNulls', false);
        fixture.componentRef.setInput('showArea', true);
        fixture.componentRef.setInput('points', [
            { label: 'Mon', value: 1 },
            { label: 'Tue', value: 2 },
            { label: 'Wed', value: null },
            { label: 'Thu', value: 4 },
            { label: 'Fri', value: 5 },
        ]);
        fixture.detectChanges();

        const segments = [...host().querySelectorAll('.fd-ui-line-chart__line')];
        expect(segments).toHaveLength(GAP_SEGMENT_COUNT);
        expect(host().querySelectorAll('.fd-ui-line-chart__area')).toHaveLength(GAP_SEGMENT_COUNT);
        for (const segment of segments) {
            expect(segment.getAttribute('d')?.match(/\bM\b/g)).toHaveLength(1);
        }
    });

    it('can use an explicit value range', () => {
        fixture.componentRef.setInput('points', [{ label: 'One', value: 3 }]);
        fixture.componentRef.setInput('minValue', 1);
        fixture.componentRef.setInput('maxValue', EXPLICIT_MAX_VALUE);
        fixture.detectChanges();

        expect(component['pointViews']()[0]?.y).toBe((CHART_TOP_Y + CHART_BOTTOM_Y) / 2);
    });

    it('can render axis labels', () => {
        fixture.componentRef.setInput('points', [
            { label: 'Mon', value: 80 },
            { label: 'Wed', value: 81.5 },
        ]);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('valueSuffix', 'kg');
        fixture.detectChanges();

        expect(host().querySelector('.fd-ui-line-chart__x-axis')?.textContent).toContain('Mon');
        expect(host().querySelector('.fd-ui-line-chart__x-axis')?.textContent).toContain('Wed');
        expect(host().querySelector('.fd-ui-line-chart__y-axis')?.textContent).toContain('81.5');
        expect(host().querySelectorAll('.fd-ui-line-chart__y-axis-label')).toHaveLength(GRID_LINE_COUNT);
        expect(host().querySelector('.fd-ui-line-chart__y-axis')?.textContent).toContain('80');
    });

    it('can plot against both vertical edges without an internal inset', () => {
        fixture.componentRef.setInput('points', [
            { label: 'Mon', value: 0 },
            { label: 'Tue', value: EXPLICIT_MAX_VALUE },
        ]);
        fixture.componentRef.setInput('minValue', 0);
        fixture.componentRef.setInput('maxValue', EXPLICIT_MAX_VALUE);
        fixture.componentRef.setInput('verticalEdgeInset', 'none');
        fixture.detectChanges();

        expect(component['chartTop']()).toBe(0);
        expect(component['chartBottom']()).toBe(EDGE_CHART_BOTTOM_Y);
    });

    it('can plot against both horizontal edges without an internal inset', () => {
        fixture.componentRef.setInput('points', [
            { label: 'Mon', value: 0 },
            { label: 'Tue', value: EXPLICIT_MAX_VALUE },
        ]);
        fixture.componentRef.setInput('horizontalEdgeInset', 'none');
        fixture.detectChanges();

        expect(component['chartLeft']()).toBe(0);
        expect(component['chartRight']()).toBe(SPARKLINE_CHART_RIGHT_X);
    });

    it('supports stacked x-axis labels', () => {
        fixture.componentRef.setInput('points', [
            { label: '05\nJul', value: 80 },
            { label: '08\nJul', value: 81 },
        ]);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('xAxisLabelLayout', 'stacked');
        fixture.detectChanges();

        const axis = host().querySelector('.fd-ui-line-chart__x-axis');
        expect(axis?.classList.contains('fd-ui-line-chart__x-axis--stacked')).toBe(true);
        expect(axis?.classList.contains('fd-ui-line-chart__x-axis--stacked-two-lines')).toBe(true);
        expect(axis?.classList.contains('fd-ui-line-chart__x-axis--angled')).toBe(false);
    });

    it('limits x-axis labels while keeping range endpoints', () => {
        const points = Array.from({ length: 15 }, (_, index) => ({ label: `May ${index + 1}`, value: index }));

        fixture.componentRef.setInput('points', points);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.detectChanges();

        const labels = host().querySelectorAll('.fd-ui-line-chart__x-axis span');

        expect(labels).toHaveLength(LIMITED_LABEL_COUNT);
        expect(host().querySelector('.fd-ui-line-chart__x-axis')?.classList.contains('fd-ui-line-chart__x-axis--angled')).toBe(true);
        expect(host().querySelector('.fd-ui-line-chart__x-axis')?.textContent).toContain('May 1');
        expect(host().querySelector('.fd-ui-line-chart__x-axis')?.textContent).toContain('May 15');
    });

    it('shows every x-axis label when the range is within the label limit', () => {
        fixture.componentRef.setInput('points', [
            { label: 'Apr 26', value: 0 },
            { label: 'Apr 29', value: 1 },
            { label: 'May 2', value: 2 },
            { label: 'May 5', value: 3 },
            { label: 'May 8', value: 4 },
            { label: 'May 11', value: 5 },
            { label: 'May 14', value: 6 },
            { label: 'May 17', value: 7 },
            { label: 'May 20', value: 8 },
            { label: 'May 23', value: 9 },
            { label: 'May 26', value: 10 },
        ]);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.detectChanges();

        const labels = host().querySelectorAll('.fd-ui-line-chart__x-axis span');

        expect(labels).toHaveLength(MONTH_LABEL_COUNT);
        expect(host().querySelector('.fd-ui-line-chart__x-axis')?.textContent).toContain('Apr 29');
        expect(host().querySelector('.fd-ui-line-chart__x-axis')?.textContent).toContain('May 8');
        expect(host().querySelector('.fd-ui-line-chart__x-axis')?.textContent).toContain('May 23');
    });

    it('keeps sparse short x-axis labels angled', () => {
        fixture.componentRef.setInput('points', [
            { label: 'A', value: 0 },
            { label: 'B', value: 1 },
            { label: 'C', value: 2 },
        ]);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.detectChanges();

        expect(host().querySelector('.fd-ui-line-chart__x-axis')?.classList.contains('fd-ui-line-chart__x-axis--angled')).toBe(true);
    });

    it('rounds the automatic y-axis maximum to a nice grid value', () => {
        fixture.componentRef.setInput('points', [
            { label: 'May', value: 0 },
            { label: 'June', value: HIGH_CALORIE_VALUE },
        ]);
        fixture.componentRef.setInput('minValue', 0);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('valueSuffix', 'kcal');
        fixture.componentRef.setInput('axisDecimalPlaces', 0);
        fixture.detectChanges();

        expect(host().querySelector('.fd-ui-line-chart__y-axis')?.textContent).toContain('8,000');
        expect(host().querySelector('.fd-ui-line-chart__y-axis')?.textContent).not.toContain('7,901');
    });

    it('can hide the suffix on the y-axis without removing it from point tooltips', () => {
        fixture.componentRef.setInput('points', [
            { label: 'May', value: 0 },
            { label: 'June', value: HIGH_CALORIE_VALUE },
        ]);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('valueSuffix', 'kcal');
        fixture.componentRef.setInput('axisValueSuffix', '');
        fixture.detectChanges();

        expect(host().querySelector('.fd-ui-line-chart__y-axis')?.textContent).not.toContain('kcal');
        expect(host().querySelector('.fd-ui-line-chart__point')?.getAttribute('title')).toContain('kcal');
    });

    it('supports custom y-axis number formatting without changing point tooltips', () => {
        fixture.componentRef.setInput('points', [
            { label: 'May', value: 1000 },
            { label: 'June', value: 2000 },
        ]);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('axisValueFormatter', (value: number) => new Intl.NumberFormat('ru-RU').format(value));
        fixture.detectChanges();

        expect(host().querySelector('.fd-ui-line-chart__y-axis')?.textContent).toContain('2 000');
        expect(host().querySelector('.fd-ui-line-chart__point')?.getAttribute('title')).toContain('1,000');
    });

    it('renders a unit above the y-axis values', () => {
        fixture.componentRef.setInput('points', [
            { label: 'May', value: 0 },
            { label: 'June', value: HIGH_CALORIE_VALUE },
        ]);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('axisUnit', 'kcal');
        fixture.detectChanges();

        expect(host().querySelector('.fd-ui-line-chart__y-axis-unit')?.textContent).toContain('kcal');
    });

    it('uses a proportionate nice y-axis maximum for small values', () => {
        fixture.componentRef.setInput('points', [
            { label: 'May', value: 0 },
            { label: 'June', value: SMALL_NUTRIENT_VALUE },
        ]);
        fixture.componentRef.setInput('minValue', 0);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('valueSuffix', 'g');
        fixture.componentRef.setInput('axisDecimalPlaces', 0);
        fixture.detectChanges();

        expect(host().querySelector('.fd-ui-line-chart__y-axis')?.textContent).toContain('60');
    });

    it('does not force default max when non-zero values are present', () => {
        fixture.componentRef.setInput('series', [
            {
                label: 'Carbs',
                points: [
                    { label: 'May', value: 0 },
                    { label: 'June', value: SMALL_MULTI_SERIES_VALUE },
                ],
            },
        ]);
        fixture.componentRef.setInput('minValue', 0);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('valueSuffix', 'g');
        fixture.componentRef.setInput('axisDecimalPlaces', 0);
        fixture.componentRef.setInput('defaultMaxValue', DEFAULT_MAX_VALUE);
        fixture.detectChanges();

        expect(component['resolvedMaxValue']()).toBeLessThan(DEFAULT_MAX_VALUE);
    });

    it('can render grid lines and use a default max for flat zero data', () => {
        fixture.componentRef.setInput('points', [
            { label: 'Mon', value: 0 },
            { label: 'Tue', value: 0 },
        ]);
        fixture.componentRef.setInput('showGrid', true);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('defaultMaxValue', DEFAULT_MAX_VALUE);
        fixture.detectChanges();

        expect(host().querySelectorAll('.fd-ui-line-chart__grid-line')).toHaveLength(GRID_LINE_COUNT + GRID_POINT_COUNT);
        expect(host().querySelectorAll('.fd-ui-line-chart__grid-line[x1][y1="6"][y2="58"]')).toHaveLength(GRID_POINT_COUNT);
        expect(host().querySelector('.fd-ui-line-chart__grid-line[x1="0"][x2="0"]')).not.toBeNull();
        expect(host().querySelector('.fd-ui-line-chart__grid-line[x1="100"][x2="100"]')).not.toBeNull();
        expect(host().querySelector('.fd-ui-line-chart__y-axis')?.textContent).toContain('100');
        expect(component['pointViews']().every(point => point.y === CHART_BOTTOM_Y)).toBe(true);
    });

    it('adds visual range around flat non-zero data', () => {
        fixture.componentRef.setInput('points', [
            { label: 'Mon', value: FLAT_VALUE },
            { label: 'Tue', value: FLAT_VALUE },
        ]);
        fixture.detectChanges();

        const yValues = component['pointViews']().map(point => point.y);

        expect(yValues).toHaveLength(GRID_POINT_COUNT);
        expect(yValues.every(y => y > CHART_TOP_Y && y < CHART_BOTTOM_Y)).toBe(true);
    });

    it('shows empty state without numeric values', () => {
        fixture.componentRef.setInput('points', [{ label: 'Mon', value: null }]);
        fixture.detectChanges();

        expect(component['pointViews']()).toHaveLength(0);
        expect(getText('.fd-ui-line-chart__empty')).toBe('No data');
    });

    it.each([
        { value: 0, minValue: null, maxValue: null, defaultMaxValue: null, top: '1', bottom: '0' },
        { value: 10, minValue: 10, maxValue: 10, defaultMaxValue: 0, top: '11', bottom: '10' },
    ])(
        'keeps constant $value data visible when the upper bounds cannot define a range',
        ({ value, minValue, maxValue, defaultMaxValue, top, bottom }) => {
            fixture.componentRef.setInput('points', [{ label: 'Today', value }]);
            fixture.componentRef.setInput('showGrid', true);
            fixture.componentRef.setInput('showAxisLabels', true);
            fixture.componentRef.setInput('minValue', minValue);
            fixture.componentRef.setInput('maxValue', maxValue);
            fixture.componentRef.setInput('defaultMaxValue', defaultMaxValue);
            fixture.detectChanges();

            const yLabels = [...host().querySelectorAll('.fd-ui-line-chart__y-axis-label')];
            expect(yLabels.at(0)?.textContent).toBe(top);
            expect(yLabels.at(-1)?.textContent).toBe(bottom);
            expect(host().querySelector('.fd-ui-line-chart__grid-line[x1="50"][x2="50"]')).not.toBeNull();
            expect(host().querySelector('.fd-ui-line-chart__point')?.getAttribute('title')).toBe(`Today: ${value}`);
        },
    );

    it('keeps the point centered even when there is no usable x-axis label', () => {
        fixture.componentRef.setInput('title', 'Trend');
        fixture.componentRef.setInput('emptyLabel', 'Unknown day');
        fixture.componentRef.setInput('points', [{ label: '   ', value: 8 }]);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('showGrid', true);
        fixture.detectChanges();

        const point = host().querySelector<HTMLElement>('.fd-ui-line-chart__point');
        expect(point?.style.left).toBe('50%');
        expect(point?.getAttribute('title')).toBe('Unknown day: 8');
        expect(host().querySelector('.fd-ui-line-chart__x-axis span')).toBeNull();
        expect(host().querySelector('.fd-ui-line-chart__grid-line[x1="50"][x2="50"]')).not.toBeNull();
        expect(host().querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Trend: Unknown day 8');
    });

    it('reserves a grid position for a missing array slot without drawing a point or label there', () => {
        const points: FdUiLineChartPoint[] = [{ label: ' Mon ', value: 2 }];
        points[TREND_POINT_COUNT - 1] = { label: 'Fri', value: 4 };
        fixture.componentRef.setInput('points', points);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('showGrid', true);
        fixture.detectChanges();

        expect([...host().querySelectorAll('.fd-ui-line-chart__x-axis span')].map(label => label.textContent.trim())).toEqual([
            'Mon',
            'Fri',
        ]);
        expect(host().querySelector('.fd-ui-line-chart__grid-line[x1="50"][x2="50"]')).not.toBeNull();
        expect(host().querySelectorAll('.fd-ui-line-chart__point')).toHaveLength(GRID_POINT_COUNT);
    });

    it('keeps endpoint labels and shared grid ticks when proportional dates crowd either edge', () => {
        fixture.componentRef.setInput('points', [
            { label: 'First day', value: 2, xPosition: 0 },
            { label: 'Second day', value: 3, xPosition: 0.03 },
            { label: 'Midpoint', value: 4, xPosition: 0.5 },
            { label: 'Previous day', value: 5, xPosition: 0.97 },
            { label: 'Last day', value: 6, xPosition: 1 },
        ]);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('showGrid', true);
        fixture.detectChanges();

        expect([...host().querySelectorAll('.fd-ui-line-chart__x-axis span')].map(label => label.textContent.trim())).toEqual([
            'First day',
            'Midpoint',
            'Last day',
        ]);
        const verticalGrid = [...host().querySelectorAll('.fd-ui-line-chart__grid-line')]
            .filter(line => line.getAttribute('x1') === line.getAttribute('x2'))
            .map(line => line.getAttribute('x1'));
        expect(verticalGrid).toEqual(['0', '50', '100']);
        expect(host().querySelectorAll('.fd-ui-line-chart__point')).toHaveLength(GRID_LINE_COUNT);
    });

    it('keeps a terminal gap out of the trend and preserves the accessible data when markers are hidden', () => {
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('connectNulls', false);
        fixture.componentRef.setInput('showArea', true);
        fixture.componentRef.setInput('series', [
            { label: 'Missing series', points: [] },
            {
                label: 'Recorded series',
                points: [
                    { label: 'Mon', value: 7 },
                    { label: ' ', value: NaN },
                    { label: 'Wed', value: null },
                ],
            },
        ]);
        fixture.detectChanges();

        const graph = host().querySelector('[role="img"]');
        expect([...host().querySelectorAll('.fd-ui-line-chart__x-axis span')].map(label => label.textContent.trim())).toEqual([
            'Mon',
            'Wed',
        ]);
        expect(host().querySelector('.fd-ui-line-chart__legend')).toBeNull();
        expect(host().querySelectorAll('.fd-ui-line-chart__line')).toHaveLength(1);
        expect(host().querySelector('.fd-ui-line-chart__line')?.getAttribute('d')).toMatch(/^M [\d.]+ [\d.]+$/u);
        expect(host().querySelector('.fd-ui-line-chart__point')?.getAttribute('title')).toBe('Recorded series, Mon: 7');
        expect(graph?.getAttribute('aria-label')).toBe('Recorded series Mon 7');

        fixture.componentRef.setInput('showPoints', false);
        fixture.detectChanges();
        expect(host().querySelector('.fd-ui-line-chart__point')).toBeNull();
        expect(host().querySelectorAll('.fd-ui-line-chart__area')).toHaveLength(1);
        expect(graph?.getAttribute('aria-label')).toBe('Recorded series Mon 7');
    });

    it('uses the empty-state text when a named chart has only invalid data', () => {
        fixture.componentRef.setInput('title', 'Weight trend');
        fixture.componentRef.setInput('emptyLabel', 'No measurements yet');
        fixture.componentRef.setInput('points', [{ label: 'Mon', value: Infinity }]);
        fixture.componentRef.setInput('showGrid', true);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.detectChanges();

        expect(host().querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Weight trend: No measurements yet');
        expect(getText('.fd-ui-line-chart__empty')).toBe('No measurements yet');
        expect(host().querySelector('.fd-ui-line-chart__plot')).toBeNull();
    });

    it('pads flat readings toward a high target and distinguishes the directional cue from a reference line', () => {
        fixture.componentRef.setInput('points', [{ label: 'Mon', value: 8 }]);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.componentRef.setInput('referenceLines', [
            { value: 20, label: ' Next target ' },
            { value: 8, label: '  ', lineStyle: 'solid' },
            { value: Infinity, label: 'Invalid target' },
            { value: 40, label: 'Suppressed target', outOfRangeBehavior: 'hide' },
        ]);
        fixture.detectChanges();

        const yLabels = [...host().querySelectorAll('.fd-ui-line-chart__y-axis-label')];
        expect(yLabels.at(0)?.textContent).toBe('9');
        expect(yLabels.at(-1)?.textContent).toBe('8');
        expect(host().querySelectorAll('.fd-ui-line-chart__reference-label')).toHaveLength(1);
        expect(getText('.fd-ui-line-chart__reference-label--top')).toBe('↑ Next target');
        expect(host().querySelectorAll('.fd-ui-line-chart__reference-line')).toHaveLength(1);
        expect(host().querySelector('.fd-ui-line-chart__reference-line--dashed')).toBeNull();
    });

    it('pads below a flat reading and keeps coordinates finite when the visible range collapses at an explicit minimum', () => {
        const value = 8;
        fixture.componentRef.setInput('points', [{ label: 'Mon', value }]);
        fixture.componentRef.setInput('referenceLines', [{ value: 4, label: 'Lower target' }]);
        fixture.componentRef.setInput('showAxisLabels', true);
        fixture.detectChanges();

        const point = host().querySelector<HTMLElement>('.fd-ui-line-chart__point');
        expect(point?.style.top).toBe('9.375%');
        expect(getText('.fd-ui-line-chart__y-axis-label:last-child')).toBe('7');
        expect(getText('.fd-ui-line-chart__reference-label--bottom')).toBe('↓ Lower target');

        fixture.componentRef.setInput('minValue', value);
        fixture.detectChanges();
        expect(getText('.fd-ui-line-chart__y-axis-label:last-child')).toBe('8');
        expect(point?.style.top).toBe('90.625%');
        expect(host().querySelector('.fd-ui-line-chart__line')?.getAttribute('d')).toBe('M 50 58');
        expect(getText('.fd-ui-line-chart__reference-label--bottom')).toBe('↓ Lower target');
    });

    it.each([Number.MIN_VALUE, Number.MIN_VALUE * (GRID_LINE_COUNT - 1)])(
        'keeps SVG coordinates and tick labels finite at the smallest positive scales (%s)',
        value => {
            fixture.componentRef.setInput('points', [
                { label: 'Start', value: 0 },
                { label: 'End', value },
            ]);
            fixture.componentRef.setInput('showAxisLabels', true);
            fixture.componentRef.setInput('axisValueFormatter', String);
            fixture.detectChanges();

            expect(host().querySelectorAll('.fd-ui-line-chart__point')).toHaveLength(GRID_POINT_COUNT);
            expect(host().querySelector('.fd-ui-line-chart__line')?.getAttribute('d')).toMatch(/^M [\d.]+ [\d.]+ C [\d., ]+$/u);
            const ticks = [...host().querySelectorAll('.fd-ui-line-chart__y-axis-label')];
            expect(ticks).toHaveLength(GRID_LINE_COUNT);
            expect(ticks.every(tick => Number.isFinite(Number(tick.textContent)))).toBe(true);
        },
    );
});

function getHostText(host: HTMLElement, selector: string): string {
    const element = host.querySelector(selector);
    if (element === null) {
        throw new Error(`Expected ${selector} to exist`);
    }

    return element.textContent.trim();
}

function mockXAxisLabelGeometry(): () => void {
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement): DOMRect {
        if (this.classList.contains('fd-ui-line-chart__x-axis')) {
            return new DOMRect(0, X_AXIS_RECT_TOP, X_AXIS_RECT_WIDTH, SHORT_X_LABEL_RECT_HEIGHT);
        }
        const parent = this.parentElement;
        if (this.tagName === 'SPAN' && parent?.classList.contains('fd-ui-line-chart__x-axis') === true) {
            const index = Array.from(parent.children).indexOf(this);
            const height =
                this.textContent.trim().length > CALENDAR_DATE_LABEL_LENGTH ? LONG_X_LABEL_RECT_HEIGHT : SHORT_X_LABEL_RECT_HEIGHT;
            return new DOMRect(index * X_LABEL_RECT_GAP, X_AXIS_RECT_TOP, X_LABEL_RECT_WIDTH, height);
        }
        return new DOMRect();
    });
    return () => {
        spy.mockRestore();
    };
}
