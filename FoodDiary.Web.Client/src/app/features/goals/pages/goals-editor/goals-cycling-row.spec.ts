import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FdUiTrendChartComponent } from 'fd-ui-kit';
import { beforeEach, describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { DayCalorieKey } from '../../../../shared/models/goals.data';
import { GoalsCyclingDayComponent } from './goals-cycling-day';
import { GoalsCyclingRowComponent } from './goals-cycling-row';

const BASE_CALORIES = 2200;
const CHANGED_WEDNESDAY_CALORIES = 2600;
const EXPECTED_TOTAL = 15_800;
const EXPECTED_AVERAGE = 2257;
const DAYS_PER_WEEK = 7;
const INCREMENT = 50;
const SUNDAY_INDEX = 6;

beforeEach(async () => {
    await TestBed.configureTestingModule({
        imports: [GoalsCyclingRowComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();
});

describe('GoalsCyclingRowComponent', () => {
    it('renders seven editable days and calculated weekly totals when enabled', () => {
        const fixture = createComponent(createDayCalories(CHANGED_WEDNESDAY_CALORIES));
        const compactText = (fixture.nativeElement as HTMLElement).textContent.replaceAll(/[,\s]/g, '');

        expect(fixture.debugElement.queryAll(By.directive(GoalsCyclingDayComponent))).toHaveLength(DAYS_PER_WEEK);
        expect(compactText).toContain(EXPECTED_TOTAL.toString());
        expect(compactText).toContain(EXPECTED_AVERAGE.toString());
    });

    it('opens and closes the weekly editor through the visible switch without changing configured day values', () => {
        const fixture = createComponent(createDayCalories(CHANGED_WEDNESDAY_CALORIES));
        fixture.componentRef.setInput('enabled', false);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const toggle = requiredButton(element, 'button[role="switch"]');
        const changes: boolean[] = [];
        fixture.componentInstance.enabled.subscribe(value => changes.push(value));

        expect(toggle.getAttribute('aria-checked')).toBe('false');
        expect(element.querySelector('fd-goals-cycling-day')).toBeNull();
        toggle.click();
        fixture.detectChanges();

        expect(toggle.getAttribute('aria-checked')).toBe('true');
        expect(element.querySelectorAll('fd-goals-cycling-day')).toHaveLength(DAYS_PER_WEEK);
        expect(element.querySelector<HTMLInputElement>('#goals-editor-cycling-wednesdayCalories')?.value).toBe(
            String(CHANGED_WEDNESDAY_CALORIES),
        );
        toggle.click();
        fixture.detectChanges();

        expect(toggle.getAttribute('aria-checked')).toBe('false');
        expect(element.querySelector('fd-goals-cycling-day')).toBeNull();
        expect(changes).toEqual([true, false]);
        expect(fixture.componentInstance.dayCalories().wednesdayCalories).toBe(CHANGED_WEDNESDAY_CALORIES);
    });

    it('emits the base target for every day when reset is selected', () => {
        const fixture = createComponent(createDayCalories(CHANGED_WEDNESDAY_CALORIES));
        const changes: Array<{ key: DayCalorieKey; value: number | null }> = [];
        fixture.componentInstance.dayCaloriesChange.subscribe(change => changes.push(change));

        requiredButton(fixture.nativeElement as HTMLElement, 'button[aria-label="GOALS_PAGE.WEEK.RESET"]').click();

        expect(changes).toHaveLength(DAYS_PER_WEEK);
        expect(changes.every(change => change.value === BASE_CALORIES)).toBe(true);
    });

    it('places the average exactly at the bar height when all days share the same goal', () => {
        const fixture = createComponent(createDayCalories(BASE_CALORIES));
        const chart = requiredItem(fixture.debugElement.queryAll(By.directive(FdUiTrendChartComponent)), 0)
            .componentInstance as FdUiTrendChartComponent;

        expect(chart.referenceValue()).toBe(BASE_CALORIES);
        expect(chart.categories()).toHaveLength(DAYS_PER_WEEK);
        expect(chart.categories().every(day => day.values[0]?.value === BASE_CALORIES)).toBe(true);
    });
});

describe('GoalsCyclingRowComponent day selection', () => {
    it('opens today and edits the selected day by 50 kcal, including a zero day', () => {
        const fixture = createComponent({ ...createDayCalories(CHANGED_WEDNESDAY_CALORIES), sundayCalories: 0 });
        const host = fixture.nativeElement as HTMLElement;
        const bars = Array.from(host.querySelectorAll<HTMLButtonElement>('fd-ui-trend-chart button'));
        const changes: Array<{ key: DayCalorieKey; value: number | null }> = [];
        fixture.componentInstance.dayCaloriesChange.subscribe(change => changes.push(change));
        expect(bars).toHaveLength(DAYS_PER_WEEK);
        expect(host.querySelectorAll('fd-goals-cycling-day:not([hidden])')).toHaveLength(1);
        expect(host.querySelector('fd-goals-cycling-day:not([hidden]) input')?.id).toBe('goals-editor-cycling-wednesdayCalories');
        requiredButton(host, 'button[aria-label="GOALS_PAGE.WEEK.DECREASE"]').click();
        const sunday = requiredItem(bars, SUNDAY_INDEX);
        sunday.click();
        fixture.detectChanges();
        expect(sunday.getAttribute('aria-pressed')).toBe('true');
        expect(host.querySelector('fd-goals-cycling-day:not([hidden]) input')?.id).toBe('goals-editor-cycling-sundayCalories');
        expect(requiredButton(host, 'button[aria-label="GOALS_PAGE.WEEK.DECREASE"]').disabled).toBe(true);
        requiredButton(host, 'button[aria-label="GOALS_PAGE.WEEK.INCREASE"]').click();
        expect(changes).toEqual([
            { key: 'wednesdayCalories', value: CHANGED_WEDNESDAY_CALORIES - INCREMENT },
            { key: 'sundayCalories', value: INCREMENT },
        ]);
    });

    it('copies the selected weekend goal only to weekdays', () => {
        const fixture = createComponent({ ...createDayCalories(BASE_CALORIES), sundayCalories: 0 });
        const host = fixture.nativeElement as HTMLElement;
        const changes: Array<{ key: DayCalorieKey; value: number | null }> = [];
        fixture.componentInstance.dayCaloriesChange.subscribe(change => changes.push(change));
        requiredButton(host, 'fd-ui-trend-chart button:last-child').click();
        fixture.detectChanges();
        requiredButton(host, '.goals-editor-cycling__actions fd-ui-button:first-child button').click();
        expect(changes).toEqual([
            { key: 'mondayCalories', value: 0 },
            { key: 'tuesdayCalories', value: 0 },
            { key: 'wednesdayCalories', value: 0 },
            { key: 'thursdayCalories', value: 0 },
            { key: 'fridayCalories', value: 0 },
        ]);
    });

    it('retains invalid day feedback across selection and prevents copying an incomplete target', () => {
        const fixture = createComponent(createDayCalories(BASE_CALORIES));
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('incompleteNumbers', new Set(['wednesdayCalories']));
        fixture.detectChanges();
        expect(requiredButton(host, '.goals-editor-cycling__actions fd-ui-button:first-child button').disabled).toBe(true);
        expect(host.querySelector('.week-average')).toBeNull();
        requiredButton(host, 'fd-ui-trend-chart button:last-child').click();
        fixture.detectChanges();
        expect(host.querySelector('#goals-editor-cycling-error')?.textContent).toContain('Wednesday');
        expect(host.querySelector('#goals-editor-cycling-wednesdayCalories')?.getAttribute('aria-invalid')).toBe('true');
    });

    it.each([
        { entered: '-1', initial: 0, expected: 0 },
        { entered: '1.4', initial: 1, expected: 1 },
    ])('shows the saved calorie value after entering $entered', ({ entered, initial, expected }) => {
        const fixture = createComponent(createDayCalories(initial));
        const changes: Array<{ key: DayCalorieKey; value: number | null }> = [];
        fixture.componentInstance.dayCaloriesChange.subscribe(change => changes.push(change));
        const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#goals-editor-cycling-wednesdayCalories');
        expect(input).not.toBeNull();
        if (input === null) {
            throw new Error('Wednesday input is missing');
        }
        input.value = entered;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        expect(changes).toEqual([{ key: 'wednesdayCalories', value: expected }]);
        expect(input.value).toBe(String(expected));
        expect(input.validity.valid).toBe(true);
    });
});

function createComponent(dayCalories: Record<DayCalorieKey, number>): ComponentFixture<GoalsCyclingRowComponent> {
    const fixture = TestBed.createComponent(GoalsCyclingRowComponent);
    fixture.componentRef.setInput('enabled', true);
    fixture.componentRef.setInput('todayKey', 'wednesdayCalories');
    fixture.componentRef.setInput('baseCalories', BASE_CALORIES);
    fixture.componentRef.setInput('dayCalories', dayCalories);
    fixture.componentRef.setInput('incompleteNumbers', new Set());
    fixture.detectChanges();
    return fixture;
}

function requiredButton(host: HTMLElement, selector: string): HTMLButtonElement {
    const button = host.querySelector(selector);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Missing button ${selector}`);
    }
    return button;
}

function createDayCalories(wednesdayCalories: number): Record<DayCalorieKey, number> {
    return {
        mondayCalories: BASE_CALORIES,
        tuesdayCalories: BASE_CALORIES,
        wednesdayCalories,
        thursdayCalories: BASE_CALORIES,
        fridayCalories: BASE_CALORIES,
        saturdayCalories: BASE_CALORIES,
        sundayCalories: BASE_CALORIES,
    };
}
