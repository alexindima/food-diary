import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import { entityId } from '../../../../../../shared/models/semantics/entity-id';
import type { LessonDetailViewModel } from '../../../../lib/lesson-view.mapper';
import { LessonDetailContentComponent } from './lesson-detail-content';

function setup(): void {
    TestBed.configureTestingModule({
        imports: [LessonDetailContentComponent],
        providers: [provideTranslateTesting()],
    });
}
describe('LessonDetailContentComponent', () => {
    beforeEach(setup);

    it('uses a page skeleton only for initial loading', () => {
        const fixture = createComponent({ isLoading: true, lesson: null });
        const element = getElement(fixture);

        expect(element.querySelector('fd-page-skeleton')).not.toBeNull();
        fixture.componentRef.setInput('lesson', createLesson());
        fixture.detectChanges();
        expect(element.querySelector('fd-page-skeleton')).toBeNull();
        expect(element.querySelector('#lesson-detail-title')?.textContent).toContain('Macros');
    });

    it('renders unread lesson and emits mark read action', () => {
        const fixture = createComponent({ lesson: createLesson({ isRead: false }) });
        const markRead = vi.fn();
        fixture.componentInstance['markRead'].subscribe(markRead);
        const element = getElement(fixture);

        element.querySelector<HTMLElement>('.lesson-detail__mark-read')?.click();

        expect(element.textContent).toContain('Macros');
        expect(element.textContent).toContain('Lesson content');
        expect(markRead).toHaveBeenCalled();
    });

    it('renders lesson content as sanitized HTML', () => {
        const fixture = createComponent({
            lesson: createLesson({
                content: '<h2>Energy source</h2><p>Useful <strong>context</strong>.</p><script>alert(1)</script>',
            }),
        });
        const element = getElement(fixture);

        expect(element.querySelector('.lesson-detail__content h3')?.textContent).toBe('Energy source');
        expect(element.querySelector('.lesson-detail__content strong')?.textContent).toBe('context');
        expect(element.querySelector('.lesson-detail__content script')).toBeNull();
    });

    it('renders level and reading-time icons in lesson metadata', () => {
        const fixture = createComponent();
        const element = getElement(fixture);

        expect(element.querySelector('fd-ui-level-indicator')).not.toBeNull();
        expect(element.querySelector('fd-ui-icon')).not.toBeNull();
    });

    it('renders read badge for completed lesson', () => {
        const fixture = createComponent({ lesson: createLesson({ isRead: true }) });
        const element = getElement(fixture);

        expect(element.querySelector('.lesson-detail__read-badge')).not.toBeNull();
        expect(element.querySelector('.lesson-detail__mark-read')).toBeNull();
    });

    it('renders the lesson title below the page heading level', () => {
        const fixture = createComponent();
        const element = getElement(fixture);

        expect(element.querySelector('h1')).toBeNull();
        expect(element.querySelector('h2')?.textContent).toContain('Macros');
    });

    it('renders an empty state when the lesson is unavailable', () => {
        const fixture = createComponent({ lesson: null });

        expect(getElement(fixture).querySelector('fd-ui-empty-state')).not.toBeNull();
    });
});

describe('LessonDetailContentComponent navigation', () => {
    beforeEach(setup);
    it('puts progress between the cover and reading area and omits empty navigation and takeaways', () => {
        const element = getElement(createComponent());
        const progress = element.querySelector('[role="progressbar"]');
        expect(progress?.previousElementSibling).toBe(element.querySelector('.lesson-detail__hero'));
        expect(progress?.nextElementSibling).toBe(element.querySelector('.lesson-detail__reader'));
        expect(element.querySelector('details')).toBeNull();
        expect(element.querySelector('.lesson-detail__to-takeaway')).toBeNull();
        expect(element.querySelector('aside')?.hasAttribute('hidden')).toBe(true);
    });

    it('opens the takeaway from the index and keeps it open when marking the same article as read', () => {
        const lesson = createLesson({
            content: '<h2>First</h2><p>Text</p><h2>Главное</h2><p>Вывод</p><h2>Источники</h2><p>Reference</p>',
        });
        const fixture = createComponent({ lesson });
        const element = getElement(fixture);
        const details = element.querySelector('details');
        const items = element.querySelectorAll<HTMLButtonElement>('aside nav button');
        expect(Array.from(items, item => item.textContent.trim())).toEqual(['LESSONS.READER.TAKEAWAY', 'First', 'Источники']);
        expect(element.textContent.match(/Вывод/gu)).toHaveLength(1);
        expect(details?.open).toBe(false);
        items[0]?.click();
        expect(details?.open).toBe(true);
        fixture.componentRef.setInput('lesson', { ...lesson, isRead: true });
        fixture.detectChanges();
        expect(details?.open).toBe(true);
        fixture.componentRef.setInput('lesson', { ...lesson, id: entityId<'lesson'>('lesson-2') });
        fixture.detectChanges();
        expect(element.querySelector('details')?.open).toBe(false);
    });

    it('targets the right section even with repeated headings and sanitizes the promoted content', () => {
        const fixture = createComponent({
            lesson: createLesson({
                content: '<h2>Topic</h2><p>First</p><h2>Topic</h2><p>Second</p><h2>Key takeaways</h2><p>Text<script>alert(1)</script></p>',
            }),
        });
        const element = getElement(fixture);
        expect(element.querySelector('details script')).toBeNull();
        element.querySelectorAll<HTMLButtonElement>('aside nav button')[2]?.click();
        expect(element.ownerDocument.activeElement).toBe(element.querySelectorAll('h3')[1]);
        element.querySelector<HTMLElement>('.lesson-detail__to-takeaway')?.click();
        expect(element.querySelector('details')?.open).toBe(true);
    });
});
function createComponent(
    overrides: Partial<{ isLoading: boolean; lesson: LessonDetailViewModel | null }> = {},
): ComponentFixture<LessonDetailContentComponent> {
    const fixture = TestBed.createComponent(LessonDetailContentComponent);
    const lesson = 'lesson' in overrides ? (overrides.lesson ?? null) : createLesson();
    fixture.componentRef.setInput('isLoading', overrides.isLoading ?? false);
    fixture.componentRef.setInput('lesson', lesson);
    fixture.detectChanges();

    return fixture;
}

function getElement(fixture: ComponentFixture<LessonDetailContentComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}

function createLesson(overrides: Partial<LessonDetailViewModel> = {}): LessonDetailViewModel {
    return {
        id: entityId<'lesson'>('lesson-1'),
        title: 'Macros',
        summary: 'Macro basics',
        category: 'Macronutrients',
        difficulty: 'Beginner',
        estimatedReadMinutes: 5,
        isRead: false,
        content: 'Lesson content',
        categoryLabelKey: 'LESSONS.CATEGORY.Macronutrients',
        difficultyLabelKey: 'LESSONS.DIFFICULTY.Beginner',
        difficultyLevel: 1,
        ...overrides,
    };
}
