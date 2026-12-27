import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { DayNutritionSummaryData } from '../day-summary.types';
import { DaySummaryChartComponent } from './day-summary-chart';
import { measureDayChart } from './day-summary-chart.utils';

const PROTEIN = { id: 'protein', label: 'Protein', current: 20, target: 100, unit: 'g', colorStart: 'green', colorEnd: 'green' };
const DAY: DayNutritionSummaryData = {
    dailyGoal: 2000,
    dailyConsumed: 500,
    weeklyConsumed: 0,
    weeklyGoal: null,
    nutrientBars: [PROTEIN],
    meals: [],
    dayKey: 'today',
};
const VALUES = { calories: 500, protein: 20, fats: 0, carbs: 0, fiber: 0 };

function render(data: DayNutritionSummaryData = DAY): {
    fixture: ComponentFixture<DaySummaryChartComponent>;
    host: HTMLElement;
    find: (selector: string) => HTMLElement;
} {
    TestBed.configureTestingModule({
        imports: [DaySummaryChartComponent],
        providers: [provideTranslateTesting()],
    });
    const fixture = TestBed.createComponent(DaySummaryChartComponent);
    fixture.componentRef.setInput('data', data);
    fixture.componentRef.setInput('values', VALUES);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const find = (selector: string): HTMLElement => requiredItem(host.querySelectorAll<HTMLElement>(selector), 0);
    return { fixture, host, find };
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('Day summary chart', () => {
    it('keeps static readings and keyboard activation usable without ResizeObserver', () => {
        vi.stubGlobal('ResizeObserver', undefined);
        const { fixture, host, find } = render();
        const activated = vi.fn();
        fixture.componentInstance.selectMetric.subscribe(activated);
        const protein = find('.day-summary__nutrient--protein');
        const calories = find('.day-summary__calories');
        expect(protein.textContent).toContain('Protein');
        expect(host.querySelector('[role="button"]')).toBeNull();
        protein.click();
        protein.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        expect(activated).not.toHaveBeenCalled();

        fixture.componentRef.setInput('interactive', true);
        fixture.componentRef.setInput('selected', 'protein');
        fixture.detectChanges();
        expect(protein.getAttribute('aria-pressed')).toBe('true');
        expect(protein.hasAttribute('aria-haspopup')).toBe(false);
        expect(calories.tabIndex).toBe(0);
        protein.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        protein.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true }));
        const space = new KeyboardEvent('keydown', { key: ' ', cancelable: true });
        calories.dispatchEvent(space);
        expect(space.defaultPrevented).toBe(true);
        expect(activated.mock.calls).toEqual([['protein'], ['calories']]);
    });

    it('shows intake without fictional progress or overflow when goals are missing', () => {
        const { host, find } = render({ ...DAY, dailyGoal: 0, nutrientBars: [{ ...PROTEIN, target: 0 }] });
        expect(find('.day-summary__calorie-value').textContent.trim()).toBe('500');
        expect(find('.day-summary__calorie-ring').getAttribute('stroke-dashoffset')).toBe('100');
        expect(find('.day-summary__nutrient--protein').textContent).toContain('DASHBOARD.DAY_SUMMARY.NO_GOAL');
        expect(host.querySelector('.day-summary__nutrient-percent, .day-summary__overflow, .day-summary__caption')).toBeNull();
    });

    it('keeps goal amounts without repeating them as remaining before the first meal', () => {
        const { fixture, find, host } = render({ ...DAY, dailyConsumed: 0, nutrientBars: [{ ...PROTEIN, current: 0 }] });
        fixture.componentRef.setInput('values', { ...VALUES, protein: 0, calories: 0 });
        fixture.detectChanges();
        expect(find('.day-summary__calories').textContent).toContain('DASHBOARD.DAY_SUMMARY.CALORIES');
        expect(host.querySelector('.day-summary__balance')).toBeNull();
        expect(find('.day-summary__nutrient-value').textContent).toContain('100 g');
        expect(find('.day-summary__figures').textContent.trim()).toBe('0%');
    });
});

describe('Day summary chart progress', () => {
    it('updates the calorie overflow, nutrient fill, contour and anchors from the same partial frame', () => {
        const { fixture, find } = render();
        const path = find('.day-summary__contour-path');
        const anchor = find('.day-summary__anchor');
        const nutrient = find('.day-summary__nutrient--protein');
        const initialPath = path.getAttribute('d');
        const initialX = anchor.getAttribute('cx');
        expect(nutrient.style.getPropertyValue('--empty')).toBe('80%');
        fixture.componentRef.setInput('values', { ...VALUES, calories: 2250, protein: 125 });
        fixture.detectChanges();
        expect(find('.day-summary__overflow').getAttribute('stroke-dashoffset')).toBe('87.5');
        expect(find('.day-summary__balance').textContent).toContain('+250');
        expect(nutrient.style.getPropertyValue('--empty')).toBe('0%');
        expect(nutrient.textContent).toContain('125%');
        expect(path.getAttribute('d')).not.toBe(initialPath);
        expect(anchor.getAttribute('cx')).not.toBe(initialX);
    });

    it('caps the second turn while keeping the uncapped calorie and nutrient totals visible', () => {
        const { fixture, find } = render();
        fixture.componentRef.setInput('values', { ...VALUES, calories: 4500, protein: 1100 });
        fixture.detectChanges();
        expect(find('.day-summary__overflow').getAttribute('stroke-dashoffset')).toBe('0');
        expect(find('.day-summary__calorie-value').textContent).toContain('4,500');
        expect(find('.day-summary__nutrient-percent').textContent).toContain('1,100%');
    });

    it('translates labels and reached targets while keeping the selected nutrient active', async () => {
        const { fixture, find } = render({ ...DAY, nutrientBars: [{ ...PROTEIN, labelKey: 'TEST_PROTEIN' }] });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('ru', { TEST_PROTEIN: 'Белки' });
        await firstValueFrom(translate.use('ru'));
        fixture.componentRef.setInput('interactive', true);
        fixture.componentRef.setInput('selected', 'protein');
        fixture.componentRef.setInput('values', { ...VALUES, calories: 2000, protein: 100 });
        fixture.detectChanges();
        expect(find('.day-summary__balance').textContent).toContain('DASHBOARD.DAY_SUMMARY.TARGET_REACHED');
        const selected = find('.day-summary__nutrient[aria-pressed="true"]');
        expect(selected.textContent).toContain('Белки');
        expect(selected.textContent).toContain('DASHBOARD.DAY_SUMMARY.MET_SHORT');
    });
});

describe('Day summary responsive geometry', () => {
    it('switches the goal arc and label edge on resize without remeasuring on animation frames', () => {
        const observers: ChartObserver[] = [];
        class ChartObserver implements ResizeObserver {
            public readonly observe = vi.fn<(target: Element) => void>();
            public readonly unobserve = vi.fn();
            public readonly disconnect = vi.fn();
            public constructor(private readonly callback: ResizeObserverCallback) {
                observers.push(this);
            }
            public notify(): void {
                this.callback([], this);
            }
        }
        vi.stubGlobal('ResizeObserver', ChartObserver);
        const extra = { ...PROTEIN, id: 'sodium', label: 'Sodium' };
        const { fixture, host, find } = render({ ...DAY, nutrientBars: [PROTEIN, extra] });
        const visual = find('.day-summary__visual');
        const layout = find('.day-summary__layout');
        const protein = find('.day-summary__nutrient--protein');
        const observer = requiredItem(
            observers.filter(item => item.observe.mock.calls.some(([element]) => element === visual)),
            0,
        );
        const bounds = vi
            .spyOn(visual, 'getBoundingClientRect')
            .mockReturnValue(DOMRect.fromRect({ x: 150, y: 0, width: 416, height: 416 }));
        const width = vi.spyOn(layout, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ width: 700 }));
        const label = vi
            .spyOn(protein, 'getBoundingClientRect')
            .mockReturnValue(DOMRect.fromRect({ x: 0, y: 10, width: 130, height: 110 }));
        observer.notify();
        fixture.detectChanges();
        const arc = find('path[id$="-arc"]');
        const line = find('.day-summary__connector');
        const wideArc = arc.getAttribute('d');
        expect(host.querySelectorAll('.day-summary__connector')).toHaveLength(1);
        expect(find('.day-summary__nutrient--sodium').textContent).toContain('Sodium');
        expect(line.getAttribute('y1')).toBe('17');
        const x = line.getAttribute('x2');
        bounds.mockClear();
        fixture.componentRef.setInput('values', { ...VALUES, protein: 30 });
        fixture.detectChanges();
        expect(line.getAttribute('x2')).not.toBe(x);
        expect(bounds).not.toHaveBeenCalled();
        expect(observer.disconnect).not.toHaveBeenCalled();
        // At the narrowest two-column summary the chart still has labels on its sides.
        width.mockReturnValue(DOMRect.fromRect({ width: 454 }));
        observer.notify();
        fixture.detectChanges();
        expect(line.getAttribute('y1')).toBe('17');
        expect(arc.getAttribute('d')).toBe(wideArc);
        width.mockReturnValue(DOMRect.fromRect({ width: 360 }));
        label.mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 165, height: 98 }));
        observer.notify();
        fixture.detectChanges();
        expect(line.getAttribute('y1')).toBe('48.5');
        expect(arc.getAttribute('d')).not.toBe(wideArc);
        fixture.destroy();
        expect(observer.disconnect).toHaveBeenCalledOnce();
    });
});

it('connects labels on the right or below the plot at their nearest edges', () => {
    const size = 416;
    const wide = 640;
    const chart = new DOMRect(0, 0, size, size);
    const label = new DOMRect(size, size, 2, 2);
    expect(measureDayChart(chart, wide, [label]).ends).toEqual([{ x: 369.5, y: 369 }]);
    expect(measureDayChart(chart, size, [label]).ends).toEqual([{ x: 369, y: 369.5 }]);
});
