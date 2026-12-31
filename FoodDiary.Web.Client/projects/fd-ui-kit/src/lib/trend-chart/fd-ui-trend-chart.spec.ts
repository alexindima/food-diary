import { ViewEncapsulation } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FdUiBarChartCategory } from '../bar-chart/fd-ui-bar-chart.types';
import { FdUiTrendChartComponent } from './fd-ui-trend-chart';

const ENERGY = 1500;
const SCALE = 2400;
const TOP = 5.9167;
const SEGMENTS = 3;
const TARGET = 2258;
const HALF = 0.5;
const DATA: readonly FdUiBarChartCategory[] = [
    {
        label: 'Mon\n13',
        values: [
            { label: 'A', value: ENERGY },
            { label: 'B', value: ENERGY * HALF },
        ],
    },
    { label: 'Tue\n14', values: [], ariaLabel: 'Tuesday 14, not logged' },
    { label: 'Wed\n15', values: [{ label: 'A', value: 0 }], highlighted: true },
];

async function createChartAsync(): Promise<ComponentFixture<FdUiTrendChartComponent>> {
    await TestBed.configureTestingModule({ imports: [FdUiTrendChartComponent] }).compileComponents();
    const fixture = TestBed.createComponent(FdUiTrendChartComponent);
    fixture.componentRef.setInput('title', 'Totals');
    fixture.componentRef.setInput('axisUnit', 'kcal');
    fixture.componentRef.setInput('categories', DATA);
    fixture.detectChanges();
    return fixture;
}

function requiredElement(root: HTMLElement, selector: string): HTMLElement {
    const element = root.querySelector(selector);
    if (!(element instanceof HTMLElement)) {
        throw new Error(`Missing ${selector}`);
    }
    return element;
}

describe('FdUiTrendChartComponent', () => {
    let fixture: ComponentFixture<FdUiTrendChartComponent>;
    const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const find = (selector: string): HTMLElement => requiredElement(host(), selector);

    beforeEach(async () => {
        fixture = await createChartAsync();
    });

    it('scales the stack and reference against the same rounded ticks and formats totals', () => {
        fixture.componentRef.setInput('referenceValue', TARGET);
        fixture.componentRef.setInput('axisValueFormatter', (n: number) => n.toFixed(1));
        fixture.detectChanges();
        expect(find('.fd-ui-bar-chart__axis-label').textContent.trim()).toBe(SCALE.toFixed(1));
        expect(find('.fd-ui-bar-chart__axis-unit').textContent.trim()).toBe('kcal');
        expect(find('.trend__value').textContent.trim()).toBe('2250.0');
        expect(find('.trend__column').style.getPropertyValue('--level')).toBe('93.75%');
        expect(host().querySelectorAll('.trend__bar > span')).toHaveLength(SEGMENTS);
        expect(find('.trend__bar > span').style.height).toMatch(/^66\.66/);
        const referenceTop = find('.fd-ui-bar-chart__reference-line').style.top;
        expect(Number.parseFloat(referenceTop)).toBeCloseTo(TOP);
        expect(find('.trend__reference-label').style.top).toBe(referenceTop);
    });

    it('uses the highest daily reference on a common scale, stepping or leaving gaps by category', () => {
        const highest = 3000;
        fixture.componentRef.setInput('referenceValue', TARGET);
        fixture.componentRef.setInput('referenceValues', [highest, ENERGY, null]);
        fixture.detectChanges();
        expect(host().querySelector('.fd-ui-bar-chart__reference-line')).toBeNull();
        expect(find('.trend__reference-label').hidden).toBe(true);
        expect(find('.fd-ui-bar-chart__axis-label').textContent.trim()).toBe(String(highest));
        expect(host().querySelector('.trend__targets path')?.getAttribute('d')).toMatch(/^M0,0H[\d.]+V50H[\d.]+$/);
        fixture.componentRef.setInput('referenceValues', [highest, 0, ENERGY]);
        fixture.detectChanges();
        expect(host().querySelector('.trend__targets path')?.getAttribute('d')).toMatch(/^M0,0H[\d.]+M[\d.]+,50H100$/);
    });

    it('retains a selectable missing date between a logged day and a real zero', () => {
        const select = vi.fn();
        fixture.componentInstance.categorySelected.subscribe(select);
        const gap = find('.trend__column--missing');
        expect(gap).toBeInstanceOf(HTMLButtonElement);
        expect(gap.getAttribute('aria-label')).toBe('Tuesday 14, not logged');
        expect(find('.trend__column--missing .trend__value').textContent).toBe('—');
        expect(find('[aria-pressed="true"] .trend__value').textContent).toBe('0');
        gap.click();
        expect(select).toHaveBeenCalledWith(1);
    });

    it('draws disjoint line and area runs and keeps a single date selectable across mode changes', () => {
        const first = find('button');
        const series = [0, 1, null, 2, 1, Number.NaN, 1];
        fixture.componentRef.setInput(
            'categories',
            series.map((value, index) => ({ label: String(index), values: [{ label: 'A', value }] })),
        );
        fixture.componentRef.setInput('mode', 'line');
        fixture.componentRef.setInput('axisUnit', 'g');
        fixture.detectChanges();
        expect(find('button')).toBe(first);
        expect(find('.fd-ui-bar-chart__axis-unit').textContent).toBe('g');
        expect(host().querySelectorAll('.trend__column--missing')).toHaveLength(2);
        expect(host().querySelectorAll('button')).toHaveLength(series.length);
        expect(host().querySelector('.trend__area')?.getAttribute('d')?.match(/Z/g)).toHaveLength(2);
        const line = host().querySelector('path[stroke]')?.getAttribute('d');
        expect(line?.match(/M/g)).toHaveLength(2);
        expect(line?.match(/C/g)).toHaveLength(2);
        expect(line).not.toContain('NaN');
    });

    it('keeps empty periods finite without a goal and scales up for a target above all values', () => {
        fixture.componentRef.setInput('categories', [{ label: 'Mon', values: [{ label: 'A', value: null }] }]);
        fixture.componentRef.setInput('mode', 'line');
        fixture.componentRef.setInput('referenceValue', 0);
        fixture.detectChanges();
        expect(host().querySelector('.trend__curve')).toBeNull();
        expect(host().querySelector('.trend__axis')).toBeNull();
        expect(host().querySelector('.fd-ui-bar-chart__reference-line')).toBeNull();
        expect(find('.trend__column').style.getPropertyValue('--level')).toBe('0%');
        fixture.componentRef.setInput('referenceValue', TARGET);
        fixture.detectChanges();
        expect(find('.fd-ui-bar-chart__axis-label').textContent.trim()).toBe(String(SCALE));
    });
});

describe('Explicit zero references', () => {
    it.each(['bars', 'line'])('steps down to zero and bridges only missing targets in %s', async mode => {
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        const highest = 3000;
        fixture.componentRef.setInput('mode', mode);
        fixture.componentRef.setInput('allowZeroReference', true);
        fixture.componentRef.setInput('connectReferenceGaps', true);
        fixture.componentRef.setInput('categories', [...DATA, ...DATA]);
        fixture.componentRef.setInput('referenceValues', [null, highest, 0, null, ENERGY, null]);
        fixture.detectChanges();
        expect(host.querySelector('.trend__targets path')?.getAttribute('d')).toMatch(/^M[\d.]+,0H[\d.]+V100H50V100H[\d.]+V50H[\d.]+$/);
    });

    it('keeps the baseline for a constant zero and no recorded data', async () => {
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('categories', [{ label: 'Today', values: [] }]);
        fixture.componentRef.setInput('allowZeroReference', true);
        fixture.componentRef.setInput('referenceValue', 0);
        fixture.detectChanges();
        expect(requiredElement(host, '.fd-ui-bar-chart__reference-line').style.top).toBe('100%');
        fixture.componentRef.setInput('referenceValues', [0]);
        fixture.detectChanges();
        expect(host.querySelector('.trend__targets path')?.getAttribute('d')).toBe('M0,100H100');
    });
});

describe('Trend series and keyboard navigation', () => {
    it.each(['bars', 'line'])('steps at the next known target across internal gaps in %s', async mode => {
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        const highest = 3000;
        fixture.componentRef.setInput('mode', mode);
        fixture.componentRef.setInput('connectReferenceGaps', true);
        fixture.componentRef.setInput('categories', [...DATA, ...DATA, ...DATA, ...DATA.slice(0, 1)]);
        const targets = Object.freeze([null, highest, 0, ENERGY, ENERGY, null, null, ENERGY, null, null]);
        fixture.componentRef.setInput('referenceValues', targets);
        fixture.detectChanges();
        expect(host.querySelectorAll('.trend__targets path[stroke]')).toHaveLength(1);
        expect(host.querySelector('.trend__targets path')?.getAttribute('d')).toBe('M10,0H20V0H30V50H40V50H50V50H60V50H70V50H80');
        expect(fixture.componentInstance.referenceValues()).toEqual(targets);
        fixture.componentRef.setInput('referenceValues', [0, null, 0]);
        fixture.detectChanges();
        expect(host.querySelector('.trend__targets')).toBeNull();
    });

    it('keeps per-series gaps without adding the individual lines together', async () => {
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('mode', 'line');
        fixture.componentRef.setInput('multipleLines', true);
        fixture.componentRef.setInput('dense', true);
        fixture.detectChanges();
        expect(host.querySelectorAll('.trend__overlay')).toHaveLength(2);
        expect(host.querySelectorAll('.trend__point')).toHaveLength(SEGMENTS);
        expect(host.querySelector('.trend__curve')).toBeNull();
        expect(host.querySelector('.trend__axis')?.textContent).toContain(String(ENERGY));
        expect(host.querySelector('.trend__point[data-shape="diamond"]')).toBeTruthy();
        expect(host.querySelector('.trend__column--missing .trend__point')).toBeNull();
    });
    it('keeps the reference step continuous through empty days with goals and offsets labels away from it', async () => {
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('referenceValues', [TARGET, TARGET, ENERGY]);
        fixture.detectChanges();
        expect(host.querySelector('.trend__targets path')?.getAttribute('d')?.match(/M/g)).toHaveLength(1);
        const column = requiredElement(host, '.trend__column');
        expect(Number.parseFloat(column.style.getPropertyValue('--label-level'))).toBeGreaterThan(
            Number.parseFloat(column.style.getPropertyValue('--level')),
        );
    });
    it('moves focus to missing dates and the ends without changing the selection', async () => {
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        const active = requiredElement(host, '[aria-pressed="true"]');
        active.focus();
        active.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
        expect(document.activeElement).toBe(requiredElement(host, '.trend__column--missing'));
        active.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
        expect(document.activeElement).toBe(requiredElement(host, '.trend__column'));
        expect(active.getAttribute('aria-pressed')).toBe('true');
    });
});

describe('Trend comparison', () => {
    it('keeps dates and missing day markers visible when totals are shown separately', async () => {
        const fixture = await createChartAsync();
        fixture.componentRef.setInput('showValues', false);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelectorAll('.trend__value:not([hidden])')).toHaveLength(1);
        expect(requiredElement(root, '.trend__column--missing .trend__value').textContent).toContain('—');
        expect(root.querySelectorAll('.trend__date')).toHaveLength(DATA.length);
    });

    it('shares the scale, draws only bars in bars mode and restores missing days in line mode', async () => {
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        const bars = '.trend__comparison-bar:not([hidden])';
        const highest = 3000;
        fixture.componentRef.setInput('comparisonValues', [null, highest, 0]);
        fixture.detectChanges();
        expect(host.querySelectorAll(bars)).toHaveLength(2);
        expect(requiredElement(host, bars).style.height).toBe('100%');
        expect(requiredElement(host, '.trend__column:last-child .trend__comparison-bar').style.height).toBe('0%');
        expect(host.querySelector('.trend__overlay--comparison, .trend__point--comparison')).toBeNull();
        expect(host.querySelector('.trend__axis')?.textContent).toContain(String(highest));
        expect(host.querySelector('.trend__column:nth-child(2) .trend__value')?.textContent).toBe(String(highest));
        expect(host.querySelector('.trend__column:nth-child(2)')?.getAttribute('aria-label')).toBe('Tuesday 14, not logged');
        fixture.componentRef.setInput('mode', 'line');
        fixture.detectChanges();
        expect(host.querySelector(bars)).toBeNull();
        expect(host.querySelectorAll('.trend__point--comparison')).toHaveLength(2);
        expect(host.querySelector('.trend__overlay--comparison path')?.getAttribute('d')).toContain('C');
        expect(host.querySelector('.trend__axis')?.textContent).toContain(String(highest));
        expect(host.querySelector('.trend__column:nth-child(2) .trend__value')?.textContent).toBe('—');
    });

    it('keeps current totals separate from previous bars and clears the comparison when disabled', async () => {
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('comparisonValues', [SCALE, null, ENERGY]);
        fixture.detectChanges();
        expect(host.querySelector('.trend__value')?.textContent).toBe('2250');
        expect(host.querySelector('.trend__column:last-child .trend__value')?.textContent).toBe('0');
        expect(host.querySelector('.trend__column--missing .trend__value')?.textContent).toBe('—');
        fixture.componentRef.setInput('comparisonValues', null);
        fixture.detectChanges();
        expect(host.querySelector('.trend--compare-bars, .trend__comparison-bar:not([hidden])')).toBeNull();
    });
});

it('moves labels clear of the target on short plots and keeps the last position during zero-height resizes', async () => {
    const callbacks = new Map<Element, () => void>();
    class PlotObserver {
        public readonly disconnect = vi.fn();
        public constructor(private readonly update: () => void) {}
        public observe(element: Element): void {
            callbacks.set(element, this.update);
        }
    }
    vi.stubGlobal('ResizeObserver', PlotObserver);
    try {
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        const value = 1640;
        const target = 2000;
        fixture.componentRef.setInput('categories', [{ label: 'Mon', values: [{ label: 'Meal', value }] }]);
        fixture.componentRef.setInput('referenceValue', target);
        fixture.detectChanges();
        const column = requiredElement(host, '.trend__column');
        const plot = requiredElement(host, '.trend__plot');
        const label = requiredElement(host, '.trend__value');
        const notify = callbacks.get(plot);
        assert.isDefined(notify);
        const plotBounds = vi.spyOn(plot, 'getBoundingClientRect');
        const labelBounds = vi.spyOn(label, 'getBoundingClientRect');
        const lineHeight = 16;
        const compactHeight = 104;
        const tallHeight = 240;
        const gap = (plotHeight: number, labelHeight = lineHeight): number => {
            plotBounds.mockReturnValue(new DOMRect(0, 0, 0, plotHeight));
            labelBounds.mockReturnValue(new DOMRect(0, 0, 0, labelHeight));
            notify();
            fixture.detectChanges();
            return (
                Number.parseFloat(column.style.getPropertyValue('--label-level')) -
                Number.parseFloat(column.style.getPropertyValue('--level'))
            );
        };
        const compactGap = gap(compactHeight);
        expect(compactGap).toBeGreaterThan(0);
        expect(gap(compactHeight, 0)).toBe(compactGap);
        expect(gap(tallHeight)).toBe(0);
        expect(gap(0)).toBe(0);
        expect(gap(compactHeight)).toBe(compactGap);
    } finally {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    }
});

describe('Trend data gaps and responsive labels', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('leaves dates before the first known reference empty and does not intercept tab', async () => {
        vi.stubGlobal('ResizeObserver', undefined);
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('dense', true);
        fixture.componentRef.setInput('connectReferenceGaps', true);
        fixture.componentRef.setInput('referenceValues', [null, null, TARGET]);
        fixture.detectChanges();
        const path = host.querySelector('.trend__targets path')?.getAttribute('d');
        expect(path).toMatch(/^M66[.]/u);
        const column = requiredElement(host, '.trend__column');
        const tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
        column.dispatchEvent(tab);
        expect(tab.defaultPrevented).toBe(false);
    });

    it('announces missing values in each series and cycles shapes after the third series', async () => {
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        const values = ['A', 'B', 'C', 'D'].map((label, index) => ({ label, value: index + 1 }));
        fixture.componentRef.setInput('categories', [
            { label: 'Today', values },
            { label: 'Later', values: [{ label: 'A', value: null }] },
        ]);
        fixture.componentRef.setInput('mode', 'line');
        fixture.componentRef.setInput('multipleLines', true);
        fixture.detectChanges();
        expect(Array.from(host.querySelectorAll('.trend__point'), point => point.getAttribute('data-shape'))).toEqual([
            'circle',
            'diamond',
            'square',
            'circle',
        ]);
        expect(requiredElement(host, '.trend__column--missing').getAttribute('aria-label')).toBe('Later, A —');
    });

    it('hides overlapping date labels on resize and restores them when space becomes available', async () => {
        const callbacks = new Map<Element, () => void>();
        const disconnect = vi.fn();
        class LabelObserver {
            public readonly disconnect = disconnect;
            public constructor(private readonly update: () => void) {}
            public observe(element: Element): void {
                callbacks.set(element, this.update);
            }
        }
        vi.stubGlobal('ResizeObserver', LabelObserver);
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('dense', true);
        fixture.detectChanges();
        const width = 30;
        const labels = Array.from(host.querySelectorAll<HTMLElement>('.trend__date'));
        const first = requiredElement(host, '.trend__date');
        const notify = callbacks.get(first);
        let gap = width / 2;
        labels.forEach((label, index) => {
            vi.spyOn(label, 'getBoundingClientRect').mockImplementation(() => new DOMRect(index * gap, 0, width, 1));
        });
        notify?.();
        fixture.detectChanges();
        expect(labels[1]?.style.visibility).toBe('hidden');
        notify?.();
        fixture.detectChanges();
        expect(labels[1]?.style.visibility).toBe('hidden');
        gap = width * 2;
        notify?.();
        fixture.detectChanges();
        expect(labels.every(label => label.style.visibility === '')).toBe(true);
        fixture.destroy();
        expect(disconnect).toHaveBeenCalled();
    });
});

it('navigates inside the shadow root and emits the selected category from its button', async () => {
    await TestBed.configureTestingModule({ imports: [FdUiTrendChartComponent] })
        .overrideComponent(FdUiTrendChartComponent, { set: { encapsulation: ViewEncapsulation.ShadowDom } })
        .compileComponents();
    const fixture = TestBed.createComponent(FdUiTrendChartComponent);
    fixture.componentRef.setInput('title', 'Daily targets');
    fixture.componentRef.setInput('categories', DATA);
    const selected = vi.fn();
    fixture.componentInstance.categorySelected.subscribe(selected);
    fixture.detectChanges();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot;
    const first = root?.querySelector<HTMLButtonElement>('.trend__column');
    const last = root?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    expect(first).toBeInstanceOf(HTMLButtonElement);
    last?.focus();
    last?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
    expect(root?.activeElement).toBe(first);
    expect(selected).not.toHaveBeenCalled();
    first?.click();
    expect(selected).toHaveBeenCalledExactlyOnceWith(0);
});
