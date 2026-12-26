import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import type { LessonProgressViewModel } from '../../../../lib/lesson-view.mapper';
import { LessonsListProgressComponent } from './lessons-list-progress';

describe('LessonsListProgressComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [LessonsListProgressComponent],
            providers: [provideTranslateTesting()],
        });
    });

    it('celebrates a completed category and offers a return to the full catalogue', () => {
        const fixture = createComponent({ read: 4, total: 4, percent: 100 });
        fixture.componentRef.setInput('inCategory', true);
        fixture.detectChanges();
        const element = getElement(fixture);

        expect(element.textContent).toContain('LESSONS.CATEGORY_DONE');
        expect(element.querySelector('button')?.textContent).toContain('LESSONS.FILTER_ALL');
    });

    it('uses start copy before the first completed lesson', () => {
        const fixture = createComponent({ read: 0, total: 4, percent: 0 });

        expect(fixture.componentInstance['headingKey']()).toBe('LESSONS.START_LEARNING');
    });

    it('renders nothing when progress is missing', () => {
        const fixture = createComponent(null);

        expect(getElement(fixture).querySelector('.academy-progress')).toBeNull();
    });
});

function createComponent(progress: LessonProgressViewModel | null): ComponentFixture<LessonsListProgressComponent> {
    const fixture = TestBed.createComponent(LessonsListProgressComponent);
    fixture.componentRef.setInput('progress', progress);
    fixture.componentRef.setInput('nextLesson', null);
    fixture.detectChanges();

    return fixture;
}

function getElement(fixture: ComponentFixture<LessonsListProgressComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}
