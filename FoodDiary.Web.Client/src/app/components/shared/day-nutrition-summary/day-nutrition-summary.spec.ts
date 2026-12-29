import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { DayNutritionSummaryComponent } from './day-nutrition-summary';
import type { DayNutritionSummaryData, DaySummaryMeal } from './day-summary.types';

const CALORIE_STEP = 100;
const PROTEIN_STEP = 10;
const SECOND_MEAL_TOTAL = 300;
const STARS = 3;
const PAGE_SIZE = 3;
const MID_TRANSITION_MS = 900;
const AFTER_REPLAY_MS = 8000;
const AFTER_STEP_MS = 2000;

const MEALS: DaySummaryMeal[] = ['08:00', '12:30', '16:00', '19:00'].map((time, index) => {
    const values = { calories: (index + 1) * CALORIE_STEP, protein: PROTEIN_STEP * (index + 1), fats: 3, carbs: 7, fiber: 0 };
    return { ...values, time, name: `Meal ${index}`, icon: 'dish', products: index === 1 ? [] : [{ ...values, name: `Product ${index}` }] };
});
const DAY: DayNutritionSummaryData = {
    dayKey: 'today',
    dailyGoal: 900,
    dailyConsumed: 1001,
    weeklyGoal: null,
    weeklyConsumed: 0,
    nutrientBars: [{ id: 'protein', label: 'Protein', unit: 'g', current: 100, target: 120, colorStart: 'green', colorEnd: 'green' }],
    meals: MEALS,
};

function render(
    data = DAY,
    interactive = true,
    demo = false,
): {
    fixture: ComponentFixture<DayNutritionSummaryComponent>;
    host: HTMLElement;
    get: (selector: string) => HTMLElement;
    click: (selector: string) => void;
    mode: () => string | null;
} {
    TestBed.configureTestingModule({ imports: [DayNutritionSummaryComponent], providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(DayNutritionSummaryComponent);
    fixture.componentRef.setInput('data', data);
    fixture.componentRef.setInput('demo', demo);
    fixture.componentRef.setInput('interactive', interactive);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const get = (selector: string): HTMLElement => requiredItem(host.querySelectorAll<HTMLElement>(selector), 0);
    const click = (selector: string): void => {
        get(selector).click();
        fixture.detectChanges();
    };
    return { fixture, host, get, click, mode: () => get('.control').getAttribute('data-mode') };
}

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('Day summary', () => {
    it('opens on the last meal and uses the complete day totals, including rounding differences', () => {
        const { get, mode } = render();
        expect(mode()).toBe('REPLAY');
        expect(get('.meal-heading').textContent).toContain('Meal 3');
        expect(get('.day-summary__calorie-value').textContent.replaceAll(/\D/g, '')).toBe('1001');
        expect(get('.pulse-progress strong').textContent).toBe('111%');
        expect(get('.pulse-progress').classList.contains('excess')).toBe(true);
        expect(get('.legend').hidden).toBe(false);
        expect(get('.legend-keys').textContent).toMatch(/DASHBOARD\.DAY_SUMMARY\.GOAL\s*DASHBOARD\.DAY_SUMMARY\.OVER/u);
        expect(get('.day-summary__nutrient-value strong').textContent).toContain('100');
    });

    it('explains the chart beside its trigger without scrolling or replacing the daily pulse', () => {
        const { fixture, get, click, mode } = render({ ...DAY, dailyGoal: 0 });
        expect(get('.pulse-progress strong').textContent.replaceAll(/\D/g, '')).toBe('1001');
        expect(get('.pulse-progress').classList.contains('excess')).toBe(false);
        const side = get('.day-summary__details');
        const pulse = get('fd-day-summary-pulse');
        const scroll = vi.fn();
        side.scrollIntoView = scroll;
        vi.spyOn(side, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, document.documentElement.clientHeight, 1, 1));
        expect(get('.legend').hidden).toBe(false);
        fixture.componentRef.setInput('data', { ...DAY, dailyGoal: 0, nutrientBars: null });
        fixture.detectChanges();
        expect(get('.legend').hidden).toBe(true);
        expect(get('.info').hidden).toBe(false);
        click('.info button');
        const hint = requiredItem(document.querySelectorAll<HTMLElement>('[role="tooltip"]'), 0);
        expect(hint.textContent).toContain('DASHBOARD.DAY_SUMMARY.RING_HELP');
        expect(hint.textContent).toContain('DASHBOARD.DAY_SUMMARY.PULSE_HELP');
        expect(get('.info button').getAttribute('aria-describedby')).toBe(hint.id);
        expect(get('fd-day-summary-pulse')).toBe(pulse);
        expect(mode()).toBe('REPLAY');
        expect(scroll).not.toHaveBeenCalled();
        click('.info button');
        expect(document.querySelector('[role="tooltip"]')).toBeNull();
    });

    it('dismisses goal help when the legend becomes the full-day action', () => {
        const { fixture, click, get, mode } = render();
        click('.legend button');
        expect(document.querySelector('[role="tooltip"]')?.textContent).toContain('DASHBOARD.DAY_SUMMARY.PETAL_LEGEND');
        expect(mode()).toBe('REPLAY');
        fixture.componentInstance.seekMeal(0);
        fixture.detectChanges();
        expect(document.querySelector('[role="tooltip"]')).toBeNull();
        expect(get('.legend').textContent).toContain('DASHBOARD.DAY_SUMMARY.ALL_DAY');
        click('.legend button');
        expect(document.querySelector('[role="tooltip"]')).toBeNull();
        expect(mode()).toBe('REPLAY');
    });
});

describe('Day summary without playback', () => {
    it('keeps an empty day distinct from one zero-calorie meal, without a replay or extra action', () => {
        const data = { ...DAY, dailyConsumed: 0, meals: [], nutrientBars: null };
        const { fixture, get, host, click } = render(data);
        expect(host.querySelectorAll('.twinkle')).toHaveLength(STARS);
        // Keep the moving stars outside the SVG to avoid per-frame layout of the whole illustration.
        expect(host.querySelector('svg .twinkle')).toBeNull();
        expect(host.querySelector('fd-day-summary-empty button')).toBeNull();
        expect(get('.control').hidden).toBe(true);
        click('.info button');
        const hint = requiredItem(document.querySelectorAll<HTMLElement>('[role="tooltip"]'), 0);
        expect(hint.textContent).toContain('DASHBOARD.DAY_SUMMARY.RING_HELP');
        expect(hint.textContent).not.toContain('DASHBOARD.DAY_SUMMARY.PULSE_HELP');
        click('.info button');
        fixture.componentRef.setInput('data', { ...data, meals: [{ ...requiredItem(MEALS, 0), calories: 0 }] });
        fixture.detectChanges();
        expect(host.querySelector('fd-day-summary-empty')).toBeNull();
        expect(get('.meal-heading').textContent).toContain('Meal 0');
        expect(get('.control').hidden).toBe(true);
        click('.info button');
        const singleHint = requiredItem(document.querySelectorAll<HTMLElement>('[role="tooltip"]'), 0);
        expect(singleHint.textContent).not.toContain('DASHBOARD.DAY_SUMMARY.PULSE_HELP');
        click('.info button');
    });

    it('keeps layout editing passive even when another widget seeks a meal', () => {
        const { fixture, get, click, host } = render(DAY, false);
        fixture.componentInstance.seekMeal(0);
        click('.day-summary__calories');
        expect(get('.meal-heading').textContent).toContain('Meal 3');
        expect(get('.control').hidden).toBe(true);
        expect(get('.info').hidden).toBe(true);
        expect(get('.legend').hidden).toBe(true);
        click('.info button');
        click('.legend button');
        expect(document.querySelector('[role="tooltip"]')).toBeNull();
        expect(host.querySelector('fd-day-summary-details')).toBeNull();
    });
});

describe('Day playback', () => {
    it('animates forward, pauses, continues and returns to replay only after the last meal', () => {
        vi.useFakeTimers();
        const { fixture, get, click, mode } = render();
        click('.control button');
        expect(mode()).toBe('PAUSE');
        expect(get('.meal-heading').textContent).toContain('Meal 0');
        click('.control button');
        vi.advanceTimersByTime(AFTER_STEP_MS);
        fixture.detectChanges();
        expect(mode()).toBe('PLAY');
        expect(get('.day-summary__calorie-value').textContent).toContain('100');
        expect(get('.pulse-progress strong').textContent).toBe('11%');
        click('.control button');
        vi.advanceTimersByTime(MID_TRANSITION_MS);
        fixture.detectChanges();
        const during = Number(get('.day-summary__calorie-value').textContent.trim());
        expect(during).toBeGreaterThan(CALORIE_STEP);
        expect(during).toBeLessThan(SECOND_MEAL_TOTAL);
        click('.control button');
        expect(mode()).toBe('CONTINUE');
        click('.control button');
        vi.advanceTimersByTime(AFTER_REPLAY_MS);
        fixture.detectChanges();
        expect(mode()).toBe('REPLAY');
        expect(get('.meal-heading').textContent).toContain('Meal 3');
    });

    it('cancels replay on a date change even when both days have the same meals', () => {
        vi.useFakeTimers();
        const { fixture, get, click, mode } = render();
        click('.control button');
        fixture.componentRef.setInput('data', { ...DAY, dayKey: 'yesterday', dailyConsumed: 800 });
        fixture.detectChanges();
        vi.advanceTimersByTime(AFTER_STEP_MS);
        fixture.detectChanges();
        expect(mode()).toBe('REPLAY');
        expect(get('.day-summary__calorie-value').textContent).toContain('800');
        expect(get('.legend').hidden).toBe(false);
        expect(get('.legend').textContent).toContain('DASHBOARD.DAY_SUMMARY.GOAL');
        expect(get('.meal-heading').textContent).toContain('Meal 3');
    });

    it('supports keyboard navigation, reduced motion and returning to full day', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        const { fixture, get, click, mode } = render();
        click('.pager button');
        expect(mode()).toBe('CONTINUE');
        expect(get('.day-summary__calorie-value').textContent).toContain('600');
        expect(get('.day-summary__nutrient-value strong').textContent).toContain('60');
        fixture.componentInstance.seekMeal(0);
        fixture.detectChanges();
        expect(mode()).toBe('PLAY');
        expect(get('.legend').textContent).toContain('DASHBOARD.DAY_SUMMARY.ALL_DAY');
        expect(get('.legend').querySelector('.legend-keys')).toBeNull();
        click('.legend button');
        expect(mode()).toBe('REPLAY');
        const protein = get('.day-summary__nutrient--protein');
        protein.focus();
        protein.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        fixture.detectChanges();
        expect(mode()).toBe('CLOSE');
        get('.control button').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        expect(mode()).toBe('REPLAY');
        expect(document.activeElement).toBe(protein);
    });
});

describe('Day breakdown', () => {
    it('paginates ranked sources, marks unavailable product detail and resets on meal or metric changes', () => {
        const { fixture, host, get, click, mode } = render();
        click('.day-summary__nutrient--protein');
        expect(get('.name').textContent).toContain('Product 3');
        expect(host.querySelectorAll('.source')).toHaveLength(PAGE_SIZE);
        expect(get('.sources').textContent).toContain('Meal 1');
        expect(get('.sources').textContent).toContain('DASHBOARD.DAY_SUMMARY.MEAL_TOTAL');
        click('.pages fd-ui-button:last-child button');
        expect(get('.name').textContent).toContain('Product 0');
        click('button[value="meals"]');
        expect(get('.name').textContent).toContain('Meal 3');
        click('.day-summary__calories');
        expect(get('.name').textContent).toContain('Meal 3');
        expect(get('.source strong').textContent).toContain('400');
        click('.day-summary__calories');
        expect(mode()).toBe('REPLAY');
        fixture.componentInstance.seekMeal(0);
        fixture.detectChanges();
        click('.day-summary__calories');
        expect(host.querySelectorAll('.source')).toHaveLength(1);
        expect(get('.name').textContent).toContain('Meal 0');
        expect(get('.pages').hidden).toBe(true);
        click('.control button');
        expect(mode()).toBe('PLAY');
    });

    it('keeps the selected breakdown open when the summary hint is dismissed', () => {
        const { click, get, fixture, mode } = render();
        click('.day-summary__nutrient--protein');
        const details = get('fd-day-summary-details');
        click('.info button');
        expect(document.querySelector('[role="tooltip"]')?.textContent).toContain('DASHBOARD.DAY_SUMMARY.RING_HELP');
        get('.info button').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        expect(document.querySelector('[role="tooltip"]')).toBeNull();
        expect(get('fd-day-summary-details')).toBe(details);
        expect(mode()).toBe('CLOSE');
    });

    it('stops playback on drill-down and cancels pending work on destroy', () => {
        vi.useFakeTimers();
        const { fixture, get, click, mode } = render();
        click('.control button');
        click('.day-summary__calories');
        vi.advanceTimersByTime(AFTER_REPLAY_MS);
        fixture.detectChanges();
        expect(mode()).toBe('CLOSE');
        click('.control button');
        expect(get('.meal-heading').textContent).toContain('Meal 0');
        click('.control button');
        fixture.destroy();
        expect(() => vi.advanceTimersByTime(AFTER_REPLAY_MS)).not.toThrow();
    });
});

describe('Day summary display and input fallbacks', () => {
    it('scrolls the opened panel into view and shows a finite zero share for a rounded total', () => {
        vi.stubGlobal('ResizeObserver', undefined);
        const protein = requiredItem(DAY.nutrientBars ?? [], 0);
        const { get, click } = render({ ...DAY, nutrientBars: [{ ...protein, current: 0, unitKey: 'GENERAL.UNITS.G' }] });
        const side = get('.day-summary__details');
        const scroll = vi.fn();
        side.scrollIntoView = scroll;
        vi.spyOn(side, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, document.documentElement.clientHeight, 1, 1));
        click('.day-summary__nutrient--protein');
        expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
        expect(get('.current').textContent).toContain('GENERAL.UNITS.G');
        expect(get('.source .percent').textContent).toBe('0%');
        expect(get('.source .bar div').style.width).toBe('0%');
    });

    it('ignores a stale replay click when only one meal remains and does not swallow escape on the main view', () => {
        const { click, get, host, mode } = render({ ...DAY, meals: MEALS.slice(0, 1) });
        click('.control button');
        expect(mode()).toBe('REPLAY');
        expect(get('.meal-heading').textContent).toContain('Meal 0');
        const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
        const stop = vi.spyOn(escape, 'stopPropagation');
        host.dispatchEvent(escape);
        expect(stop).not.toHaveBeenCalled();
    });

    it('ignores stale playback actions in a passive layout', () => {
        const { click, get, mode } = render(DAY, false);
        click('.control button');
        expect(mode()).toBe('REPLAY');
        expect(get('.meal-heading').textContent).toContain('Meal 3');
    });

    it('steps through meals without animated interpolation in reduced motion mode', () => {
        vi.useFakeTimers();
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        const { click, get, fixture, mode } = render();
        click('.control button');
        expect(get('.meal-heading').textContent).toContain('Meal 0');
        vi.advanceTimersByTime(MID_TRANSITION_MS);
        fixture.detectChanges();
        expect(get('.meal-heading').textContent).toContain('Meal 0');
        const firstStepMs = 1000;
        vi.advanceTimersByTime(firstStepMs - MID_TRANSITION_MS);
        fixture.detectChanges();
        expect(get('.day-summary__calorie-value').textContent).toContain('300');
        vi.advanceTimersByTime(AFTER_STEP_MS + 1);
        fixture.detectChanges();
        expect(get('.meal-heading').textContent).toContain('Meal 3');
        expect(mode()).toBe('REPLAY');
    });
});

it('animates the demo only when it first enters the viewport', () => {
    vi.useFakeTimers();
    const observe = vi.fn();
    const disconnect = vi.fn();
    const observers: DemoObserver[] = [];
    class DemoObserver {
        public readonly observe = observe;
        public readonly disconnect = disconnect;
        public constructor(private readonly notify: (entries: Array<{ isIntersecting: boolean }>) => void) {
            observers.push(this);
        }
        public intersect(isIntersecting: boolean): void {
            this.notify([{ isIntersecting }]);
        }
    }
    vi.stubGlobal('IntersectionObserver', DemoObserver);
    const { fixture, host, get } = render(DAY, true, true);
    const observer = requiredItem(observers, 0);
    expect(observe).toHaveBeenCalledWith(host);
    observer.intersect(false);
    expect(disconnect).not.toHaveBeenCalled();
    const total = get('.day-summary__calorie-value').textContent;
    observer.intersect(true);
    fixture.detectChanges();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(get('.day-summary__calorie-value').textContent).not.toBe(total);
    vi.advanceTimersByTime(AFTER_STEP_MS);
    fixture.detectChanges();
    expect(get('.day-summary__calorie-value').textContent).toBe(total);
});

describe('Summary selection', () => {
    it('ignores an unknown metric without opening a panel', () => {
        const { fixture } = render();
        const summary = fixture.componentInstance;
        summary['select']('unknown');
        expect(summary['panel']()).toBeNull();
    });
});
