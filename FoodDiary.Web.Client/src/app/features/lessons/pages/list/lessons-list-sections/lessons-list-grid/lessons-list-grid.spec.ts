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

    it('leaves the initial loading feedback to the catalogue card', () => {
        const fixture = createComponent({ isLoading: true, lessons: [] });
        const element = getElement(fixture);

        expect(element.querySelector('fd-ui-loader')).toBeNull();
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
        expect(element.querySelector('fd-ui-loader')).toBeNull();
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

    it('uses one shared card for empty results and retry feedback', () => {
        const fixture = createComponent({ lessons: [] });
        const element = getElement(fixture);

        expect(element.querySelectorAll('.fd-ui-card-surface')).toHaveLength(1);
        expect(element.querySelector('fd-ui-card .lessons-list__empty [role="status"]')).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('.lesson-card')).toBeNull();
        fixture.componentRef.setInput('hasError', true);
        fixture.detectChanges();
        expect(element.querySelectorAll('.fd-ui-card-surface')).toHaveLength(1);
        expect(element.querySelector('fd-ui-card .lessons-list__empty [role="alert"]')).toBeInstanceOf(HTMLElement);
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
        const row = getElement(fixture).querySelector('.lessons-list__grid.fd-ui-card-surface > button.lesson-card');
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
