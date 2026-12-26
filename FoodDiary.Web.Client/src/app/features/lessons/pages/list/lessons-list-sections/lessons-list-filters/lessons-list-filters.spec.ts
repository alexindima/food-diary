import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import { buildLessonCategoryOptions } from '../../../../lib/lesson-view.mapper';
import { LessonsListFiltersComponent } from './lessons-list-filters';

describe('LessonsListFiltersComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [LessonsListFiltersComponent],
            providers: [provideTranslateTesting()],
        });
    });

    it('pins two recent categories and searches the full catalogue even after earlier selections', () => {
        const fixture = createComponent(['Hydration', 'Macronutrients', 'Energy', 'Food safety', 'Cooking'], 'Cooking');
        const component = fixture.componentInstance;
        expect(component['cards']().map(card => card.value)).toEqual([null, 'Hydration', 'Cooking']);
        fixture.componentRef.setInput('selectedCategory', 'Energy');
        fixture.detectChanges();
        expect(component['cards']().map(card => card.value)).toEqual([null, 'Energy', 'Cooking']);
        fixture.componentRef.setInput('selectedCategory', 'Food safety');
        fixture.detectChanges();
        expect(component['cards']().map(card => card.value)).toEqual([null, 'Energy', 'Food safety']);
        expect(component['matches']().map(card => card.value)).toEqual(['Hydration', 'Macronutrients', 'Cooking']);
        component['search'](' SAFETY ');
        expect(component['matches']().map(card => card.value)).toEqual(['Food safety']);
        component['search']('unknown');
        expect(component['matches']()).toEqual([]);
    });

    it('renders only available categories and exposes the selected button', () => {
        const categories = ['Hydration', 'Macronutrients'];
        const fixture = createComponent(categories, 'Hydration');
        const element = fixture.nativeElement as HTMLElement;
        const buttons = Array.from(element.querySelectorAll('button'));

        expect(buttons).toHaveLength(categories.length + 1);
        expect(buttons.filter(button => button.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
        expect(requiredItem(buttons, 1).getAttribute('aria-pressed')).toBe('true');
        expect(requiredItem(buttons, 1).textContent).toContain('Hydration');
    });

    it('emits selected category', () => {
        const fixture = createComponent(['Macronutrients'], null);
        const filterChange = vi.fn();
        fixture.componentInstance['filterChange'].subscribe(filterChange);

        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button:last-child')?.click();

        expect(filterChange).toHaveBeenCalledWith('Macronutrients');
    });
});

function createComponent(categories: readonly string[], selectedCategory: string | null): ComponentFixture<LessonsListFiltersComponent> {
    const fixture = TestBed.createComponent(LessonsListFiltersComponent);
    fixture.componentRef.setInput(
        'categories',
        buildLessonCategoryOptions(categories, [], null, key => key),
    );
    fixture.componentRef.setInput('selectedCategory', selectedCategory);
    fixture.detectChanges();

    return fixture;
}
