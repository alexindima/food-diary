import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FdUiTrendChartComponent } from 'fd-ui-kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { DayCalorieKey } from '../../../../shared/models/goals.data';
import { GoalsCyclingDayComponent } from './goals-cycling-day';
import { GoalsCyclingRowComponent } from './goals-cycling-row';
import type { GoalsMacroDraft } from './goals-editor.models';

const BASE_CALORIES = 2200;
const CHANGED_WEDNESDAY_CALORIES = 2600;
const EXPECTED_TOTAL = 15_800;
const EXPECTED_AVERAGE = 2257;
const DAYS_PER_WEEK = 7;
const INCREMENT = 50;
const SUNDAY_INDEX = 6;
const MACROS: GoalsMacroDraft[] = [
    { key: 'protein', labelKey: 'GOALS_PAGE.MACROS.PROTEIN', value: 125, icon: 'fitness_center', accent: 'teal', unit: 'g', percent: 25 },
    { key: 'fats', labelKey: 'GOALS_PAGE.MACROS.FATS', value: 66.67, icon: 'water_drop', accent: 'orange', unit: 'g', percent: 30 },
    { key: 'carbs', labelKey: 'GOALS_PAGE.MACROS.CARBS', value: 225, icon: 'grass', accent: 'blue', unit: 'g', percent: 45 },
    { key: 'fiber', labelKey: 'GOALS_PAGE.MACROS.FIBER', value: 30, icon: 'spa', accent: 'pink', unit: 'g', percent: 0 },
];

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
        expect(element.querySelector('.week-heading__reset')).toBeNull();
        expect(element.querySelector('.week-link')).toBeNull();
        expect(changes).toEqual([true, false]);
        expect(fixture.componentInstance.dayCalories().wednesdayCalories).toBe(CHANGED_WEDNESDAY_CALORIES);
    });

    it('emits one reset command for the whole week', () => {
        const fixture = createComponent(createDayCalories(CHANGED_WEDNESDAY_CALORIES));
        const changes: string[] = [];
        fixture.componentInstance.bulkChange.subscribe(action => changes.push(action));

        requiredButton(fixture.nativeElement as HTMLElement, '.week-heading button[aria-label="GOALS_PAGE.EDITOR.RESET_DAYS"]').click();

        expect(changes).toEqual(['reset']);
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

describe('GoalsCyclingRowComponent selected day macros', () => {
    it('shows the three labeled energy macros in grams and removes them when the plan closes', () => {
        const fixture = createComponent(createDayCalories(BASE_CALORIES));
        const host = fixture.nativeElement as HTMLElement;
        const macros = host.querySelectorAll('.day-panel__macros [data-key]');
        const keys = ['protein', 'fats', 'carbs'];
        expect(macros).toHaveLength(keys.length);
        expect([...macros].map(item => item.getAttribute('data-key'))).toEqual(keys);
        expect([...macros].map(item => item.querySelector('strong')?.textContent)).toEqual(['125', '66.67', '225']);
        for (const item of macros) {
            expect(item.textContent).toContain(`GOALS_PAGE.MACROS.${item.getAttribute('data-key')?.toUpperCase()}`);
            expect(item.querySelector('small')?.textContent).toContain('GENERAL.UNITS.G');
        }
        fixture.componentRef.setInput('enabled', false);
        fixture.detectChanges();
        expect(host.querySelector('.day-panel__macros')).toBeNull();
    });

    it('keeps fixed grams visible but suppresses stale calculated amounts for an incomplete selected day', () => {
        const fixture = createComponent(createDayCalories(BASE_CALORIES));
        const host = fixture.nativeElement as HTMLElement;
        const amounts = (): string[] => [...host.querySelectorAll('.day-panel__macros strong')].map(node => node.textContent);
        fixture.componentRef.setInput('incompleteNumbers', new Set(['wednesdayCalories']));
        fixture.detectChanges();
        expect(amounts()).toEqual(['125', '66.67', '225']);
        fixture.componentRef.setInput('scaleMacros', true);
        fixture.detectChanges();
        expect(amounts()).toEqual(['—', '—', '—']);
        fixture.componentRef.setInput('selectedKey', 'mondayCalories');
        fixture.detectChanges();
        expect(amounts()).toEqual(['125', '66.67', '225']);
    });
});

describe('GoalsCyclingRowComponent weekly macro settings', () => {
    it('keeps the scaling choice independent from the weekly plan and updates its explanation', () => {
        const fixture = createComponent(createDayCalories(BASE_CALORIES));
        const host = fixture.nativeElement as HTMLElement;
        const changes: boolean[] = [];
        fixture.componentInstance.scaleMacros.subscribe(value => changes.push(value));
        fixture.componentRef.setInput('scaleMacros', true);
        fixture.detectChanges();
        const toggle = requiredButton(host, '.week-link button[role="switch"]');
        expect(toggle.getAttribute('aria-label')).toBe('GOALS_PAGE.BALANCE.SCALE_MACROS');
        expect(toggle.getAttribute('aria-checked')).toBe('true');
        expect(host.textContent).toContain('GOALS_PAGE.BALANCE.SCALE_ON_HINT');

        toggle.click();
        fixture.detectChanges();

        expect(changes).toEqual([false]);
        expect(toggle.getAttribute('aria-checked')).toBe('false');
        expect(host.textContent).toContain('GOALS_PAGE.BALANCE.SCALE_OFF_HINT');
        expect(fixture.componentInstance.enabled()).toBe(true);
    });

    it('explains missing macros and keeps the base editor accessible', () => {
        const fixture = createComponent(createDayCalories(BASE_CALORIES));
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('cannotScale', true);
        fixture.componentRef.setInput('baseCalories', BASE_CALORIES);
        fixture.detectChanges();
        const toggle = requiredButton(host, '.week-link button[role="switch"]');
        expect(toggle.disabled).toBe(true);
        expect(toggle.getAttribute('aria-label')).toContain('GOALS_PAGE.BALANCE.SCALE_NEEDS_MACROS');
        expect(host.textContent).toContain('GOALS_PAGE.BALANCE.SCALE_NEEDS_MACROS');
        const base = requiredButton(host, '.week-link fd-ui-button button');
        expect(base.textContent).toContain('GOALS_PAGE.BALANCE.BASE_LINK');
        expect(base.textContent.replaceAll(/[,\s]/g, '')).toContain(BASE_CALORIES.toString());
        const changes: boolean[] = [];
        fixture.componentInstance.toggleBase.subscribe(() => changes.push(fixture.componentInstance.editingBase()));
        base.click();
        fixture.componentRef.setInput('editingBase', true);
        fixture.componentRef.setInput('invalidBase', true);
        fixture.detectChanges();
        expect(base.textContent).toContain('GOALS_PAGE.BALANCE.RETURN_TO_PLAN');
        expect(base.disabled).toBe(true);
        fixture.componentRef.setInput('invalidBase', false);
        fixture.detectChanges();
        base.click();
        expect(changes).toEqual([false, true]);
    });
});

describe('GoalsCyclingRowComponent day selection', () => {
    it('keeps the current day if the chart sends an out-of-range index', () => {
        const row = createComponent(createDayCalories(BASE_CALORIES)).componentInstance;
        const selected = row.selectedKey();
        const activated = vi.fn();
        row.dayActivated.subscribe(activated);
        row['selectDay'](DAYS_PER_WEEK);
        expect(row.selectedKey()).toBe(selected);
        expect(activated).not.toHaveBeenCalled();
    });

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

    it('uses the parent selection and leaves base editing even when the same day is selected again', () => {
        const fixture = createComponent(createDayCalories(BASE_CALORIES));
        const host = fixture.nativeElement as HTMLElement;
        const activated: DayCalorieKey[] = [];
        fixture.componentInstance.dayActivated.subscribe(() => activated.push(fixture.componentInstance.selectedKey()));
        fixture.componentRef.setInput('selectedKey', 'sundayCalories');
        fixture.detectChanges();
        const sunday = requiredButton(host, 'fd-ui-trend-chart button:last-child');
        expect(sunday.getAttribute('aria-pressed')).toBe('true');
        sunday.click();
        expect(activated).toEqual(['sundayCalories']);
    });

    it.each([
        { index: 4, key: 'fridayCalories', label: 'GOALS_PAGE.EDITOR.REPEAT_WEEKDAYS' },
        { index: 5, key: 'saturdayCalories', label: 'GOALS_PAGE.EDITOR.REPEAT_WEEKEND' },
        { index: SUNDAY_INDEX, key: 'sundayCalories', label: 'GOALS_PAGE.EDITOR.REPEAT_WEEKEND' },
    ])('labels the copy group and emits one command for $key', ({ index, key, label }) => {
        const fixture = createComponent({ ...createDayCalories(BASE_CALORIES), sundayCalories: 0 });
        const host = fixture.nativeElement as HTMLElement;
        const changes: string[] = [];
        fixture.componentInstance.bulkChange.subscribe(action => changes.push(action));
        const bars = Array.from(host.querySelectorAll<HTMLButtonElement>('fd-ui-trend-chart button'));
        requiredItem(bars, index).click();
        fixture.detectChanges();
        const copy = requiredButton(host, '.day-panel__copy button');
        expect(copy.textContent).toContain(label);
        copy.click();
        expect(fixture.componentInstance.selectedKey()).toBe(key);
        expect(changes).toEqual(['copy']);
    });
});

describe('GoalsCyclingRowComponent day validation', () => {
    it('retains invalid day feedback across selection and prevents copying an incomplete target', () => {
        const fixture = createComponent(createDayCalories(BASE_CALORIES));
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('incompleteNumbers', new Set(['wednesdayCalories']));
        fixture.detectChanges();
        expect(requiredButton(host, '.day-panel__copy button').disabled).toBe(true);
        expect(host.querySelector('.week-average')).toBeNull();
        requiredButton(host, 'fd-ui-trend-chart button:last-child').click();
        fixture.detectChanges();
        expect(host.querySelector('#goals-editor-cycling-error')?.textContent).toContain('Wednesday');
        expect(host.querySelector('#goals-editor-cycling-wednesdayCalories')?.getAttribute('aria-invalid')).toBe('true');
    });

    it.each([
        { entered: '-1', initial: 0, expected: null },
        { entered: '1.4', initial: 1, expected: 1 },
    ])('rounds non-negative calories and leaves invalid input visible for $entered', ({ entered, initial, expected }) => {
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
        expect(input.value).toBe(expected === null ? entered : String(expected));
        expect(input.validity.valid).toBe(expected !== null);
    });
});

function createComponent(dayCalories: Record<DayCalorieKey, number>): ComponentFixture<GoalsCyclingRowComponent> {
    const fixture = TestBed.createComponent(GoalsCyclingRowComponent);
    fixture.componentRef.setInput('enabled', true);
    fixture.componentRef.setInput('todayKey', 'wednesdayCalories');
    fixture.componentRef.setInput('selectedKey', 'wednesdayCalories');
    fixture.componentRef.setInput('dayCalories', dayCalories);
    fixture.componentRef.setInput('macros', MACROS);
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
