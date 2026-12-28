import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiTrendChartComponent } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { type NutritionTrendInsight, NutritionWeeklyTrendCardComponent } from './nutrition-weekly-trend-card';

const DAILY_GOAL = 2258;
const TREND_DAYS = 7;
const SHORT_TREND_DAYS = 3;
const SEGMENTS_PER_DAY = 4;
const EXPECTED_SEGMENT_COUNT = TREND_DAYS * SEGMENTS_PER_DAY;
const FIRST_DAY = 18;
const BASE_CALORIES = 1800;
const DAILY_CALORIE_INCREMENT = 50;
const LATEST_POINT_INDEX = TREND_DAYS - 1;
const EXCESS_CARBS = 224;
const REGULAR_CARBS = 180;
const DEFAULT_INSIGHT: NutritionTrendInsight = { kind: 'carb-excess', tone: 'warning', metric: 'carbs', current: EXCESS_CARBS, goal: 115 };
const FIRST_VISIBLE_DAY = '2026-05-18';
const LATEST_VISIBLE_DAY = '2026-05-24';
const BAR = '.fd-ui-bar-chart__categorical-bar';

describe('NutritionWeeklyTrendCardComponent', () => {
    it('renders seven accessible stacked daily bars and an excess insight', async () => {
        const fixture = await setupAsync();
        const element = fixture.nativeElement as HTMLElement;

        expect(element.querySelectorAll('.fd-ui-bar-chart__categorical-bar')).toHaveLength(TREND_DAYS);
        expect(element.querySelectorAll('.fd-ui-bar-chart__categorical-bar[tabindex="0"]')).toHaveLength(TREND_DAYS);
        expect(element.querySelectorAll('.fd-ui-bar-chart__categorical-segment')).toHaveLength(EXPECTED_SEGMENT_COUNT);
        expect(element.querySelector('.nutrition-trend__insight')?.textContent).toContain('NUTRITION_TREND.INSIGHT.CARB_EXCESS_TITLE');
        expect(element.querySelector('.fd-ui-bar-chart__reference-line')?.textContent).toContain('2,258');
        expect(element.querySelector('.fd-ui-bar-chart__reference-line--outside')).toBeNull();
        expect(element.querySelectorAll('.fd-ui-bar-chart__categorical-labels span')).toHaveLength(TREND_DAYS);
        expect(element.querySelector('.nutrition-trend__legend')?.textContent).not.toContain('NUTRITION_TREND.GOAL');
    });

    it('emits the details action', async () => {
        const fixture = await setupAsync();
        const detailsSpy = vi.fn();
        fixture.componentInstance.details.subscribe(detailsSpy);

        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.nutrition-trend__details')?.click();

        expect(detailsSpy).toHaveBeenCalledOnce();
    });

    it('renders a neutral empty state without a details action', async () => {
        const fixture = await setupAsync({ kind: 'empty', tone: 'neutral' });
        const element = fixture.nativeElement as HTMLElement;

        expect(element.querySelector('.nutrition-trend__insight')?.textContent).toContain('NUTRITION_TREND.INSIGHT.EMPTY_TITLE');
        expect(element.querySelector('.nutrition-trend__insight--neutral')).not.toBeNull();
        expect(element.querySelector('.nutrition-trend__details')).toBeNull();
    });

    it('renders a historical state instead of a current-day insight for a past date', async () => {
        const fixture = await setupAsync({ kind: 'in-progress', tone: 'neutral' });
        fixture.componentRef.setInput('isToday', false);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;

        expect(element.querySelector('.nutrition-trend__insight')?.textContent).toContain('NUTRITION_TREND.INSIGHT.HISTORICAL_TITLE');
        expect(element.querySelector('.nutrition-trend__insight')?.textContent).toContain('NUTRITION_TREND.INSIGHT.HISTORICAL_HINT');
        expect(element.querySelector('.nutrition-trend__insight')?.textContent).not.toContain('NUTRITION_TREND.INSIGHT.IN_PROGRESS_TITLE');
        expect(element.querySelector('.nutrition-trend__details')).toBeNull();
    });

    it('switches between seven and three visible days', async () => {
        const fixture = await setupAsync();
        const element = fixture.nativeElement as HTMLElement;
        const range = element.querySelector('.nutrition-trend__range [role="radiogroup"]');
        const options = range?.querySelectorAll<HTMLButtonElement>('[role="radio"]');

        expect(options).toHaveLength(2);
        expect(requiredItem(options, 0).textContent).toContain('NUTRITION_TREND.THREE_DAYS');
        expect(requiredItem(options, 1).textContent).toContain('NUTRITION_TREND.SEVEN_DAYS');
        expect(requiredItem(options, 1).getAttribute('aria-checked')).toBe('true');
        expect(range?.getAttribute('aria-label')).toBe('NUTRITION_TREND.RANGE_LABEL');
        expect(element.querySelectorAll('.fd-ui-bar-chart__categorical-bar')).toHaveLength(TREND_DAYS);

        requiredItem(options, 0).click();
        fixture.detectChanges();

        expect(element.querySelectorAll('.fd-ui-bar-chart__categorical-bar')).toHaveLength(SHORT_TREND_DAYS);
        expect(requiredItem(options, 0).getAttribute('aria-checked')).toBe('true');
        expect(requiredItem(options, 1).getAttribute('aria-checked')).toBe('false');

        requiredItem(options, 1).click();
        fixture.detectChanges();

        expect(element.querySelectorAll('.fd-ui-bar-chart__categorical-bar')).toHaveLength(TREND_DAYS);
    });
});

it('keeps coexisting trend range selections independent', async () => {
    const first = await setupAsync();
    const second = TestBed.createComponent(NutritionWeeklyTrendCardComponent);
    second.componentRef.setInput('points', []);
    second.componentRef.setInput('dailyGoal', DAILY_GOAL);
    second.componentRef.setInput('insight', DEFAULT_INSIGHT);
    second.detectChanges();

    (first.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[role="radio"]')?.click();
    first.detectChanges();
    second.detectChanges();

    expect(first.componentInstance['visibleDays']()).toBe(SHORT_TREND_DAYS);
    expect(second.componentInstance['visibleDays']()).toBe(TREND_DAYS);
    expect((second.nativeElement as HTMLElement).querySelector('[role="radio"][aria-checked="true"]')?.textContent).toContain(
        'NUTRITION_TREND.SEVEN_DAYS',
    );
});

const DAY_BUTTON = 'fd-ui-trend-chart button[aria-pressed]';
const SELECTED_DAY = 'fd-ui-trend-chart button[aria-pressed="true"]';
const VISIBLE_GOAL = '.nutrition-trend__target:not([hidden])';
const SHORT_RANGE = '.nutrition-trend__range [role="radio"]';

async function setupInteractiveAsync(): Promise<ComponentFixture<NutritionWeeklyTrendCardComponent>> {
    const fixture = await setupAsync();
    fixture.componentRef.setInput('interactive', true);
    // Use local noon for interactions that pair calendar labels with dashboard links.
    fixture.componentRef.setInput(
        'points',
        fixture.componentInstance.points().map((point, index) => ({ ...point, date: `2026-05-${FIRST_DAY + index}T12:00:00` })),
    );
    fixture.detectChanges();
    return fixture;
}

function trendChart(fixture: ComponentFixture<NutritionWeeklyTrendCardComponent>): FdUiTrendChartComponent {
    return fixture.debugElement.query(By.directive(FdUiTrendChartComponent)).injector.get(FdUiTrendChartComponent);
}

function trendButton(host: HTMLElement, selector: string): HTMLButtonElement {
    const button = host.querySelector(selector);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Expected a trend button matching ${selector}`);
    }
    return button;
}

it('selects a day without navigating and scales the stack to recorded calories', async () => {
    const fixture = await setupInteractiveAsync();
    const element = fixture.nativeElement as HTMLElement;
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    expect(element.querySelectorAll(DAY_BUTTON)).toHaveLength(TREND_DAYS);
    trendButton(element, DAY_BUTTON).click();
    fixture.detectChanges();
    expect(trendButton(element, SELECTED_DAY).getAttribute('aria-label')).toContain('18 May');
    expect(element.querySelector('.nutrition-trend__day')?.textContent).toContain('May');
    const categories = fixture.componentInstance['barChartCategories']();
    const total = requiredItem(categories, 0).values.reduce((sum, segment) => sum + (segment.value ?? 0), 0);
    expect(total).toBeCloseTo(BASE_CALORIES);
    trendButton(element, `${DAY_BUTTON}[aria-label*="19 May"]`).click();
    fixture.detectChanges();
    expect(trendButton(element, SELECTED_DAY).getAttribute('aria-label')).toContain('19 May');
    expect(element.querySelectorAll(SELECTED_DAY)).toHaveLength(1);
    expect(navigate).not.toHaveBeenCalled();
});

describe('Rendered trend selections', () => {
    it('keeps calories visible when no nutrient breakdown or daily goal was recorded', async () => {
        const fixture = await setupInteractiveAsync();
        fixture.componentRef.setInput('dailyGoal', 0);
        fixture.componentRef.setInput('points', [{ date: `${LATEST_VISIBLE_DAY}T12:00:00`, calories: BASE_CALORIES }]);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const chart = trendChart(fixture);
        const segments = requiredItem(chart.categories(), 0).values;
        expect(segments.filter(segment => (segment.value ?? 0) > 0).map(segment => segment.value)).toEqual([BASE_CALORIES]);
        expect(host.querySelector('.nutrition-trend__day-calories')?.textContent).toContain('1,800');
        expect(host.querySelector('.nutrition-trend__metric--proteins strong')?.textContent.trim()).toBe('0 GENERAL.UNITS.G');
        expect(host.querySelector('.nutrition-trend__day-goal')).toBeNull();
        expect(host.querySelector(VISIBLE_GOAL)).toBeNull();
        expect(chart.referenceValue()).toBeNull();
    });

    it('lets a historical bar open its own day and falls back to the current day when its range changes', async () => {
        const fixture = await setupInteractiveAsync();
        fixture.componentRef.setInput('currentDate', new Date('2026-05-22T12:00:00'));
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.nutrition-trend__open-day')).toBeNull();
        expect(host.querySelector('.nutrition-trend__average-value')?.textContent.trim()).toBe('1,950');
        trendButton(host, DAY_BUTTON).click();
        fixture.detectChanges();
        const link = host.querySelector<HTMLAnchorElement>('.nutrition-trend__open-day');
        expect(link).toBeInstanceOf(HTMLAnchorElement);
        expect(link?.getAttribute('href')).toBe(`/dashboard?date=${FIRST_VISIBLE_DAY}`);
        expect(trendButton(host, SELECTED_DAY).getAttribute('aria-label')).toContain('18 May');

        trendButton(host, SHORT_RANGE).click();
        fixture.detectChanges();
        expect(host.querySelectorAll(DAY_BUTTON)).toHaveLength(SHORT_TREND_DAYS);
        expect(host.querySelector('.nutrition-trend__average-value')?.textContent.trim()).toBe('2,050');
        expect(trendButton(host, SELECTED_DAY).getAttribute('aria-label')).toContain('22 May');
        expect(host.querySelector('.nutrition-trend__open-day')).toBeNull();

        trendButton(host, `${SHORT_RANGE}:last-of-type`).click();
        fixture.detectChanges();
        expect(host.querySelectorAll(DAY_BUTTON)).toHaveLength(TREND_DAYS);
        expect(trendButton(host, SELECTED_DAY).getAttribute('aria-label')).toContain('22 May');
    });

    it('falls back to the latest visible day when an old bar is clicked while shortening the range', async () => {
        const fixture = await setupInteractiveAsync();
        fixture.componentRef.setInput('currentDate', new Date(`${LATEST_VISIBLE_DAY}T12:00:00`));
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const bars = host.querySelectorAll<HTMLButtonElement>(DAY_BUTTON);
        const oldBar = requiredItem(bars, SHORT_TREND_DAYS);
        const latestBar = requiredItem(bars, LATEST_POINT_INDEX);
        const threeDays = trendButton(host, SHORT_RANGE);
        expect(bars).toHaveLength(TREND_DAYS);
        const latestLabel = latestBar.getAttribute('aria-label');

        threeDays.click();
        expect(oldBar.isConnected).toBe(true);
        oldBar.click();
        fixture.detectChanges();

        expect(host.querySelectorAll(DAY_BUTTON)).toHaveLength(SHORT_TREND_DAYS);
        expect(threeDays.getAttribute('aria-checked')).toBe('true');
        expect(trendButton(host, SELECTED_DAY).getAttribute('aria-label')).toBe(latestLabel);
        expect(host.querySelector('.nutrition-trend__open-day')).toBeNull();
    });
});

it('follows the dashboard date and drops the previous day selection when that date changes', async () => {
    const fixture = await setupInteractiveAsync();
    const host = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('currentDate', new Date('2026-05-21T09:00:00'));
    fixture.detectChanges();
    expect(trendButton(host, SELECTED_DAY).getAttribute('aria-label')).toContain('21 May');
    expect(host.querySelector('.nutrition-trend__open-day')).toBeNull();

    trendButton(host, DAY_BUTTON).click();
    fixture.detectChanges();
    expect(trendButton(host, SELECTED_DAY).getAttribute('aria-label')).toContain('18 May');
    expect(host.querySelector('.nutrition-trend__open-day')).toBeInstanceOf(HTMLAnchorElement);

    fixture.componentRef.setInput('currentDate', new Date('2026-05-22T17:00:00'));
    fixture.detectChanges();
    expect(trendButton(host, SELECTED_DAY).getAttribute('aria-label')).toContain('22 May');
    expect(host.querySelector('.nutrition-trend__open-day')).toBeNull();

    fixture.componentRef.setInput('currentDate', new Date('2026-05-25T12:00:00'));
    fixture.detectChanges();
    expect(trendButton(host, SELECTED_DAY).getAttribute('aria-label')).toContain('24 May');
    expect(host.querySelector('.nutrition-trend__open-day')?.getAttribute('href')).toBe(`/dashboard?date=${LATEST_VISIBLE_DAY}`);
});

describe('Nutrition trend scheduled zero', () => {
    it('distinguishes a scheduled zero from a zero fallback without dividing by zero', async () => {
        const fixture = await setupInteractiveAsync();
        const host = fixture.nativeElement as HTMLElement;
        const first = requiredItem(fixture.componentInstance.points(), 0);
        const second = requiredItem(fixture.componentInstance.points(), 1);
        fixture.componentRef.setInput('dailyGoal', 0);
        fixture.componentRef.setInput('points', [{ ...first, calorieGoal: 0 }, second]);
        fixture.detectChanges();
        const button = trendButton(host, DAY_BUTTON);
        button.click();
        fixture.detectChanges();
        expect(trendChart(fixture).referenceValues()).toEqual([0, null]);
        expect(host.querySelector('.trend__targets path')?.getAttribute('d')).toBe('M0,100H50');
        expect(button.getAttribute('aria-label')).toContain('NUTRITION_TREND.GOAL 0 GENERAL.UNITS.KCAL');
        expect(host.querySelector(VISIBLE_GOAL)?.textContent).toContain('0 GENERAL.UNITS.KCAL');
        expect(fixture.componentInstance['selectedDay']()?.goalPercent).toBeNull();
    });
});

describe('Nutrition trend daily goals', () => {
    it('connects the goal line across a missing goal without assigning one on days without food entries', async () => {
        const fixture = await setupInteractiveAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput(
            'points',
            fixture.componentInstance.points().map((point, index) => ({
                ...point,
                calories: 0,
                hasEntries: false,
                calorieGoal: index === 1 ? null : DAILY_GOAL,
            })),
        );
        fixture.detectChanges();
        const days = host.querySelectorAll<HTMLButtonElement>(DAY_BUTTON);
        const missing = requiredItem(days, 1);
        expect(host.querySelector('.trend__targets path')?.getAttribute('d')?.match(/M/g)).toHaveLength(1);
        missing.click();
        fixture.detectChanges();
        expect(missing.getAttribute('aria-label')).toContain('NUTRITION_TREND.NO_GOAL');
        expect(host.querySelector(VISIBLE_GOAL)?.textContent.trim()).toBe('NUTRITION_TREND.NO_GOAL');
        expect(trendChart(fixture).referenceValue()).toBeNull();

        requiredItem(days, 0).click();
        fixture.detectChanges();
        expect(host.querySelector(VISIBLE_GOAL)?.textContent).toContain('2,258 GENERAL.UNITS.KCAL');
        expect(trendChart(fixture).referenceValue()).toBe(DAILY_GOAL);
    });

    it('compares to each date’s own targets and preserves explicit gaps across ranges', async () => {
        const fixture = await setupInteractiveAsync();
        const host = fixture.nativeElement as HTMLElement;
        const first = requiredItem(fixture.componentInstance.points(), 0);
        const proteinGoal = 125;
        const fallbackProtein = 150;
        const proteinPercent = 80;
        const fullPercent = 100;
        fixture.componentRef.setInput('nutrientGoals', { proteins: fallbackProtein });
        fixture.componentRef.setInput('points', [
            { ...first, calorieGoal: BASE_CALORIES, proteinGoal },
            ...fixture.componentInstance.points().slice(1, -1),
            { ...first, date: LATEST_VISIBLE_DAY, calorieGoal: null, proteinGoal: null },
        ]);
        fixture.detectChanges();
        const chart = trendChart(fixture);
        expect(chart.referenceValue()).toBeNull();
        expect(host.querySelector('.nutrition-trend__day-goal')).toBeNull();
        expect(chart.referenceValues()?.[0]).toBe(BASE_CALORIES);
        expect(chart.referenceValues()?.[1]).toBe(DAILY_GOAL);
        trendButton(host, DAY_BUTTON).click();
        fixture.detectChanges();
        expect(chart.referenceValue()).toBe(BASE_CALORIES);
        expect(fixture.componentInstance['selectedDay']()?.goalPercent).toBe(fullPercent);
        expect(fixture.componentInstance['selectedDay']()?.balanceKey).toBe('NUTRITION_TREND.ON_TARGET');
        trendButton(host, '.nutrition-trend__metric--proteins').click();
        fixture.detectChanges();
        expect(chart.referenceValue()).toBe(proteinGoal);
        expect(trendButton(host, '.nutrition-trend__metric--proteins').textContent).toContain(`${proteinPercent}%`);
        trendButton(host, SHORT_RANGE).click();
        fixture.detectChanges();
        expect(chart.referenceValues()).toEqual([fallbackProtein, fallbackProtein, null]);
        expect(chart.referenceValue()).toBeNull();
        expect(host.querySelector(VISIBLE_GOAL)?.textContent.trim()).toBe('NUTRITION_TREND.NO_GOAL');
        expect(trendButton(host, '.nutrition-trend__metric--proteins').textContent).not.toContain('%');
    });
});

describe('Nutrition trend metric selection', () => {
    it.each([
        { metric: 'proteins', goal: 135, grams: 100 },
        { metric: 'fats', goal: 75, grams: 60 },
        { metric: 'carbs', goal: 245, grams: REGULAR_CARBS },
        { metric: 'fiber', goal: 30, grams: 24 },
    ])('switches to $metric in grams and back to calories without changing the selected day', async ({ metric, goal, grams }) => {
        const fixture = await setupInteractiveAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('nutrientGoals', { [metric]: goal });
        trendButton(host, DAY_BUTTON).click();
        fixture.detectChanges();
        const selector = `.nutrition-trend__metric--${metric}`;
        expect(trendButton(host, selector).getAttribute('aria-pressed')).toBe('false');
        expect(trendChart(fixture).mode()).toBe('bars');
        expect(trendChart(fixture).referenceValue()).toBe(DAILY_GOAL);

        trendButton(host, selector).click();
        fixture.detectChanges();
        const line = trendChart(fixture);
        expect(trendButton(host, selector).getAttribute('aria-pressed')).toBe('true');
        expect(line.mode()).toBe('line');
        expect(line.axisUnit()).toBe('GENERAL.UNITS.G');
        expect(line.referenceValue()).toBe(goal);
        expect(requiredItem(line.categories(), 0).values.map(segment => segment.value)).toEqual([grams]);
        expect(trendButton(host, SELECTED_DAY).getAttribute('aria-label')).toContain('18 May');

        trendButton(host, selector).click();
        fixture.detectChanges();
        expect(trendButton(host, selector).getAttribute('aria-pressed')).toBe('false');
        expect(trendChart(fixture).mode()).toBe('bars');
        expect(trendChart(fixture).axisUnit()).toBe('GENERAL.UNITS.KCAL');
        expect(trendChart(fixture).referenceValue()).toBe(DAILY_GOAL);
        expect(trendButton(host, SELECTED_DAY).getAttribute('aria-label')).toContain('18 May');
    });

    it('replaces the previous metric, omits missing nutrient goals and resets to composition', async () => {
        const fixture = await setupInteractiveAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('nutrientGoals', { proteins: 0, fiber: null });
        trendButton(host, '.nutrition-trend__metric--proteins').click();
        fixture.detectChanges();
        expect(trendChart(fixture).referenceValue()).toBeNull();
        expect(host.querySelector('.nutrition-trend__average-value')?.textContent.trim()).toBe('100');

        trendButton(host, '.nutrition-trend__metric--fiber').click();
        fixture.detectChanges();
        expect(trendButton(host, '.nutrition-trend__metric--proteins').getAttribute('aria-pressed')).toBe('false');
        expect(trendButton(host, '.nutrition-trend__metric--fiber').getAttribute('aria-pressed')).toBe('true');
        expect(trendChart(fixture).referenceValue()).toBeNull();
        expect(host.querySelector('.nutrition-trend__average-value')?.textContent.trim()).toBe('24');

        const reset = trendButton(host, '.nutrition-trend__reset button');
        expect(reset.closest('[hidden]')).toBeNull();
        reset.click();
        fixture.detectChanges();
        expect(trendButton(host, '.nutrition-trend__metric--fiber').getAttribute('aria-pressed')).toBe('false');
        expect(trendChart(fixture).mode()).toBe('bars');
        expect(trendChart(fixture).referenceValue()).toBe(DAILY_GOAL);
        expect(host.querySelector('.nutrition-trend__average-value')?.textContent.trim()).toBe('1,950');
    });
});

it('offers a single goal on the line only for an empty range and counts an explicit zero as a record', async () => {
    const fixture = await setupInteractiveAsync();
    const host = fixture.nativeElement as HTMLElement;
    const empty = { date: FIRST_VISIBLE_DAY, calories: 0, calorieGoal: DAILY_GOAL };
    const last = { ...empty, date: LATEST_VISIBLE_DAY };
    const label = (): Element | null => host.querySelector('.trend__reference-label .nutrition-trend__line-label');

    fixture.componentRef.setInput('points', [empty, last]);
    fixture.detectChanges();
    expect(label()?.textContent).toContain('2,258');
    expect(host.querySelectorAll(DAY_BUTTON)).toHaveLength(2);

    fixture.componentRef.setInput('points', [{ ...empty, hasEntries: true }, last]);
    fixture.detectChanges();
    expect(label()).toBeNull();
    expect(host.querySelector('.nutrition-trend__average-value')?.textContent.trim()).toBe('0');

    fixture.componentRef.setInput('points', [{ ...empty, calorieGoal: BASE_CALORIES }, last]);
    fixture.detectChanges();
    expect(label()).toBeNull();
    expect(host.querySelector('.nutrition-trend__target')?.textContent).toContain('2,258');

    fixture.componentRef.setInput('points', [{ ...last, calorieGoal: null }]);
    fixture.detectChanges();
    expect(label()).toBeNull();
    expect(host.querySelector('.nutrition-trend__target')?.hasAttribute('hidden')).toBe(true);
});

it('keeps gaps selectable but averages only recorded days, including explicit zeros', async () => {
    const fixture = await setupInteractiveAsync();
    const host = fixture.nativeElement as HTMLElement;
    const firstProteinGrams = 100;
    const lastProteinGrams = 50;
    fixture.componentRef.setInput('points', [
        { date: '2026-05-20T12:00:00', calories: BASE_CALORIES, proteins: firstProteinGrams },
        { date: '2026-05-21T12:00:00', calories: 0, hasEntries: false },
        { date: '2026-05-22T12:00:00', calories: 0, hasEntries: true },
        { date: '2026-05-23T12:00:00', calories: 0 },
        { date: '2026-05-24T12:00:00', calories: 0, proteins: lastProteinGrams },
    ]);
    fixture.detectChanges();
    expect(host.querySelector('.nutrition-trend__average-value')?.textContent.trim()).toBe('600');
    const bars = trendChart(fixture).categories();
    expect(bars.map(day => day.values.length > 0)).toEqual([true, false, true, false, true]);

    trendButton(host, '.nutrition-trend__metric--proteins').click();
    fixture.detectChanges();
    expect(host.querySelector('.nutrition-trend__average-value')?.textContent.trim()).toBe('50');
    const line = trendChart(fixture).categories();
    expect(line.map(day => day.values.map(segment => segment.value))).toEqual([[firstProteinGrams], [], [0], [], [lastProteinGrams]]);
    trendButton(host, `${DAY_BUTTON}[aria-label*="21 May"]`).click();
    fixture.detectChanges();
    expect(trendButton(host, SELECTED_DAY).getAttribute('aria-label')).toContain('21 May');
    expect(host.querySelector('.nutrition-trend__day')?.textContent).toContain('NUTRITION_TREND.NO_ENTRIES');
    expect(host.querySelector('.nutrition-trend__metric--proteins strong')?.textContent.trim()).toBe('—');
    expect(host.querySelector('.nutrition-trend__open-day')?.getAttribute('href')).toBe('/dashboard?date=2026-05-21');
    trendButton(host, `${DAY_BUTTON}[aria-label*="22 May"]`).click();
    fixture.detectChanges();
    expect(host.querySelector('.nutrition-trend__metric--proteins strong')?.textContent.trim()).toBe('0 GENERAL.UNITS.G');
});

describe('Rendered trend comparisons', () => {
    it('requires both comparison values before announcing a recorded calorie ratio', async () => {
        const fixture = await setupAsync({ kind: 'in-progress', tone: 'neutral', metric: 'calories', goal: DAILY_GOAL });
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.nutrition-trend__insight')?.textContent).not.toContain('CALORIE_COMPARISON');
        fixture.componentRef.setInput('insight', { kind: 'in-progress', tone: 'neutral', metric: 'calories', current: BASE_CALORIES });
        fixture.detectChanges();
        expect(host.querySelector('.nutrition-trend__insight')?.textContent).not.toContain('CALORIE_COMPARISON');

        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { NUTRITION_TREND: { INSIGHT: { CALORIE_COMPARISON: '{{ current }} of {{ goal }} calories' } } });
        await firstValueFrom(translate.use('en'));
        fixture.componentRef.setInput('insight', {
            kind: 'in-progress',
            tone: 'neutral',
            metric: 'calories',
            current: BASE_CALORIES,
            goal: DAILY_GOAL,
        });
        fixture.detectChanges();
        expect(host.querySelector('.nutrition-trend__insight')?.textContent).toContain('1,800 of 2,258 calories');
    });
});

it('removes stale day details when history clears and restores them for the new period', async () => {
    const fixture = await setupInteractiveAsync();
    const host = fixture.nativeElement as HTMLElement;
    trendButton(host, DAY_BUTTON).click();
    fixture.detectChanges();
    expect(host.querySelector<HTMLAnchorElement>('.nutrition-trend__open-day')?.getAttribute('href')).toBe(
        `/dashboard?date=${FIRST_VISIBLE_DAY}`,
    );

    fixture.componentRef.setInput('points', []);
    fixture.detectChanges();
    expect(host.querySelectorAll(DAY_BUTTON)).toHaveLength(0);
    expect(host.querySelector('.nutrition-trend__day')).toBeNull();
    expect(host.querySelector('.nutrition-trend__average-value')?.textContent.trim()).toBe('—');

    fixture.componentRef.setInput('points', [{ date: `${LATEST_VISIBLE_DAY}T12:00:00`, calories: BASE_CALORIES, proteins: 100 }]);
    fixture.detectChanges();
    expect(trendButton(host, SELECTED_DAY).getAttribute('aria-label')).toContain('24 May');
    expect(host.querySelector<HTMLAnchorElement>('.nutrition-trend__open-day')?.getAttribute('href')).toBe(
        `/dashboard?date=${LATEST_VISIBLE_DAY}`,
    );
    expect(host.querySelector('.nutrition-trend__metric--proteins strong')?.textContent.trim()).toBe('100 GENERAL.UNITS.G');
});

async function setupAsync(insight: NutritionTrendInsight = DEFAULT_INSIGHT): Promise<ComponentFixture<NutritionWeeklyTrendCardComponent>> {
    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [NutritionWeeklyTrendCardComponent],
            providers: [provideTranslateTesting(), provideRouter([])],
        })
        .compileComponents();

    const fixture = TestBed.createComponent(NutritionWeeklyTrendCardComponent);
    fixture.componentRef.setInput(
        'points',
        Array.from({ length: TREND_DAYS }, (_, index) => ({
            date: `2026-05-${String(FIRST_DAY + index).padStart(2, '0')}T00:00:00Z`,
            calories: BASE_CALORIES + index * DAILY_CALORIE_INCREMENT,
            proteins: 100,
            fats: 60,
            carbs: index === LATEST_POINT_INDEX ? EXCESS_CARBS : REGULAR_CARBS,
            fiber: 24,
        })),
    );
    fixture.componentRef.setInput('dailyGoal', DAILY_GOAL);
    fixture.componentRef.setInput('insight', insight);
    fixture.detectChanges();

    return fixture;
}

describe('Static weekly nutrition chart', () => {
    it('plots each recorded macro in partial daily data and keeps the actual calorie labels', async () => {
        const proteinGrams = 40;
        const fiberGrams = 25;
        const fixture = await setupAsync();
        fixture.componentRef.setInput('points', [
            { date: `${FIRST_VISIBLE_DAY}T12:00:00`, calories: BASE_CALORIES, proteins: proteinGrams },
            { date: `${LATEST_VISIBLE_DAY}T12:00:00`, calories: DAILY_GOAL, fiber: fiberGrams },
        ]);
        fixture.detectChanges();

        const root = fixture.nativeElement as HTMLElement;
        const bars = Array.from(root.querySelectorAll<HTMLElement>(BAR));
        expect(bars).toHaveLength(2);
        expect(requiredItem(bars, 0).getAttribute('aria-label')).toBe(`18 May: ${BASE_CALORIES}`);
        expect(requiredItem(bars, 1).getAttribute('aria-label')).toBe(`24 May: ${DAILY_GOAL}`);
        const visibleSegments = bars.map(bar =>
            Array.from(bar.querySelectorAll<HTMLElement>('.fd-ui-bar-chart__categorical-segment')).flatMap((segment, index) =>
                Number.parseFloat(segment.style.height) > 0 ? [index] : [],
            ),
        );
        expect(visibleSegments).toEqual([[0], [SEGMENTS_PER_DAY - 1]]);
        expect(root.querySelector('.nutrition-trend__day')).toBeNull();
    });
});

it('keeps an empty range anchored to today without a goal line', async () => {
    const fixture = await setupInteractiveAsync();
    fixture.componentRef.setInput('points', []);
    fixture.componentRef.setInput('dailyGoal', 0);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component['changeVisibleDays'](String(SHORT_TREND_DAYS));
    expect(component['selectedDate']()).toBe(component['currentDateKey']());
    expect(component['barChartReferenceLines']()).toEqual([]);
});
