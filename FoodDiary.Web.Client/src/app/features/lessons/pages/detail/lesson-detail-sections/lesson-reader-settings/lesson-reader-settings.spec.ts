import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import { BrowserStorageService } from '../../../../../../shared/platform/browser-storage.service';
import { LessonReaderSettingsComponent } from './lesson-reader-settings';

const STORAGE_KEY = 'fd_lesson_reader';
const MIN_SIZE = 14;
const MAX_SIZE = 20;
const DEFAULT_SIZE = 16;
const FRACTIONAL_SIZE = 15.5;

describe('LessonReaderSettingsComponent', () => {
    let storage: BrowserStorageService;

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [LessonReaderSettingsComponent],
            providers: [provideTranslateTesting()],
        });
        storage = TestBed.inject(BrowserStorageService);
        storage.removeItem('local', STORAGE_KEY);
    });

    afterEach(() => {
        storage.removeItem('local', STORAGE_KEY);
    });

    it('starts at 16 px, updates both settings and restores them on a later visit', () => {
        const { fixture, panel } = openSettings();
        expect(fixture.componentInstance.size()).toBe(DEFAULT_SIZE);
        expect(fixture.componentInstance.serif()).toBe(false);
        expect(button(panel, '[value="sans"]').getAttribute('aria-checked')).toBe('true');

        button(panel, '[aria-label="LESSONS.READER.INCREASE"]').click();
        button(panel, '[value="serif"]').click();
        fixture.detectChanges();
        expect(fixture.componentInstance.size()).toBe(DEFAULT_SIZE + 1);
        expect(fixture.componentInstance.serif()).toBe(true);
        expect(button(panel, '[value="serif"]').getAttribute('aria-checked')).toBe('true');
        fixture.destroy();

        const next = openSettings();
        expect(next.fixture.componentInstance.size()).toBe(DEFAULT_SIZE + 1);
        expect(next.fixture.componentInstance.serif()).toBe(true);
        button(next.panel, '[value="sans"]').click();
        expect(next.fixture.componentInstance.serif()).toBe(false);
    });

    it.each([MIN_SIZE - 1, MAX_SIZE + 1, FRACTIONAL_SIZE, '20'])('ignores invalid saved size %s and malformed font choices', size => {
        storage.setJson('local', STORAGE_KEY, { size, serif: 'true' });
        const { componentInstance } = TestBed.createComponent(LessonReaderSettingsComponent);
        expect(componentInstance.size()).toBe(DEFAULT_SIZE);
        expect(componentInstance.serif()).toBe(false);
    });

    it.each([
        { start: MIN_SIZE + 1, limit: MIN_SIZE, action: 'DECREASE' },
        { start: MAX_SIZE - 1, limit: MAX_SIZE, action: 'INCREASE' },
    ])('disables $action at $limit px while retaining focus in the panel', ({ start, limit, action }) => {
        storage.setJson('local', STORAGE_KEY, { size: start });
        const { fixture, panel } = openSettings();
        const control = button(panel, `[aria-label="LESSONS.READER.${action}"]`);
        control.focus();
        control.click();
        fixture.detectChanges();
        expect(control.disabled).toBe(true);
        control.click();
        expect(fixture.componentInstance.size()).toBe(limit);
        expect(document.activeElement).toBeInstanceOf(HTMLOutputElement);
    });

    it.each(['Escape', 'close'])('focuses the panel on open and returns focus to Aa on %s', async action => {
        const { fixture, trigger, panel } = openSettings();
        await fixture.whenStable();
        const close = button(panel, '[aria-label="COMMON.CLOSE"]');
        expect(document.activeElement).toBe(close);
        expect(trigger.getAttribute('aria-expanded')).toBe('true');
        if (action === 'Escape') {
            close.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        } else {
            close.click();
        }
        fixture.detectChanges();
        expect(panel.isConnected).toBe(false);
        expect(document.activeElement).toBe(trigger);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
    });

    it('dismisses an open panel on outside click', () => {
        const { fixture, trigger, panel } = openSettings();
        document.body.click();
        fixture.detectChanges();
        expect(panel.isConnected).toBe(false);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
    });
});

function openSettings(): {
    fixture: ComponentFixture<LessonReaderSettingsComponent>;
    trigger: HTMLButtonElement;
    panel: HTMLElement;
} {
    const fixture = TestBed.createComponent(LessonReaderSettingsComponent);
    fixture.detectChanges();
    const trigger = button(fixture.nativeElement as HTMLElement, '[aria-haspopup="dialog"]');
    trigger.click();
    fixture.detectChanges();
    const panel = document.querySelector('[role="dialog"][aria-label="LESSONS.READER.SETTINGS"]');
    if (!(panel instanceof HTMLElement)) {
        throw new Error('Reader settings did not open');
    }
    return { fixture, trigger, panel };
}

function button(root: HTMLElement, selector: string): HTMLButtonElement {
    const element = root.querySelector(`button${selector}`);
    if (!(element instanceof HTMLButtonElement)) {
        throw new Error(`Missing button ${selector}`);
    }
    return element;
}
