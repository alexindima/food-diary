import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { assert, describe, expect, it } from 'vitest';

import { nutritionMealFixture } from '../../../../../testing/nutrition-details.fixtures';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import type { Meal } from '../../../../shared/models/meal.data';
import { MealTimelineComponent } from './meal-timeline';

function renderTimeline(meal: Meal): { host: HTMLElement; update: (meal: Meal) => void } {
    TestBed.configureTestingModule({
        imports: [MealTimelineComponent],
        providers: [provideTranslateTesting(), { provide: AuthService, useValue: { isAuthenticated: signal(true) } }],
    });
    const fixture = TestBed.createComponent(MealTimelineComponent);
    fixture.componentRef.setInput('showDateActions', false);
    fixture.componentRef.setInput('showEmptyState', false);
    fixture.componentRef.setInput('emptyKey', 'EMPTY');
    const update = (next: Meal): void => {
        fixture.componentRef.setInput('entries', [{ meal: next, slot: 'BREAKFAST', icon: 'restaurant', labelKey: 'BREAKFAST' }]);
        fixture.detectChanges();
    };
    update(meal);
    return { host: fixture.nativeElement as HTMLElement, update };
}
describe('Meal timeline', () => {
    it('keeps the card surface on the ordered list and the heading outside it', () => {
        const { host } = renderTimeline(nutritionMealFixture());
        expect(host.querySelector('.meal-timeline__header + ol.fd-ui-card-surface')).toBeInstanceOf(HTMLOListElement);
    });

    it('keeps the same meal expanded across favorite updates and drops expansion as the meal changes', () => {
        const meal = nutritionMealFixture({ qualityGrade: 'green', qualityScore: 90 });
        const { host, update } = renderTimeline(meal);
        const toggle = host.querySelector('.meal-entry__toggle');
        assert.instanceOf(toggle, HTMLButtonElement);
        const favorite = (): string | null | undefined => host.querySelector('.meal-entry__favorite')?.getAttribute('aria-label');
        expect(favorite()).toContain('MEAL_DETAIL.ADD_FAVORITE');
        expect(host.querySelector('.meal-entry__quality')?.textContent).toContain('90');
        toggle.click();
        update({ ...meal, isFavorite: true });
        expect(favorite()).toContain('MEAL_DETAIL.REMOVE_FAVORITE');
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(host.querySelector('fd-meal-timeline-details')).not.toBeNull();
        update(nutritionMealFixture({ id: 'lunch', qualityGrade: 'green' }));
        expect(host.querySelector('fd-meal-timeline-details')).toBeNull();
        expect(host.querySelector('.meal-entry__quality')).toBeNull();
    });
    it('limits long ingredient lists and distinguishes manual, empty and missing ingredient rows', () => {
        const items = ['Milk', 'Soup', 'Pear', 'Jam', 'Tea'].map((productName, index) => ({
            id: String(index),
            productId: productName,
            mealId: 'meal-1',
            productName,
            amount: 1,
        }));
        const { host, update } = renderTimeline(nutritionMealFixture({ items }));
        const names = (): string[] => Array.from(host.querySelectorAll('.meal-entry__names'), name => name.textContent.trim());
        expect(names()).toEqual(['Milk, Soup, Pear', 'Milk, Soup', 'Milk']);
        update(nutritionMealFixture({ items: items.slice(0, 2) }));
        expect(names()).toEqual(['Milk, Soup', 'Milk, Soup', 'Milk']);
        update(nutritionMealFixture({ items: [{ id: 'gone', mealId: 'meal-1', amount: 1 }] }));
        expect(names()[0]).toBe('MEAL_TIMELINE.UNAVAILABLE');
        update(nutritionMealFixture({ isNutritionAutoCalculated: false }));
        expect(names()[0]).toBe('MEAL_TIMELINE.MANUAL');
        update(nutritionMealFixture());
        expect(names()[0]).toBe('MEAL_TIMELINE.NO_ITEMS');
    });
});
