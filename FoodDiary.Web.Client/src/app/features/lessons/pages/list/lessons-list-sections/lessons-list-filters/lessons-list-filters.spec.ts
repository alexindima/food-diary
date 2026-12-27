import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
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

    it('counts hidden categories in the current language and restores focus after Escape', async () => {
        const language = TestBed.inject(TranslateService);
        await firstValueFrom(language.use('en'));
        const fixture = createComponent(['Hydration', 'Energy', 'Cooking', 'Outdoor'], null);
        const component = fixture.componentInstance;
        expect(component['moreCount']()).toBe(2);
        expect(component['moreKey']()).toBe('LESSONS.MORE_CATEGORIES.many');
        await firstValueFrom(language.use('ru'));
        expect(component['moreKey']()).toBe('LESSONS.MORE_CATEGORIES.few');
        component['expanded'].set(true);
        component['search']('Cook');
        const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
        component['closeFromKeyboard'](escape);
        expect(escape.defaultPrevented).toBe(true);
        expect(component['expanded']()).toBe(false);
        expect(component['restoreFocus']()).toBe(true);
        expect(component['query']()).toBe('');
    });

    it('closes the search after a choice and restores focus only for in-panel actions', () => {
        const fixture = createComponent(['Hydration', 'Energy', 'Cooking', 'Safety'], null);
        const component = fixture.componentInstance;
        const selected = vi.fn();
        component.filterChange.subscribe(selected);
        component['expanded'].set(true);
        component['search']('Cook');
        component['select']('Cooking');
        expect(selected).toHaveBeenCalledExactlyOnceWith('Cooking');
        expect(component['expanded']()).toBe(false);
        expect(component['query']()).toBe('');
        component['close'](false);
        expect(component['restoreFocus']()).toBe(false);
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
