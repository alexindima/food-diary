import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { assert, beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import { entityId } from '../../../../../../shared/models/semantics/entity-id';
import type { LessonListItemViewModel } from '../../../../lib/lesson-view.mapper';
import { LessonsListGridComponent } from './lessons-list-grid';

describe('LessonsListGridComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [LessonsListGridComponent],
            providers: [provideTranslateTesting()],
        });
    });

    it('shows only the loader on the first request', () => {
        const fixture = createComponent({ isLoading: true, lessons: [] });
        const element = getElement(fixture);

        expect(element.querySelector('fd-ui-loader')).not.toBeNull();
        expect(element.querySelector('.lesson-card')).toBeNull();
        expect(element.querySelector('.lessons-list__empty')).toBeNull();
    });

    it('keeps the rows visible and disables them until the filter finishes loading', () => {
        const fixture = createComponent();
        const element = getElement(fixture);
        const row = element.querySelector('button.lesson-card');
        assert.instanceOf(row, HTMLButtonElement);
        const open = vi.fn();
        fixture.componentInstance.lessonOpen.subscribe(open);

        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        expect(element.querySelector('.lessons-list__grid + fd-ui-loader')).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('.lesson-card')).toBe(row);
        expect(row.disabled).toBe(true);
        row.click();
        expect(open).not.toHaveBeenCalled();

        fixture.componentRef.setInput('isLoading', false);
        fixture.detectChanges();
        expect(element.querySelector('fd-ui-loader')).toBeNull();
        expect(row.disabled).toBe(false);
        row.click();
        expect(open).toHaveBeenCalledOnce();
    });

    it('renders empty state when lessons are empty', () => {
        const fixture = createComponent({ lessons: [] });
        const element = getElement(fixture);

        expect(element.querySelector('.lessons-list__empty')).not.toBeNull();
        expect(element.querySelector('.lesson-card')).toBeNull();
    });

    it('renders lessons and emits opened lesson id', () => {
        const fixture = createComponent({ lessons: [createLesson()] });
        const element = getElement(fixture);
        const lessonOpen = vi.fn();
        fixture.componentInstance['lessonOpen'].subscribe(lessonOpen);

        element.querySelector<HTMLElement>('.lesson-card')?.click();

        expect(element.querySelector('.lesson-card__title')?.textContent).toContain('Macros');
        expect(lessonOpen).toHaveBeenCalledWith('lesson-1');
    });

    it('uses a native button for keyboard activation and exposes read status', () => {
        const fixture = createComponent();
        const row = getElement(fixture).querySelector('button.lesson-card');
        expect(row?.getAttribute('type')).toBe('button');
        expect(row?.textContent).toContain('LESSONS.STATUS_COMPLETED');
    });
});

function createComponent(
    overrides: Partial<{ isLoading: boolean; lessons: LessonListItemViewModel[] }> = {},
): ComponentFixture<LessonsListGridComponent> {
    const fixture = TestBed.createComponent(LessonsListGridComponent);
    fixture.componentRef.setInput('isLoading', overrides.isLoading ?? false);
    fixture.componentRef.setInput('lessons', overrides.lessons ?? [createLesson()]);
    fixture.detectChanges();

    return fixture;
}

function getElement(fixture: ComponentFixture<LessonsListGridComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}

function createLesson(): LessonListItemViewModel {
    return {
        id: entityId<'lesson'>('lesson-1'),
        title: 'Macros',
        summary: 'Macro basics',
        category: 'Macronutrients',
        difficulty: 'Beginner',
        estimatedReadMinutes: 5,
        isRead: true,
        categoryLabelKey: 'LESSONS.CATEGORY.Macronutrients',
        difficultyLabelKey: 'LESSONS.DIFFICULTY.Beginner',
        difficultyLevel: 1,
    };
}
