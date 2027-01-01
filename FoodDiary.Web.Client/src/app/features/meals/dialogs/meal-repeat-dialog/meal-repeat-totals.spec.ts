import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { stubScrollIntoView } from '../../../../../testing/dom-testing';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { MealDaySummary } from '../../../../shared/models/meal.data';
import type { RepeatNutrition } from '../../lib/detail/meal-repeat-preview';
import { MealRepeatTotalsComponent } from './meal-repeat-totals';

const nutrition: RepeatNutrition = { calories: 420, proteins: 33.9, fats: 18.3, carbs: 27.8, fiber: 5.4, alcohol: 0 };
const day: MealDaySummary = {
    date: '2026-11-01',
    mealCount: 2,
    totalCalories: 735,
    calorieGoal: 2000,
    totalProteins: 42,
    totalFats: 23,
    totalCarbs: 90,
    totalFiber: 10,
    proteinGoal: 120,
    fatGoal: 65,
    carbGoal: 234,
    fiberGoal: 30,
};

const mealGrams = 320;
const missingFields = 3;
async function setupAsync(): Promise<{ fixture: ComponentFixture<MealRepeatTotalsComponent>; host: HTMLElement; toggle: () => void }> {
    TestBed.configureTestingModule({ imports: [MealRepeatTotalsComponent], providers: [provideTranslateTesting()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
        MEAL_REPEAT: {
            TOTALS: {
                OF: '{{value}} of {{goal}} {{unit}}',
                LEFT: '{{value}} {{unit}} left',
                REMAINING: '{{value}} {{unit}} left',
                OVER: '{{value}} {{unit}} over',
                MET: 'Goal met',
                NO_GOAL: 'No goal',
                UNKNOWN: 'Unknown',
            },
        },
        GENERAL: { UNITS: { KCAL: 'kcal', G: 'g' } },
    });
    await firstValueFrom(translate.use('en'));
    const fixture = TestBed.createComponent(MealRepeatTotalsComponent);
    fixture.componentRef.setInput('nutrition', nutrition);
    fixture.componentRef.setInput('grams', mealGrams);
    fixture.componentRef.setInput('day', day);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const toggle = (): void => {
        stubScrollIntoView();
        host.querySelector('button')?.click();
        fixture.detectChanges();
    };
    return { host, fixture, toggle };
}

describe('MealRepeatTotalsComponent', () => {
    it('starts with meal values and calorie balance, and expands to show the projected daily totals', async () => {
        const { host, toggle } = await setupAsync();
        expect(host.textContent).toContain('320 g');
        expect(host.textContent).toContain('845 kcal left');
        expect(host.querySelector('.meter .prior')?.getAttribute('style')).toContain('36.75%');
        expect(host.querySelector('.meter .proteins')?.getAttribute('style')).toContain('21%');
        expect(host.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
        toggle();
        expect(host.querySelector('button')?.getAttribute('aria-expanded')).toBe('true');
        expect(host.textContent).toContain('75.9 of 120 g');
        expect(host.textContent).toContain('44.1 g left');
        expect(host.textContent).toContain('14.6 g left');
        toggle();
        expect(host.querySelector('.details')).toBeNull();
    });

    it('reacts to portion edits and flags an excess or a met goal at displayed precision', async () => {
        const { fixture, host, toggle } = await setupAsync();
        toggle();
        fixture.componentRef.setInput('nutrition', { ...nutrition, calories: 1300, fats: 42.01, fiber: 21 });
        fixture.componentRef.setInput('grams', null);
        fixture.detectChanges();
        expect(host.textContent).not.toContain('320 g');
        expect(host.textContent).toContain('35 kcal over');
        expect(host.textContent).toContain('Goal met');
        expect(host.textContent).toContain('1 g over');
    });

    it('never invents a balance when a day or a meal lacks a nutrient or a target', async () => {
        const { fixture, host, toggle } = await setupAsync();
        fixture.componentRef.setInput('day', {
            ...day,
            unknownNutrients: ['caloriesPerBase', 'proteinsPerBase'],
            fatGoal: 0,
            totalFiber: undefined,
        });
        fixture.componentRef.setInput('nutrition', { ...nutrition, carbs: null });
        fixture.detectChanges();
        expect(host.querySelector('.meter')).toBeNull();
        expect(host.textContent).not.toContain('845 kcal left');
        toggle();
        expect(host.textContent).toContain('No goal');
        expect(host.querySelector('.details')?.textContent.match(/Unknown/g)).toHaveLength(missingFields);
        expect(host.textContent).not.toContain('44.1 g left');
    });

    it('keeps the meal summary but suppresses stale balances while the chosen day changes or cannot load', async () => {
        const { fixture, host, toggle } = await setupAsync();
        toggle();
        fixture.componentRef.setInput('loading', true);
        fixture.detectChanges();
        expect(host.querySelector('fd-skeleton')).not.toBeNull();
        expect(host.querySelector('button')).toBeNull();
        expect(host.querySelector('.details')).toBeNull();
        fixture.componentRef.setInput('day', undefined);
        fixture.componentRef.setInput('loading', false);
        fixture.detectChanges();
        expect(host.querySelector('fd-skeleton')).toBeNull();
        expect(host.querySelector('button')).toBeNull();
        expect(host.textContent).toContain('420');
    });
});
