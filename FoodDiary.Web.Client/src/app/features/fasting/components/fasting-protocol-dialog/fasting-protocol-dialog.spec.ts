import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { DEFAULT_FASTING_PLAN } from '../../lib/fasting-plan';
import { FastingPresetsComponent } from './fasting-presets';
import { FastingProtocolDialogComponent, type FastingProtocolDialogData } from './fasting-protocol-dialog';
import { FastingScheduleDialComponent } from './fasting-schedule-dial';

const NOW = '2026-03-28T11:29:00Z';

function openEditor(data: Partial<FastingProtocolDialogData> = {}): {
    close: ReturnType<typeof vi.fn>;
    now: WritableSignal<Date>;
    fixture: ComponentFixture<FastingProtocolDialogComponent>;
    host: HTMLElement;
    button: (selector: string) => HTMLButtonElement;
} {
    const close = vi.fn();
    const now = signal(new Date(NOW));
    const options: FastingProtocolDialogData = {
        plan: DEFAULT_FASTING_PLAN,
        start: now,
        now,
        timeZone: signal('UTC'),
        initialMode: 'extended',
        ...data,
    };
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: options },
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    });
    const fixture = TestBed.createComponent(FastingProtocolDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const button = (selector: string): HTMLButtonElement => requiredItem(host.querySelectorAll<HTMLButtonElement>(selector), 0);
    return { close, now, fixture, host, button };
}

describe('Fasting plan editor', () => {
    it('updates the preview at a minute boundary and saves the selected extended duration without changing the daily plan', () => {
        const { close, now, fixture, host, button } = openEditor();
        button('[data-preset="36"] button').click();
        fixture.detectChanges();
        expect(host.textContent).toContain('11:29');
        now.set(new Date('2026-03-28T11:29:59Z'));
        fixture.detectChanges();
        expect(host.textContent).toContain('11:29');
        now.set(new Date('2026-03-28T11:30:00Z'));
        fixture.detectChanges();
        expect(host.textContent).toContain('11:30');
        button('.wizard__actions fd-ui-button:last-child button').click();
        expect(close).toHaveBeenCalledExactlyOnceWith({ ...DEFAULT_FASTING_PLAN, mode: 'extended', extendedHours: 36 });
    });

    it('ignores an in-flight Save if editing is revoked after the button renders', () => {
        const canEdit = signal(true);
        const { close, fixture, button } = openEditor({ canEdit });
        const save = button('.wizard__actions fd-ui-button:last-child button');
        canEdit.set(false);
        save.click();
        fixture.detectChanges();
        expect(save.disabled).toBe(true);
        expect(close).not.toHaveBeenCalled();
    });

    it('ignores an outdated hours selection after switching to a day cycle', () => {
        const { close, fixture, button } = openEditor({ initialMode: 'cyclic' });
        fixture.componentInstance['selectPreset'](DEFAULT_FASTING_PLAN.intermittentHours);
        button('.wizard__actions fd-ui-button:last-child button').click();
        expect(close).toHaveBeenCalledExactlyOnceWith({ ...DEFAULT_FASTING_PLAN, mode: 'cyclic' });
    });

    it('removes hourly presets when the bound plan changes to a day cycle', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
        const fixture = TestBed.createComponent(FastingPresetsComponent);
        fixture.componentRef.setInput('plan', DEFAULT_FASTING_PLAN);
        fixture.componentRef.setInput('custom', false);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('[data-preset="16"]')).toBeInstanceOf(HTMLElement);
        fixture.componentRef.setInput('plan', { ...DEFAULT_FASTING_PLAN, mode: 'cyclic' });
        fixture.detectChanges();
        expect(root.querySelector('[data-preset]')).toBeNull();
    });

    it('keeps the one-hour fasting arc through the repeated hour when the clock moves back', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
        const fixture = TestBed.createComponent(FastingScheduleDialComponent);
        fixture.componentRef.setInput('plan', { ...DEFAULT_FASTING_PLAN, intermittentHours: 1 });
        fixture.componentRef.setInput('timeZone', 'Europe/Berlin');
        fixture.componentRef.setInput('start', new Date('2026-10-25T00:30:00Z'));
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const arc = root.querySelector('circle[data-tone="fast"][stroke-dasharray]');
        const dayHours = 24;
        expect(Number.parseFloat(arc?.getAttribute('stroke-dasharray') ?? '')).toBeCloseTo(1 / dayHours);
    });
});
