import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import { parseLessonArticle } from '../../../../lib/lesson-article';
import { LessonReaderContentsComponent } from './lesson-reader-contents';

describe('LessonReaderContentsComponent', () => {
    it('focuses the active topic in an opened menu and scrolls in both directions to keep it visible', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
        const fixture = TestBed.createComponent(LessonReaderContentsComponent);
        fixture.componentRef.setInput('autoFocus', true);
        fixture.componentRef.setInput('active', 0);
        fixture.componentRef.setInput('article', parseLessonArticle('<h2>Start</h2><p>Text</p><h2>End</h2><p>More</p>'));
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const list = requiredItem(host.querySelectorAll<HTMLElement>('.contents__links'), 0);
        const buttons = host.querySelectorAll('button');
        const start = requiredItem(buttons, 0);
        const end = requiredItem(buttons, 1);
        expect(document.activeElement).toBe(start);

        const height = 40;
        const row = 20;
        vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 0, height));
        vi.spyOn(end, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, height, 0, row));
        fixture.componentRef.setInput('active', 1);
        fixture.detectChanges();
        expect(list.scrollTop).toBe(row);
        expect(end.getAttribute('aria-current')).toBe('location');

        vi.spyOn(start, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -row, 0, row));
        fixture.componentRef.setInput('active', 0);
        fixture.detectChanges();
        expect(list.scrollTop).toBe(0);
    });
});
