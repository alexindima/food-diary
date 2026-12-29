import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { FastingStartDialogComponent, type FastingStartDialogData } from './fasting-start-dialog';

function showStartEditor(): {
    fixture: ComponentFixture<FastingStartDialogComponent>;
    close: ReturnType<typeof vi.fn>;
    host: HTMLElement;
    click: (label: string) => void;
} {
    vi.useFakeTimers({ toFake: ['Date'] });
    const initial = new Date('2026-12-31T21:10:45Z');
    vi.setSystemTime(initial);
    const close = vi.fn();
    const data: FastingStartDialogData = { initial, now: signal(initial), hours: 16, firstDay: false, timeZone: 'Europe/Moscow' };
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: data },
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    });
    const fixture = TestBed.createComponent(FastingStartDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const click = (label: string): void => {
        const button = [...host.querySelectorAll('button')].find(item => item.textContent.includes(label));
        if (button === undefined || button.disabled) {
            throw new Error(`Missing enabled ${label}`);
        }
        button.click();
        fixture.detectChanges();
    };
    return { fixture, close, host, click };
}

describe('Fasting start editor', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('rounds a quick start to the minute and moves to yesterday across profile midnight', () => {
        const { click, close, host } = showStartEditor();
        click('FASTING.PLAN.AGO_30');
        expect(host.querySelector('strong')?.textContent).toBe('Today, 15:40');
        click('FASTING.PLAN.APPLY');
        expect(close).toHaveBeenCalledExactlyOnceWith(new Date('2026-12-31T20:40:00Z'));
    });

    it('clears the exact shortcut when editing, hides a missing end time and applies the corrected one', () => {
        const { fixture, click, close, host } = showStartEditor();
        const input = fixture.debugElement.query(By.css('fd-ui-time-input'));
        input.triggerEventHandler('valueChange', null);
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('FASTING.PLAN.INVALID_TIME');
        expect(host.querySelector('p strong')).toBeNull();
        expect(fixture.componentInstance['end']()).toBe('');
        input.triggerEventHandler('valueChange', '00:05');
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(host.querySelector('strong')?.textContent).toBe('Today, 16:05');
        click('FASTING.PLAN.APPLY');
        expect(close).toHaveBeenCalledExactlyOnceWith(new Date('2026-12-31T21:05:00Z'));
    });

    it.each([
        ['FASTING.REDESIGN.NOW', null],
        ['FASTING.CANCEL_ACTION', undefined],
    ] as const)('distinguishes resetting the start from cancelling via %s', (label, result) => {
        const { click, close } = showStartEditor();
        click(label);
        expect(close).toHaveBeenCalledExactlyOnceWith(result);
    });
});
