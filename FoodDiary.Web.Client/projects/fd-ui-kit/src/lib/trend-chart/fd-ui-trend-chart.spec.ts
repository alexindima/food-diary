import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
        expect(Number.parseFloat(find('.fd-ui-bar-chart__reference-line').style.top)).toBeCloseTo(TOP);
    });

    it('uses the highest daily reference on a common scale, stepping or leaving gaps by category', () => {
        const highest = 3000;
        fixture.componentRef.setInput('referenceValue', TARGET);
        fixture.componentRef.setInput('referenceValues', [highest, ENERGY, null]);
        fixture.detectChanges();
        expect(host().querySelector('.fd-ui-bar-chart__reference-line')).toBeNull();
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

describe('Trend series and keyboard navigation', () => {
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
    it('shares a scale with the comparison and shows isolated comparison dots', async () => {
        const fixture = await createChartAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('comparisonValues', [null, SCALE, 0]);
        fixture.detectChanges();
        expect(host.querySelectorAll('.trend__point--comparison')).toHaveLength(2);
        expect(host.querySelector('.trend__overlay--comparison path')?.getAttribute('d')).toContain('C');
        expect(host.querySelector('.trend__axis')?.textContent).toContain(String(SCALE));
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
