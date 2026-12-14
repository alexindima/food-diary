import { registerLocaleData } from '@angular/common';
import ru from '@angular/common/locales/ru';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { assert, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { WeightTrendCardComponent, type WeightTrendPoint } from './weight-trend-card';

registerLocaleData(ru);
const CURRENT_WEIGHT = 80;
const LOCALIZED_CURRENT = 80.5;
const IMPERIAL_CURRENT = 176.4;
const WEIGHT_CHANGE = -1.24;
const EXPECTED_FORMATTED_CHANGE = '-1.2';
const INTERMEDIATE_WEIGHT_OFFSET = 0.5;
const MINIMUM_CHART_POINTS = 3;
const EXPECTED_DAY_FRACTION = 0.25;
const MINIMUM_CHART_BOUND_OFFSET = 1;
const MAXIMUM_CHART_BOUND_OFFSET = 2;
const TARGET_WEIGHT = 72;
const FIRST_MEASUREMENT: WeightTrendPoint = { date: '2026-05-01', value: CURRENT_WEIGHT };

@Component({ template: 'Measurements history', changeDetection: ChangeDetectionStrategy.OnPush })
class MeasurementHistoryStubComponent {}

describe('WeightTrendCardComponent calendar encoding', () => {
    it.each(['2026-11-07', '2026-11-07T00:00:00', '2026-11-07T00:00:00.000Z'])(
        'preserves the calendar day in the API encoding %s',
        async currentDate => {
            const { fixture } = await setupComponentAsync();
            fixture.componentRef.setInput('currentDate', currentDate);
            fixture.detectChanges();

            expect(
                (fixture.nativeElement as HTMLElement).querySelector('time')?.textContent,
                'Calendar date must remain November 7',
            ).toContain('Nov 7, 2026');
        },
    );

    it('preserves calendar dates without a timezone in chart labels', async () => {
        const { component, fixture } = await setupComponentAsync({
            points: [
                { date: '2026-11-05T00:00:00', value: CURRENT_WEIGHT },
                { date: '2026-11-06T00:00:00', value: CURRENT_WEIGHT },
                { date: '2026-11-07T00:00:00', value: CURRENT_WEIGHT },
            ],
        });
        fixture.detectChanges();

        expect(component['measurementPoints']().map(point => point.label)).toEqual(['November 5', 'November 6', 'November 7']);
    });

    it('presents dated and calendar-only measurements in order in the accessible chart', async () => {
        const { fixture } = await setupComponentAsync({
            points: [
                { date: new Date('2026-11-07T00:00:00Z'), value: CURRENT_WEIGHT },
                { date: '2026-11-05', value: CURRENT_WEIGHT },
                { date: new Date('2026-11-06T00:00:00Z'), value: CURRENT_WEIGHT },
            ],
        });
        fixture.detectChanges();

        const chart = (fixture.nativeElement as HTMLElement).querySelector('fd-ui-line-chart [role="img"]');
        expect(chart?.getAttribute('aria-label')).toContain(
            ['November 5', 'November 6', 'November 7'].map(day => `${day} ${CURRENT_WEIGHT} GENERAL.UNITS.KG`).join(', '),
        );
    });
});

describe('WeightTrendCardComponent chart coordinates', () => {
    it('orders adjacent calendar days before plotting points that use different timestamp offsets', async () => {
        const { fixture } = await setupComponentAsync({
            points: [
                { date: '2026-11-09', value: CURRENT_WEIGHT },
                { date: '2026-11-06T00:00:00+14:00', value: CURRENT_WEIGHT + INTERMEDIATE_WEIGHT_OFFSET },
                { date: '2026-11-05T00:00:00-11:00', value: CURRENT_WEIGHT + 1 },
            ],
        });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const chartLabel = host.querySelector('fd-ui-line-chart [role="img"]')?.getAttribute('aria-label');
        expect(chartLabel).toContain(
            [
                `November 5 ${CURRENT_WEIGHT + 1} GENERAL.UNITS.KG`,
                `November 6 ${CURRENT_WEIGHT + INTERMEDIATE_WEIGHT_OFFSET} GENERAL.UNITS.KG`,
                `November 9 ${CURRENT_WEIGHT} GENERAL.UNITS.KG`,
            ].join(', '),
        );
        const markers = Array.from(host.querySelectorAll<HTMLElement>('.fd-ui-line-chart__point'));
        expect(markers).toHaveLength(MINIMUM_CHART_POINTS);
        const [first, intermediate, last] = markers.map(marker => Number.parseFloat(marker.style.left));
        assert.isDefined(intermediate);
        assert.isDefined(first);
        assert.isDefined(last);
        expect((intermediate - first) / (last - first)).toBeCloseTo(EXPECTED_DAY_FRACTION);
    });

    it('keeps valid measurements visible when a saved chart point has no valid calendar date', async () => {
        const { fixture } = await setupComponentAsync({
            points: [
                FIRST_MEASUREMENT,
                { date: new Date(Number.NaN), value: CURRENT_WEIGHT },
                { date: '2026-02-29', value: CURRENT_WEIGHT },
                { date: '2026-05-02', value: CURRENT_WEIGHT },
                { date: '2026-05-03', value: CURRENT_WEIGHT },
            ],
        });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('.fd-ui-line-chart__point')).toHaveLength(MINIMUM_CHART_POINTS);
        expect(host.querySelector('.weight-trend-card__value')?.textContent.trim()).toBe(String(CURRENT_WEIGHT));
        expect(host.querySelector('fd-ui-line-chart [role="img"]')?.getAttribute('aria-label')).toContain('May 1');
    });
});

describe('WeightTrendCardComponent', () => {
    it('formats the change value', async () => {
        const { component, fixture } = await setupComponentAsync({ change: WEIGHT_CHANGE });

        fixture.detectChanges();

        expect(component['formattedChangeValue']()).toBe(EXPECTED_FORMATTED_CHANGE);
    });

    it('builds chart points from ordered weight points', async () => {
        const { component, fixture } = await setupComponentAsync({
            points: [
                { date: '2026-05-03', value: CURRENT_WEIGHT },
                { date: '2026-05-01', value: CURRENT_WEIGHT - 1 },
                { date: '2026-05-02', value: null },
            ],
        });

        fixture.detectChanges();

        expect(component['measurementPoints']()).toEqual([
            { label: 'May 1', value: CURRENT_WEIGHT - 1, xPosition: 0 },
            { label: 'May 3', value: CURRENT_WEIGHT, xPosition: 1 },
        ]);
        expect(component['measurementCount']()).toBe(2);
        expect(component['showChart']()).toBe(false);
    });

    it('shows the chart only after three measurements', async () => {
        const { component, fixture } = await setupComponentAsync({
            points: [
                { date: '2026-05-01', value: CURRENT_WEIGHT + 1 },
                { date: '2026-05-02', value: CURRENT_WEIGHT + INTERMEDIATE_WEIGHT_OFFSET },
                { date: '2026-05-03', value: CURRENT_WEIGHT },
            ],
        });

        fixture.detectChanges();

        expect(component['measurementCount']()).toBe(MINIMUM_CHART_POINTS);
        expect(component['showChart']()).toBe(true);
        expect(component['measurementPoints']()).toEqual([
            { label: 'May 1', value: CURRENT_WEIGHT + 1, xPosition: 0 },
            { label: 'May 2', value: CURRENT_WEIGHT + INTERMEDIATE_WEIGHT_OFFSET, xPosition: INTERMEDIATE_WEIGHT_OFFSET },
            { label: 'May 3', value: CURRENT_WEIGHT, xPosition: 1 },
        ]);
        expect(component['chartBounds']()).toEqual({
            minimum: CURRENT_WEIGHT - MINIMUM_CHART_BOUND_OFFSET,
            maximum: CURRENT_WEIGHT + MAXIMUM_CHART_BOUND_OFFSET,
        });
    });

    it('uses the configured empty-state translation key', async () => {
        const { fixture } = await setupComponentAsync({ currentWeight: null });
        fixture.componentRef.setInput('emptyStateKey', 'WAIST_CARD.NO_DATA');

        fixture.detectChanges();

        expect((fixture.nativeElement as HTMLElement).textContent).toContain('WAIST_CARD.NO_DATA');
        expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('WEIGHT_TREND_CARD.NO_DATA');
    });

    it('labels an optional target on the compact chart', async () => {
        const { component, fixture } = await setupComponentAsync({
            targetValue: TARGET_WEIGHT,
            points: [
                { date: '2026-05-01', value: CURRENT_WEIGHT + 1 },
                { date: '2026-05-02', value: CURRENT_WEIGHT + INTERMEDIATE_WEIGHT_OFFSET },
                { date: '2026-05-03', value: CURRENT_WEIGHT },
            ],
        });

        fixture.detectChanges();

        expect(component['referenceLines']()).toEqual([
            expect.objectContaining({ value: TARGET_WEIGHT, color: 'var(--fd-color-blue-500)' }),
        ]);
        expect((fixture.nativeElement as HTMLElement).querySelector('.fd-ui-line-chart__reference-line')).not.toBeNull();
        expect((fixture.nativeElement as HTMLElement).querySelector('.weight-trend-card__goal')).not.toBeNull();
    });
});

describe('Weight and waist rendered regression states', () => {
    for (const kind of ['weight', 'length'] as const) {
        it.each([
            { count: 0, expected: 'WEIGHT_TREND_CARD.NO_DATA' },
            { count: 1, expected: 'WEIGHT_TREND_CARD.FIRST_MEASUREMENT' },
            { count: 2, expected: 'WEIGHT_TREND_CARD.TWO_MEASUREMENTS' },
        ])(`${kind}: renders useful text without a misleading graph for $count measurements`, async ({ count, expected }) => {
            const { fixture } = await setupComponentAsync({
                currentWeight: count === 0 ? null : CURRENT_WEIGHT,
                points: Array.from({ length: count }, (_, index) => ({ date: `2026-05-0${index + 1}`, value: CURRENT_WEIGHT })),
            });
            fixture.componentRef.setInput('measurementKind', kind);
            fixture.detectChanges();
            const host = fixture.nativeElement as HTMLElement;
            expect(host.querySelector('fd-ui-line-chart')).toBeNull();
            expect(host.textContent).toContain(expected);
            expect(host.textContent).not.toMatch(/NaN|Infinity/u);
        });

        registerTrendContinuityTests(kind);

        it(`${kind}: keeps the goal outside the plot and removes it when no target exists`, async () => {
            const { fixture } = await setupComponentAsync({
                targetValue: TARGET_WEIGHT,
                points: [
                    { date: '2026-05-01', value: CURRENT_WEIGHT + 1 },
                    { date: '2026-05-02', value: CURRENT_WEIGHT + INTERMEDIATE_WEIGHT_OFFSET },
                    { date: '2026-05-03', value: CURRENT_WEIGHT },
                ],
            });
            fixture.componentRef.setInput('measurementKind', kind);
            fixture.detectChanges();
            const host = fixture.nativeElement as HTMLElement;
            const plot = host.querySelector('.weight-trend-card__chart');
            expect(plot?.nextElementSibling?.classList.contains('weight-trend-card__goal')).toBe(true);
            expect(plot?.querySelector('.weight-trend-card__goal')).toBeNull();
            fixture.componentRef.setInput('targetValue', null);
            fixture.detectChanges();
            expect(host.querySelector<HTMLElement>('.weight-trend-card__goal')?.style.display).toBe('none');
            expect(host.querySelector('.fd-ui-line-chart__reference-line')).toBeNull();
        });

        it(`${kind}: changes numeric formatting from English to Russian without remounting`, async () => {
            const { fixture } = await setupComponentAsync({
                currentWeight: LOCALIZED_CURRENT,
                change: WEIGHT_CHANGE,
                points: [
                    { date: '2026-05-01', value: CURRENT_WEIGHT + 1 },
                    { date: '2026-05-02', value: LOCALIZED_CURRENT },
                ],
            });
            fixture.componentRef.setInput('measurementKind', kind);
            const translate = TestBed.inject(TranslateService);
            translate.use('en');
            fixture.detectChanges();
            const host = fixture.nativeElement as HTMLElement;
            expect(host.querySelector('.weight-trend-card__value')?.textContent.trim()).toBe('80.5');
            expect(host.querySelector('.weight-trend-card__delta')?.textContent).toContain('-1.2');
            translate.use('ru');
            fixture.detectChanges();
            expect(host.querySelector('.weight-trend-card__value')?.textContent.trim()).toBe('80,5');
            expect(host.querySelector('.weight-trend-card__delta')?.textContent).toContain('-1,2');
        });
    }

    it('updates values, units and reference lines together when switching measurement systems', async () => {
        const { component, fixture } = await setupComponentAsync({
            targetValue: CURRENT_WEIGHT,
            points: [{ date: '2026-05-01', value: CURRENT_WEIGHT }],
        });
        fixture.detectChanges();
        const measurements = TestBed.inject(MeasurementSystemService);
        measurements.setSystem('imperial');
        fixture.detectChanges();
        expect(component['displayCurrentValue']()).toBe(IMPERIAL_CURRENT);
        expect(requiredItem(component['referenceLines'](), 0).value).toBe(IMPERIAL_CURRENT);
        expect((fixture.nativeElement as HTMLElement).querySelector('.weight-trend-card__unit')?.textContent).toContain('GENERAL.UNITS.LB');
        measurements.setSystem('metric');
        fixture.detectChanges();
        expect(component['displayCurrentValue']()).toBe(CURRENT_WEIGHT);
        expect(requiredItem(component['referenceLines'](), 0).value).toBe(CURRENT_WEIGHT);
    });
});

describe('Weight and waist measurement actions', () => {
    it.each([
        { kind: 'weight', route: '/weight-history' },
        { kind: 'length', route: '/waist-history' },
    ] as const)('ignores a stale $kind add button during loading and opens history when ready', async ({ kind, route }) => {
        const { fixture } = await setupComponentAsync();
        await RouterTestingHarness.create();
        fixture.componentRef.setInput('measurementKind', kind);
        fixture.componentRef.setInput('actionRoute', route);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const add = host.querySelector<HTMLButtonElement>('.weight-trend-card__action button');
        const history = host.querySelector<HTMLAnchorElement>('.weight-trend-card__history-link');
        const router = TestBed.inject(Router);
        const navigate = vi.spyOn(router, 'navigateByUrl');

        fixture.componentRef.setInput('isLoading', true);
        expect(add?.disabled).toBe(false);
        add?.click();
        expect(navigate).not.toHaveBeenCalled();

        fixture.detectChanges();
        expect(add?.disabled).toBe(true);
        expect(history?.hidden).toBe(true);
        add?.click();
        expect(router.url).toBe('/');

        fixture.componentRef.setInput('isLoading', false);
        fixture.detectChanges();
        expect(add?.disabled).toBe(false);
        expect(history?.hidden).toBe(false);
        add?.click();
        await vi.waitFor(() => {
            expect(router.url).toBe(`${route}?addEntry=true`);
        });

        history?.click();
        await vi.waitFor(() => {
            expect(router.url).toBe(route);
        });
    });
});

describe('Weight and waist changes rounded to the displayed precision', () => {
    it('shows no metric change when a small weight increase only appears after conversion to pounds', async () => {
        const smallIncrease = 0.04;
        const { fixture } = await setupComponentAsync({
            currentWeight: CURRENT_WEIGHT + smallIncrease,
            change: smallIncrease,
            points: [FIRST_MEASUREMENT, { date: '2026-05-02', value: CURRENT_WEIGHT + smallIncrease }],
        });
        const measurements = TestBed.inject(MeasurementSystemService);
        measurements.setSystem('metric');
        fixture.detectChanges();
        const delta = (fixture.nativeElement as HTMLElement).querySelector('.weight-trend-card__delta');
        expect(delta?.textContent.trim()).toBe('WEIGHT_TREND_CARD.NO_CHANGE');

        try {
            measurements.setSystem('imperial');
            fixture.detectChanges();
            expect(delta?.textContent).toContain('+0.1');
            expect(delta?.textContent).toContain('GENERAL.UNITS.LB');
        } finally {
            measurements.setSystem('metric');
        }
    });

    it('shows no metric change when a small waist decrease rounds to zero', async () => {
        const smallDecrease = -0.04;
        const { fixture } = await setupComponentAsync({
            currentWeight: CURRENT_WEIGHT + smallDecrease,
            change: smallDecrease,
            points: [FIRST_MEASUREMENT, { date: '2026-05-02', value: CURRENT_WEIGHT + smallDecrease }],
        });
        fixture.componentRef.setInput('measurementKind', 'length');
        TestBed.inject(MeasurementSystemService).setSystem('metric');
        fixture.detectChanges();

        const delta = (fixture.nativeElement as HTMLElement).querySelector('.weight-trend-card__delta');
        expect(delta?.textContent.trim()).toBe('WEIGHT_TREND_CARD.NO_CHANGE');
    });
});

function registerTrendContinuityTests(kind: 'weight' | 'length'): void {
    it(`${kind}: displays the measurement calendar date consistently in both locales`, async () => {
        const { fixture } = await setupComponentAsync({ currentWeight: CURRENT_WEIGHT, points: [] });
        fixture.componentRef.setInput('measurementKind', kind);
        fixture.componentRef.setInput('currentDate', '2026-05-01T00:00:00.000Z');
        const translate = TestBed.inject(TranslateService);
        translate.use('en');
        fixture.detectChanges();
        const date = (fixture.nativeElement as HTMLElement).querySelector('time');
        expect(date?.textContent).toContain('May 1, 2026');
        translate.use('ru');
        fixture.detectChanges();
        expect(date?.textContent).toContain('1 мая 2026');
        expect(date?.getAttribute('datetime')).toBe('2026-05-01T00:00:00.000Z');
    });

    it(`${kind}: shows a horizontal chart for stable measurements`, async () => {
        const { fixture } = await setupComponentAsync({
            points: Array.from({ length: MINIMUM_CHART_POINTS }, (_, index) => ({ date: `2026-05-0${index + 1}`, value: CURRENT_WEIGHT })),
            change: 0,
        });
        fixture.componentRef.setInput('measurementKind', kind);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('fd-ui-line-chart'), 'Stable measurements must keep their chart').not.toBeNull();
        expect(host.textContent).toContain('WEIGHT_TREND_CARD.NO_CHANGE');
    });

    it(`${kind}: retains the latest value when the recent period has no measurements`, async () => {
        const { fixture } = await setupComponentAsync({ currentWeight: CURRENT_WEIGHT, points: [] });
        fixture.componentRef.setInput('measurementKind', kind);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.weight-trend-card__value')?.textContent.trim(), 'Existing history must retain its latest value').toBe(
            '80',
        );
        expect(host.textContent).toContain('WEIGHT_TREND_CARD.NO_RECENT_MEASUREMENTS');
        expect(host.textContent).not.toContain('WEIGHT_TREND_CARD.EMPTY_TITLE');
        expect(host.querySelector('.weight-trend-card__delta')).toBeNull();
    });
}

async function setupComponentAsync(
    overrides: Partial<{
        currentWeight: number | null;
        change: number | null;
        timeframeLabel: string;
        points: WeightTrendPoint[];
        isLoading: boolean;
        targetValue: number | null;
    }> = {},
): Promise<{
    component: WeightTrendCardComponent;
    fixture: ComponentFixture<WeightTrendCardComponent>;
}> {
    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [WeightTrendCardComponent],
            providers: [
                provideRouter([
                    { path: 'weight-history', component: MeasurementHistoryStubComponent },
                    { path: 'waist-history', component: MeasurementHistoryStubComponent },
                ]),
                provideTranslateTesting(),
            ],
        })
        .compileComponents();

    const fixture = TestBed.createComponent(WeightTrendCardComponent);
    fixture.componentRef.setInput('currentWeight', 'currentWeight' in overrides ? overrides.currentWeight : CURRENT_WEIGHT);
    fixture.componentRef.setInput('change', overrides.change ?? null);
    fixture.componentRef.setInput('timeframeLabel', overrides.timeframeLabel ?? '30 days');
    fixture.componentRef.setInput('points', overrides.points ?? []);
    fixture.componentRef.setInput('isLoading', overrides.isLoading ?? false);
    fixture.componentRef.setInput('targetValue', overrides.targetValue ?? null);

    return {
        component: fixture.componentInstance,
        fixture,
    };
}
