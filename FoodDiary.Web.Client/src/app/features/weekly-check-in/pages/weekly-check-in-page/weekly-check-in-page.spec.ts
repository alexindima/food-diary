import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiWeekPickerComponent } from 'fd-ui-kit';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import {
    CURRENT_WEEK_START,
    getButton,
    getElement,
    getGoalDialogData,
    GOAL,
    NEXT_WEEK_START,
    renderWeeklyPage,
    REVIEW,
    setupWeeklyPage,
    WEEK,
} from '../../../../../testing/weekly-check-in-page.test-helpers';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { analysisHistoryFromSdk, analysisReportFromSdk } from '../../api/weekly-analysis.mapper';
import { WeeklyGoalDialogComponent } from '../../dialogs/weekly-goal-dialog/weekly-goal-dialog';
import { WeeklyReviewDialogComponent } from '../../dialogs/weekly-review-dialog/weekly-review-dialog';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
import type { UpsertWeeklyGoalPayload } from '../../models/weekly-goal.data';

const METRIC_COUNT = 5;
const CURRENT_GOAL = '[data-tour-id="weekly-check-in-current-goal"]';
const NEXT_GOAL = 'fd-weekly-goal-content';
const TOUR_HELP = '[data-tour-id="weekly-check-in-tour-help"] button';
let context: ReturnType<typeof setupWeeklyPage>;

beforeEach(() => {
    context = setupWeeklyPage();
    const queryParamMap = convertToParamMap({ weekStart: CURRENT_WEEK_START });
    TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: { snapshot: { queryParamMap }, queryParamMap: of(queryParamMap) } }],
    });
});

describe('WeeklyCheckInPageComponent loading and recovery', () => {
    it('replaces both initial loaders without remounting the independent analysis card', () => {
        context.facade.isLoading.set(true);
        context.facade.thisWeek.set(undefined);
        context.facade.review.set(null);
        const fixture = renderWeeklyPage();
        const element = getElement(fixture);
        expect(context.facade.initialize).toHaveBeenCalledExactlyOnceWith();
        expect(element.querySelector('[aria-busy="true"] [inert] .overview-loader')).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('[aria-busy="true"] [inert] .days-loader')).toBeInstanceOf(HTMLElement);
        const analysis = element.querySelector('fd-weekly-analysis');
        expect(analysis).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('[data-skeleton="overview"] fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('[data-skeleton="days"] fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('fd-weekly-overview')).toBeNull();
        expect(element.querySelector('fd-weekly-days')).toBeNull();
        expect(getButton(element, TOUR_HELP).disabled).toBe(true);

        context.facade.isLoading.set(false);
        context.facade.thisWeek.set(WEEK);
        context.facade.review.set(REVIEW);
        fixture.detectChanges();
        expect(element.querySelector('[data-skeleton="overview"]')).toBeNull();
        expect(element.querySelector('[data-skeleton="days"]')).toBeNull();
        expect(element.querySelector('[aria-busy="true"] fd-weekly-overview')).toBeNull();
        expect(element.querySelector('fd-weekly-overview')).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('fd-weekly-days')).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('fd-weekly-analysis')).toBe(analysis);
        expect(getButton(element, TOUR_HELP).disabled).toBe(false);
        expect(context.facade.initialize).toHaveBeenCalledTimes(1);
    });

    it('retains the report with a busy state while refreshing the selected week', () => {
        const fixture = renderWeeklyPage();
        const element = getElement(fixture);
        const overview = element.querySelector('fd-weekly-overview');
        const days = element.querySelector('fd-weekly-days');
        expect(overview).toBeInstanceOf(HTMLElement);
        expect(days).toBeInstanceOf(HTMLElement);
        context.facade.isRefreshing.set(true);
        fixture.detectChanges();
        expect(element.querySelector('[aria-busy="true"] fd-weekly-overview')).toBe(overview);
        expect(element.querySelector('[aria-busy="true"] fd-weekly-days')).toBe(days);
        expect(element.querySelector('.days-frame fd-ui-loader')).toBeNull();
        expect(element.querySelector('[data-skeleton="overview"]')).toBeNull();
        expect(element.querySelector('[data-skeleton="days"]')).toBeNull();
        context.facade.isRefreshing.set(false);
        fixture.detectChanges();
        expect(element.querySelector('[aria-busy="true"] fd-weekly-overview')).toBeNull();
        expect(element.querySelector('fd-weekly-overview')).toBe(overview);
        expect(element.querySelector('fd-weekly-days')).toBe(days);
    });

    it('shows a failed initial load, delegates retry and removes the error after recovery', () => {
        context.facade.review.set(null);
        context.facade.thisWeek.set(undefined);
        context.facade.hasDataError.set(true);
        const fixture = renderWeeklyPage();
        const element = getElement(fixture);
        const errorWrapper = element.querySelector('fd-error-state')?.parentElement;
        expect(errorWrapper?.hidden).toBe(false);
        expect(element.querySelector('fd-weekly-overview')).toBeNull();
        getButton(element, 'fd-error-state button').click();
        expect(context.facade.retryData).toHaveBeenCalledExactlyOnceWith();
        context.facade.thisWeek.set(WEEK);
        context.facade.hasDataError.set(false);
        context.facade.review.set(REVIEW);
        fixture.detectChanges();
        expect(element.querySelector('fd-error-state')).toBeNull();
        expect(element.querySelector('fd-weekly-overview')).not.toBeNull();
    });

    it('keeps the loaded report available alongside a refresh error', () => {
        context.facade.hasDataError.set(true);
        const element = getElement(renderWeeklyPage());
        expect(element.querySelector('fd-error-state')?.parentElement?.hidden).toBe(false);
        expect(element.querySelector('.metrics')).not.toBeNull();
        getButton(element, '.average button').click();
        expect(context.dialog.open).toHaveBeenCalledWith(WeeklyReviewDialogComponent, expect.anything());
    });
});

describe('WeeklyCheckInPageComponent review', () => {
    it.each([
        { logged: 3, last: 5, key: 'LESS_FEW' },
        { logged: 1, last: 6, key: 'LESS_MANY' },
        { logged: 2, last: 1, key: 'MORE_ONE' },
        { logged: 2, last: 0, key: 'NO_COMPARISON' },
        { logged: 2, last: undefined, key: 'NO_COMPARISON' },
    ])('uses $key for a completed week with $logged days after $last logged days', ({ logged, last, key }) => {
        context.facade.isSelectedWeekPast.set(true);
        context.facade.thisWeek.set({ ...WEEK, daysLogged: logged });
        context.facade.lastWeek.set(last === undefined ? undefined : { ...WEEK, daysLogged: last });
        TestBed.inject(TranslateService).use('ru');
        const element = getElement(renderWeeklyPage());
        expect(element.querySelector('fd-weekly-overview')?.textContent).toContain(`WEEKLY_CHECK_IN.PAGE.${key}`);
    });

    it('shows real coverage, five averages and no unearned goal progress', () => {
        const element = getElement(renderWeeklyPage());
        expect(element.querySelector('[data-days-logged]')?.getAttribute('data-days-logged')).toBe(String(WEEK.daysLogged));
        expect(element.querySelectorAll('.metric')).toHaveLength(METRIC_COUNT);
        expect(element.querySelector('.status .goal')).toBeNull();
        expect(element.querySelector(NEXT_GOAL)?.textContent).toContain('WEEKLY_CHECK_IN.PAGE.PROMPT');
        expect(element.querySelector(NEXT_GOAL)?.textContent).not.toContain('5 / 7');
    });
});

describe('Weekly nutrition calendar', () => {
    it('leaves a malformed date unlabelled and suppresses the detail instead of showing it under a different day', () => {
        const invalid = {
            date: calendarDate('not-a-day'),
            mealCount: 0,
            calories: 0,
            breakfastCalories: 0,
            lunchCalories: 0,
            dinnerCalories: 0,
            snackCalories: 0,
            otherCalories: 0,
        };
        const valid = { ...invalid, date: calendarDate('2026-03-17'), mealCount: 1, calories: 425, lunchCalories: 425 };
        context.facade.thisWeek.set({ ...WEEK, days: [invalid, valid] });
        const fixture = renderWeeklyPage();
        const root = getElement(fixture);
        expect(root.querySelector('fd-weekly-days .day')?.textContent).toContain('425');
        requiredItem(root.querySelectorAll<HTMLButtonElement>('fd-ui-trend-chart button'), 0).click();
        fixture.detectChanges();
        expect(root.querySelector('fd-weekly-days .day')).toBeNull();
        expect(root.querySelector('fd-weekly-days')?.textContent).toContain('WEEKLY_CHECK_IN.PAGE.NO_CHART');
    });
});

describe('Weekly nutrition details', () => {
    it('keeps empty metrics distinct from recorded zeros', () => {
        context.facade.thisWeek.set({ ...WEEK, daysLogged: 0, totalHydrationMl: 0 });
        const fixture = renderWeeklyPage();
        const element = getElement(fixture);
        expect(element.querySelector('h2[data-days-logged]')?.textContent).toContain('WEEKLY_CHECK_IN.PAGE.EMPTY');
        expect(element.querySelector('.metrics')).toBeNull();
        expect(element.querySelector('.eyebrow button')).not.toBeNull();
        expect(element.querySelector('fd-ui-trend-chart')).toBeNull();
        const link = element.querySelector<HTMLAnchorElement>('fd-weekly-days a');
        expect(link?.getAttribute('href')).toBe('/meals?dateFrom=2026-03-16&dateTo=2026-03-16');
        context.facade.today.set(new Date('2026-03-28T00:00:00'));
        context.facade.thisWeek.set({ ...WEEK, daysLogged: 0 });
        fixture.detectChanges();
        expect(element.querySelectorAll('.metric')).toHaveLength(1);
        expect(element.querySelector('.metric[data-kind="WATER"] strong')?.textContent).toContain('2');
        expect(link?.getAttribute('href')).toBe('/meals?dateFrom=2026-03-16&dateTo=2026-03-22');
        context.facade.thisWeek.set({ ...WEEK, avgDailyCalories: 0 });
        fixture.detectChanges();
        expect(element.querySelector('.metric strong')?.textContent).toContain('0');
        expect(element.querySelector('fd-weekly-days a')).toBeNull();
        expect(element.querySelector('fd-weekly-days')?.textContent).toContain('WEEKLY_CHECK_IN.PAGE.NO_CHART');
    });
    it('selects the newest logged day, distinguishes missing meals and preserves a day selection on refresh', () => {
        const empty = {
            date: calendarDate('2026-03-16'),
            mealCount: 0,
            calories: 0,
            breakfastCalories: 0,
            lunchCalories: 0,
            dinnerCalories: 0,
            snackCalories: 0,
            otherCalories: 0,
        };
        const days = [
            empty,
            { ...empty, date: calendarDate('2026-03-17'), mealCount: 1, calories: 425, lunchCalories: 425 },
            { ...empty, date: calendarDate('2026-03-18') },
        ];
        context.facade.today.set(new Date('2026-03-17T00:00:00'));
        context.facade.thisWeek.set({ ...WEEK, days });
        const fixture = renderWeeklyPage();
        const page = getElement(fixture);
        const day = (): string | undefined => page.querySelector('fd-weekly-days .day')?.textContent;
        expect(day()).toContain('MEAL_TYPES.LUNCH');
        expect(day()).toContain('425');
        const columns = page.querySelectorAll<HTMLButtonElement>('fd-ui-trend-chart button');
        expect(columns).toHaveLength(days.length);
        columns.item(0).click();
        fixture.detectChanges();
        expect(day()).toContain('WEEKLY_CHECK_IN.PAGE.NO_DAY');
        context.facade.thisWeek.set({ ...WEEK, days: [...days] });
        fixture.detectChanges();
        expect(day()).toContain('WEEKLY_CHECK_IN.PAGE.NO_DAY');
        columns.item(days.length - 1).click();
        fixture.detectChanges();
        expect(day()).toContain('WEEKLY_CHECK_IN.PAGE.FUTURE');
    });
    it('passes all insights and the selected goal to the details dialog', () => {
        const selected = { ...GOAL, weekStart: CURRENT_WEEK_START };
        context.facade.weeklyGoal.set(GOAL);
        context.facade.selectedWeekGoal.set(selected);
        const element = getElement(renderWeeklyPage());
        getButton(element, '.average button').click();
        expect(context.dialog.open.mock.calls[0]?.[1]).toMatchObject({ data: { review: REVIEW, week: WEEK, goal: selected } });
    });
    it('does not open a stale report when the week becomes unavailable', () => {
        const element = getElement(renderWeeklyPage());
        context.facade.thisWeek.set(undefined);
        getButton(element, '.average button').click();
        expect(context.dialog.open).not.toHaveBeenCalled();
    });
});

describe('WeeklyCheckInPageComponent week selection and display', () => {
    it('advances an automatic selection on Monday and preserves a week chosen with the picker', () => {
        TestBed.overrideProvider(ActivatedRoute, { useValue: { queryParamMap: of(convertToParamMap({})) } });
        const fixture = renderWeeklyPage();
        expect(context.facade.selectedWeek()).toEqual(new Date('2026-03-09T00:00:00'));

        context.facade.currentWeekStart.set(new Date('2026-03-23T00:00:00'));
        fixture.detectChanges();
        expect(context.facade.selectedWeek()).toEqual(new Date('2026-03-16T00:00:00'));

        getButton(getElement(fixture), 'button[aria-label="WEEKLY_CHECK_IN.WEEK_PICKER.PREVIOUS"]').click();
        context.facade.currentWeekStart.set(new Date('2026-03-30T00:00:00'));
        fixture.detectChanges();
        expect(context.facade.selectedWeek()).toEqual(new Date('2026-03-09T00:00:00'));
    });

    it('keeps a reminder week pinned on the next Monday', () => {
        const fixture = renderWeeklyPage();
        context.facade.currentWeekStart.set(new Date('2026-03-30T00:00:00'));
        fixture.detectChanges();
        expect(context.facade.selectedWeek()).toEqual(new Date('2026-03-16T00:00:00'));
    });

    it('forwards the real week picker previous and next selections to facade state', () => {
        const fixture = renderWeeklyPage();
        const element = getElement(fixture);
        getButton(element, 'button[aria-label="WEEKLY_CHECK_IN.WEEK_PICKER.PREVIOUS"]').click();
        fixture.detectChanges();
        expect(context.facade.selectedWeek()).toEqual(new Date('2026-03-09T00:00:00'));
        getButton(element, 'button[aria-label="WEEKLY_CHECK_IN.WEEK_PICKER.NEXT"]').click();
        fixture.detectChanges();
        expect(context.facade.selectedWeek()).toEqual(new Date('2026-03-16T00:00:00'));
        expect(context.facade.initialize).toHaveBeenCalledTimes(1);
    });

    it('keeps the picker value and locale synchronized with page state', () => {
        const fixture = renderWeeklyPage();
        const picker = fixture.debugElement.query(By.directive(FdUiWeekPickerComponent)).componentInstance as FdUiWeekPickerComponent;
        const selectedWeek = new Date('2026-02-23T00:00:00');
        context.facade.selectedWeek.set(selectedWeek);
        TestBed.inject(TranslateService).use('ru');
        fixture.detectChanges();
        expect(picker.value()).toEqual(selectedWeek);
        expect(picker.locale()).toBe('ru');
        expect(picker.max()).toBeInstanceOf(Date);
    });

    it('does not advance beyond the current local week', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-03-16T12:00:00'));
        try {
            const selectedWeek = new Date('2026-03-16T00:00:00');
            const selectedTimestamp = selectedWeek.getTime();
            context.facade.selectedWeek.set(selectedWeek);
            const fixture = renderWeeklyPage();
            const element = getElement(fixture);
            const next = getButton(element, 'button[aria-label="WEEKLY_CHECK_IN.WEEK_PICKER.NEXT"]');
            const picker = fixture.debugElement.query(By.directive(FdUiWeekPickerComponent)).componentInstance as FdUiWeekPickerComponent;
            expect(picker.max()).toEqual(new Date('2026-03-16T12:00:00'));
            expect(next.disabled).toBe(true);
            next.click();
            fixture.detectChanges();
            expect(context.facade.selectedWeek().getTime()).toBe(selectedTimestamp);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('WeeklyCheckInPageComponent tour', () => {
    it('ignores a help click after loading starts while the old button is still visible', () => {
        const fixture = renderWeeklyPage();
        const help = getButton(getElement(fixture), TOUR_HELP);
        expect(help.disabled).toBe(false);

        context.facade.isLoading.set(true);
        help.click();

        expect(context.tour.start).not.toHaveBeenCalled();
    });

    it('starts the localized page tour from the rendered help action', () => {
        const element = getElement(renderWeeklyPage());
        getButton(element, TOUR_HELP).click();
        expect(context.tour.start).toHaveBeenCalledTimes(1);
        const [definition, options] = requiredItem(context.tour.start.mock.calls, 0);
        expect(definition.id).toBe('weekly-check-in');
        expect(definition.steps.map(step => step.title)).toContain('WEEKLY_CHECK_IN.TOUR.TRENDS_TITLE');
        expect(definition.steps.map(step => step.id)).toEqual(expect.arrayContaining(['trends', 'suggestions']));
        for (const step of definition.steps) {
            expect(element.querySelectorAll(step.target)).toHaveLength(1);
        }
        expect(options).toEqual({ force: true });
    });
});

describe('WeeklyCheckInPageComponent goal dialogs', () => {
    it.each([
        { selector: CURRENT_GOAL, weekStart: CURRENT_WEEK_START, titleKey: 'WEEKLY_CHECK_IN.PAGE.DATED_GOAL' },
        { selector: NEXT_GOAL, weekStart: NEXT_WEEK_START, titleKey: 'WEEKLY_CHECK_IN.PAGE.DATED_GOAL' },
    ])('creates a goal for $weekStart through the corresponding action', ({ selector, weekStart, titleKey }) => {
        const element = getElement(renderWeeklyPage());
        getButton(element, `${selector} button`).click();
        expect(context.dialog.open.mock.calls[0]?.[0]).toBe(WeeklyGoalDialogComponent);
        expect(context.dialog.open.mock.calls[0]?.[1]?.preset).toBe('form');
        expect(getGoalDialogData(context.dialog).period).toBeTruthy();
        expect(getGoalDialogData(context.dialog)).toMatchObject({
            weekStart,
            titleKey,
            goal: null,

            timeZoneId: 'Europe/Berlin',
            suggestedDays: REVIEW.focusTarget,
        });
    });

    it.each([CURRENT_GOAL, NEXT_GOAL])('edits the existing goal in %s', selector => {
        const currentGoal = { ...GOAL, id: 'current-goal', weekStart: CURRENT_WEEK_START, targetDays: 3 };
        context.facade.selectedWeekGoal.set(currentGoal);
        context.facade.weeklyGoal.set(GOAL);
        const element = getElement(renderWeeklyPage());
        expect(getButton(element, `${selector} button`).textContent).toContain('WEEKLY_CHECK_IN.GOAL.EDIT');
        getButton(element, `${selector} button`).click();
        expect(getGoalDialogData(context.dialog).goal).toEqual(selector === CURRENT_GOAL ? currentGoal : GOAL);
        expect(element.querySelector(CURRENT_GOAL)?.textContent).toContain('2 / 3');
        expect(element.querySelector(NEXT_GOAL)?.textContent).toContain('2 / 5');
    });

    it('forwards one save for the requested goal week', async () => {
        const element = getElement(renderWeeklyPage());
        getButton(element, `${NEXT_GOAL} button`).click();
        const payload: UpsertWeeklyGoalPayload = {
            weekStart: NEXT_WEEK_START,
            targetDays: 7,
            reminderEnabled: true,
            reminderTime: '20:30',
            timeZoneOffsetMinutes: 240,
        };
        await expect(getGoalDialogData(context.dialog).saveGoalAsync(payload)).resolves.toEqual(GOAL);
        expect(context.facade.saveGoalAsync).toHaveBeenCalledExactlyOnceWith(payload);
    });

    it('returns save failures to the dialog', async () => {
        const failure = new Error('Goal save failed');
        context.facade.saveGoalAsync.mockRejectedValueOnce(failure);
        const element = getElement(renderWeeklyPage());
        getButton(element, `${CURRENT_GOAL} button`).click();
        const payload: UpsertWeeklyGoalPayload = {
            weekStart: CURRENT_WEEK_START,
            targetDays: 5,
            reminderEnabled: false,
            reminderTime: null,
            timeZoneOffsetMinutes: null,
        };
        await expect(getGoalDialogData(context.dialog).saveGoalAsync(payload)).rejects.toBe(failure);
    });
});

describe('WeeklyCheckInPageComponent independent goal errors', () => {
    it.each([
        { selector: CURRENT_GOAL, error: 'hasSelectedWeekGoalError', retry: 'retrySelectedWeekGoal' },
        { selector: NEXT_GOAL, error: 'hasGoalError', retry: 'retryNextWeekGoal' },
    ] as const)('retries only the failed goal in $selector', ({ selector, error, retry }) => {
        context.facade[error].set(true);
        const fixture = renderWeeklyPage();
        const element = getElement(fixture);
        expect(element.querySelector(selector)?.textContent).toContain('WEEKLY_CHECK_IN.PAGE.RETRY_GOAL');
        expect(element.querySelector('fd-weekly-overview')).not.toBeNull();
        getButton(element, `${selector} button`).click();
        expect(context.facade[retry]).toHaveBeenCalledExactlyOnceWith();
        expect(context.facade.retryData).not.toHaveBeenCalled();
        const otherRetry = retry === 'retryNextWeekGoal' ? 'retrySelectedWeekGoal' : 'retryNextWeekGoal';
        expect(context.facade[otherRetry]).not.toHaveBeenCalled();
        context.facade[error].set(false);
        fixture.detectChanges();
        expect(element.querySelector(`${selector} fd-error-state`)).toBeNull();
        expect(element.querySelector(selector)?.textContent).not.toContain('WEEKLY_CHECK_IN.PAGE.RETRY_GOAL');
    });

    it('reserves the next goal until the first result and keeps its prompt when refreshing a null result', () => {
        context.facade.hasGoalResult.set(false);
        context.facade.isGoalLoading.set(true);
        const fixture = renderWeeklyPage();
        const host = getElement(fixture);
        expect(host.querySelector('fd-weekly-goal-content [inert] fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('fd-weekly-goal-content button')).toBeNull();
        context.facade.hasGoalResult.set(true);
        context.facade.isGoalLoading.set(false);
        fixture.detectChanges();
        const button = getButton(host, 'fd-weekly-goal-content button');
        context.facade.isGoalLoading.set(true);
        fixture.detectChanges();
        expect(host.querySelector('fd-weekly-goal-content [aria-busy="true"] button')).toBe(button);
        expect(button.disabled).toBe(true);
        expect(host.querySelector(NEXT_GOAL)?.textContent).toContain('WEEKLY_CHECK_IN.PAGE.PROMPT');
    });

    it.each([
        { selector: CURRENT_GOAL, loading: 'isSelectedWeekGoalLoading' },
        { selector: NEXT_GOAL, loading: 'isGoalLoading' },
    ] as const)('blocks opening a goal while $loading', ({ selector, loading }) => {
        context.facade[loading].set(true);
        const fixture = renderWeeklyPage();
        const element = getElement(fixture);
        const button = getButton(element, `${selector} button`);
        expect(button.disabled).toBe(true);
        button.click();
        expect(context.dialog.open).not.toHaveBeenCalled();
        context.facade[loading].set(false);
        fixture.detectChanges();
        button.click();
        expect(context.dialog.open).toHaveBeenCalledOnce();
    });
});

describe('WeeklyCheckInPageComponent closed goal periods', () => {
    it('keeps the counts until the goal is reached and then shows the completion badge', () => {
        context.facade.selectedWeekGoal.set(GOAL);
        const fixture = renderWeeklyPage();
        const element = getElement(fixture);
        expect(element.querySelector('.status .goal')?.textContent).toContain('2 / 5');
        context.facade.selectedWeekGoal.set({ ...GOAL, progressDays: 5, isCompleted: true });
        fixture.detectChanges();
        expect(element.querySelector('.status .goal.complete')?.textContent).toContain('WEEKLY_CHECK_IN.PAGE.GOAL_COMPLETE');
    });

    it('offers only the following open goal and keeps the completion badge for an exceeded target', () => {
        context.facade.isSelectedWeekPast.set(true);
        context.facade.selectedWeekGoal.set({ ...GOAL, targetDays: 3, progressDays: 5, isCompleted: true });
        const fixture = renderWeeklyPage();
        const element = getElement(fixture);
        expect(element.querySelector(CURRENT_GOAL)?.textContent).toContain('WEEKLY_CHECK_IN.PAGE.GOAL_COMPLETE');
        expect(element.querySelector(CURRENT_GOAL)?.textContent).not.toContain('5 / 3');
        expect(element.querySelector(`${CURRENT_GOAL} button`)).toBeNull();
        expect(element.querySelector(`${NEXT_GOAL} button`)).not.toBeNull();
        context.facade.isGoalPeriodClosed.set(true);
        fixture.detectChanges();
        expect(element.querySelector(NEXT_GOAL)).toBeNull();
        expect(element.querySelector(CURRENT_GOAL)?.textContent).toContain('WEEKLY_CHECK_IN.PAGE.GOAL_COMPLETE');
    });
});

describe('Report week and analysis precedence', () => {
    it.each([
        ['2025-01-06', '2025-01-06'],
        ['2025-01-07', '2026-03-09'],
        ['2099-01-05', '2026-03-09'],
    ])('checks the requested week %s before loading', (weekStart, expected) => {
        const queryParamMap = convertToParamMap({ weekStart });
        TestBed.configureTestingModule({
            providers: [{ provide: ActivatedRoute, useValue: { snapshot: { queryParamMap }, queryParamMap: of(queryParamMap) } }],
        });
        const fixture = renderWeeklyPage();
        const page = fixture.componentInstance;
        expect(context.facade.selectedWeek()).toEqual(new Date(`${expected}T00:00:00`));
        page['selectStart'](calendarDate('invalid'));
        expect(context.facade.selectedWeek()).toEqual(new Date(`${expected}T00:00:00`));
        page['selectStart'](calendarDate('2025-02-03'));
        expect(context.facade.selectedWeek()).toEqual(new Date('2025-02-03T00:00:00'));
    });

    it('preserves protein observations in the summary even with a ready AI report', () => {
        const fixture = renderWeeklyPage();
        const vm = fixture.debugElement.injector.get(WeeklyAnalysisFacade);
        const period = {
            id: 'ready',
            status: 'ready',
            startUtc: '2026-03-16T00:00:00Z',
            endUtc: '2026-03-23T00:00:00Z',
            localStart: '2026-03-16',
            localEnd: '2026-03-23',
            timeZoneId: 'UTC',
            trial: false,
            viewed: true,
        };
        context.facade.isSelectedWeekPast.set(true);
        vm.history.set(analysisHistoryFromSdk({ selected: period, weeks: [period] }));
        vm.details.set(
            analysisReportFromSdk({
                period,
                loggedDays: 5,
                comparableDays: 5,
                diaryChanged: false,
                limited: false,
                strengths: [],
                observations: [],
                recommendations: [],
                comparisons: [],
            }),
        );
        context.facade.review.set({
            ...REVIEW,
            insights: REVIEW.insights.map(item => ({ ...item, key: item.key === 'first' ? 'protein' : item.key })),
        });

        fixture.detectChanges();
        getButton(getElement(fixture), '.average button').click();
        expect(context.dialog.open.mock.calls[0]?.[0]).toBe(WeeklyReviewDialogComponent);
        expect(context.dialog.open.mock.calls[0]?.[1]).toMatchObject({ data: { review: context.facade.review() } });
    });
});
