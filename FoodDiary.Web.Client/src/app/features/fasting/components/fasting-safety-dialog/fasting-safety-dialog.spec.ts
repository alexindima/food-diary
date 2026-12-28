import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { DEFAULT_FASTING_PLAN } from '../../lib/fasting-plan';
import { FastingSafetyDialogComponent, type FastingSafetyDialogData } from './fasting-safety-dialog';

const data: FastingSafetyDialogData = {
    title: 'Safety warning',
    message: 'Long fasts need extra care.',
    confirmLabel: 'Continue',
    cancelLabel: 'Cancel',
    tone: 'danger',
};

const dialogRef = { close: vi.fn() };
beforeEach(() => {
    dialogRef.close.mockClear();
    TestBed.configureTestingModule({
        imports: [FastingSafetyDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FdUiDialogRef, useValue: dialogRef },
            { provide: FD_UI_DIALOG_DATA, useValue: data },
        ],
    });
});

describe('FastingSafetyDialogComponent', () => {
    it('renders warning data and danger tone', () => {
        const fixture = createComponent();
        const element = getElement(fixture);

        expect(element.textContent).toContain(data.title);
        expect(element.querySelector('.fd-ui-inline-alert--danger')?.textContent).toContain(data.message);
        expect(element.querySelector('fd-fasting-schedule-summary')).toBeNull();
    });

    it('keeps a custom start fixed and shows its elapsed-hour target across a clock change in the profile zone', () => {
        const now = signal(new Date('2026-03-08T03:00:00Z'));
        const fixture = createComponent({
            ...data,
            tone: 'warning',
            preview: {
                plan: { ...DEFAULT_FASTING_PLAN, mode: 'extended', extendedHours: 24 },
                start: new Date('2026-03-08T01:00:00Z'),
                timeZone: signal('America/New_York'),
                now,
            },
        });
        const element = getElement(fixture);
        const schedule = element.querySelector('fd-fasting-schedule-summary');
        expect(schedule?.textContent).toContain('20:00');
        expect(schedule?.textContent).toContain('21:00');
        expect(schedule?.textContent).toContain('24 FASTING.HOURS');
        expect(element.textContent).toContain('FASTING.PLAN.STOP_ANYTIME');
        expect(element.querySelector('.fd-ui-inline-alert--warning')?.textContent).toContain(data.message);
        now.set(new Date('2026-03-08T03:10:00Z'));
        fixture.detectChanges();
        expect(element.querySelector('fd-fasting-schedule-summary')?.textContent).toContain('20:00');
    });

    it('updates the first planned eating window while waiting to start a cycle now', () => {
        const now = signal(new Date('2026-08-20T19:00:00Z'));
        const fixture = createComponent({
            ...data,
            preview: {
                plan: { ...DEFAULT_FASTING_PLAN, mode: 'cyclic', fastDays: 2, eatDays: 3, eatWindowHours: 11 },
                start: undefined,
                timeZone: signal('UTC'),
                now,
            },
        });
        const element = getElement(fixture);
        const schedule = element.querySelector('fd-fasting-schedule-summary');
        expect(schedule?.textContent).toContain('2 FASTING.DAY_UNIT_OTHER');
        expect(schedule?.textContent).toContain('3 FASTING.DAY_UNIT_OTHER');
        expect(schedule?.textContent).toContain('11 FASTING.HOURS');
        expect(schedule?.textContent).toContain('06:00');
        expect(schedule?.textContent).toContain('FASTING.WIZARD.MANUAL_ADVANCE');
        expect(element.textContent).not.toContain('FASTING.PLAN.STOP_ANYTIME');
        now.set(new Date('2026-08-20T19:05:00Z'));
        fixture.detectChanges();
        expect(element.querySelector('fd-fasting-schedule-summary')?.textContent).toContain('06:05');
    });

    it('closes with explicit confirm and cancel results', () => {
        const buttons = getElement(createComponent()).querySelectorAll<HTMLButtonElement>('.fd-ui-actions button');
        expect(Array.from(buttons, button => button.textContent.trim())).toEqual(['Cancel', 'Continue']);
        requiredItem(buttons, 1).click();
        requiredItem(buttons, 0).click();

        expect(dialogRef.close).toHaveBeenNthCalledWith(1, 'confirm');
        expect(dialogRef.close).toHaveBeenNthCalledWith(2, 'cancel');
    });

    it('uses close result for informational dialogs without confirm action', () => {
        const fixture = createComponent({ title: 'Info', message: 'Too long.', cancelLabel: 'Ok' });
        const buttons = getElement(fixture).querySelectorAll<HTMLButtonElement>('.fd-ui-actions button');
        expect(buttons).toHaveLength(1);
        requiredItem(buttons, 0).click();

        expect(dialogRef.close).toHaveBeenCalledWith('close');
    });
});

function createComponent(options: FastingSafetyDialogData = data): ComponentFixture<FastingSafetyDialogComponent> {
    TestBed.overrideProvider(FD_UI_DIALOG_DATA, { useValue: options });
    const fixture = TestBed.createComponent(FastingSafetyDialogComponent);
    fixture.detectChanges();

    return fixture;
}

function getElement(fixture: ComponentFixture<FastingSafetyDialogComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}
