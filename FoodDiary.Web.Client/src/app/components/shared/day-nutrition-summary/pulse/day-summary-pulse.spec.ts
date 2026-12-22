import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { assert, describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { DaySummaryMeal } from '../day-summary.types';
import { DaySummaryPulseComponent } from './day-summary-pulse';
import { buildPulseTrace, pulseCursorAt } from './day-summary-pulse.utils';

const LOW_GOAL = 400;
const HIGH_GOAL = 1000;
const QUARTER = 0.25;
const MIDDLE = 0.5;
const FADE = 0.4;
const macros = { protein: 8, carbs: 15, fats: 5, fiber: 3 };
const breakfast: DaySummaryMeal = {
    ...macros,
    name: 'Breakfast',
    icon: 'sun',
    time: '08:15',
    calories: 200,
    products: [{ ...macros, calories: 200, name: 'Oats' }],
};
const dinner: DaySummaryMeal = { ...macros, name: 'Dinner', icon: 'moon', time: '19:45', calories: 600, products: [] };

describe('Day summary pulse curve', () => {
    it('moves the head along the same cubic as the calorie path across the goal', () => {
        const graph = buildPulseTrace([breakfast, dinner], LOW_GOAL);
        expect(graph).toMatchObject({ goalY: 50, path: 'M 0 75 C 44 75 56 0 100 0' });
        const quarter = pulseCursorAt(graph.points, QUARTER, LOW_GOAL);
        const expected = { x: 28, y: 63.28125 };
        expect(quarter.x).toBeCloseTo(expected.x);
        expect(quarter.y).toBeCloseTo(expected.y);
        expect(quarter.excessTint).toBe(0);
        const end = pulseCursorAt(graph.points, 1, LOW_GOAL);
        expect(end).toMatchObject({ x: 100, y: 0, excessTint: 100 });
        expect(end.halo).toBeLessThan(quarter.halo);
    });

    it('scales the full day against an unmet goal, keeping several points at the same height for zero-calorie entries', () => {
        const graph = buildPulseTrace([breakfast, { calories: 0 }, dinner], HIGH_GOAL);
        expect(graph.points.slice(0, 2)).toEqual([
            { x: 0, y: 80, sum: 200 },
            { x: 50, y: 80, sum: 200 },
        ]);
        expect(pulseCursorAt(graph.points, 1 + MIDDLE, HIGH_GOAL)).toMatchObject({ x: 75, y: 50, excessTint: 0 });
    });
});

type PulseView = {
    fixture: ComponentFixture<DaySummaryPulseComponent>;
    element: HTMLElement;
    slider: HTMLInputElement;
    changes: number[];
};

async function renderAsync(meals = [breakfast, dinner], goal = LOW_GOAL, interactive = true): Promise<PulseView> {
    TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
        DASHBOARD: {
            DAY_SUMMARY: { PULSE_VALUE: '{{name}} at {{time}}, {{value}} of {{total}}', PULSE_SHARE: '{{value}}% of day' },
        },
        MEAL_RING: { UNIT: 'kcal' },
    });
    await firstValueFrom(translate.use('en'));
    const fixture = TestBed.createComponent(DaySummaryPulseComponent);
    const changes: number[] = [];
    fixture.componentInstance.seek.subscribe(index => {
        changes.push(index);
    });
    fixture.componentRef.setInput('meals', meals);
    fixture.componentRef.setInput('goal', goal);
    fixture.componentRef.setInput('interactive', interactive);
    fixture.componentRef.setInput('index', meals.length - 1);
    fixture.componentRef.setInput('position', meals.length - 1);
    fixture.componentRef.setInput('opacity', 1);
    fixture.componentRef.setInput(
        'calories',
        meals.reduce((sum, meal) => sum + meal.calories, 0),
    );
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const slider = element.querySelector('input');
    assert(slider instanceof HTMLInputElement);
    return { fixture, changes, element, slider };
}

describe('Day summary pulse controls', () => {
    it('seeks by meal with a native range or arrows and announces the selected total', async () => {
        const { fixture, changes, element, slider } = await renderAsync();
        expect(slider.value).toBe('1');
        expect(slider.getAttribute('aria-valuetext')).toBe('Dinner at 19:45, 600 of 800');
        expect(element.querySelector('.caption strong')?.textContent).toBe('200%');
        expect(element.querySelector('.amount span')?.textContent).toBe('75% of day');
        const [previous, next] = element.querySelectorAll('button');
        assert(previous instanceof HTMLButtonElement && next instanceof HTMLButtonElement);
        expect(next.disabled).toBe(true);
        previous.click();
        expect(changes).toEqual([0]);
        fixture.componentRef.setInput('index', 0);
        fixture.componentRef.setInput('position', MIDDLE);
        fixture.componentRef.setInput('opacity', FADE);
        await fixture.whenStable();
        expect(previous.disabled).toBe(true);
        expect(slider.value).toBe('0');
        expect(slider.getAttribute('aria-valuetext')).toBe('Breakfast at 08:15, 200 of 200');
        expect(element.querySelector('.head')?.getAttribute('cx')).toBe('50%');
        expect(element.querySelector('rect')?.getAttribute('width')).toBe('50');
        expect(element.querySelector('.cursor')?.getAttribute('opacity')).toBe('0.4');
        next.click();
        slider.value = '1';
        slider.dispatchEvent(new Event('input'));
        expect(changes).toEqual([0, 1, 1]);
    });

    it('centers a single meal, shows its first product and suppresses seeking', async () => {
        const { element, slider } = await renderAsync([breakfast], 0);
        expect(slider.disabled).toBe(true);
        expect(element.querySelector('.head')?.getAttribute('cx')).toBe('50%');
        expect(element.querySelector('text')?.textContent).toBe('200 kcal');
        expect(element.querySelector('.dish')?.textContent).toBe('Oats');
        expect(element.querySelector<HTMLElement>('.pager')?.hidden).toBe(true);
        expect(element.querySelector('path')).toBeNull();
    });

    it('avoids overflow styling without a target and disables all interaction for a static view', async () => {
        const { element, slider, changes } = await renderAsync([breakfast, dinner], 0, false);
        expect(slider.disabled).toBe(true);
        expect(element.querySelectorAll('button:enabled')).toHaveLength(0);
        expect(element.querySelector('.caption strong')?.textContent).toBe('800 kcal');
        expect(element.querySelector('.excess')).toBeNull();
        slider.value = '0';
        slider.dispatchEvent(new Event('input'));
        expect(changes).toEqual([]);
    });
});
