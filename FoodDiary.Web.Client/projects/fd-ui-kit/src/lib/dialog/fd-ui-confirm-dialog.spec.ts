import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../src/testing/required-item';
import { provideTranslateTesting } from '../../../../../src/testing/translate-testing.module';
import { FdUiConfirmDialogComponent, type FdUiConfirmDialogData } from './fd-ui-confirm-dialog';

describe('FdUiConfirmDialogComponent', () => {
    let fixture: ComponentFixture<FdUiConfirmDialogComponent>;
    let dialogRefSpy: { close: ReturnType<typeof vi.fn> };

    function createComponent(data: FdUiConfirmDialogData): void {
        dialogRefSpy = { close: vi.fn() };

        TestBed.configureTestingModule({
            imports: [FdUiConfirmDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FD_UI_DIALOG_DATA, useValue: data },
                { provide: FdUiDialogRef, useValue: dialogRefSpy },
            ],
        });

        fixture = TestBed.createComponent(FdUiConfirmDialogComponent);
        fixture.detectChanges();
    }

    it('should display title and message', () => {
        createComponent({ title: 'Delete Item', message: 'This action cannot be undone.' });
        const nativeEl = fixture.nativeElement as HTMLElement;
        const titleEl = nativeEl.querySelector('.fd-ui-dialog__title');
        const messageEl = nativeEl.querySelector('.fd-ui-confirm-dialog__message');
        expect(titleEl).toBeTruthy();
        expect(titleEl?.textContent).toContain('Delete Item');
        expect(messageEl).toBeTruthy();
        expect(messageEl?.textContent).toContain('This action cannot be undone.');
    });

    it.each([
        { label: 'COMMON.CONFIRM', result: true },
        { label: 'COMMON.CANCEL', result: false },
    ])('closes exactly once with $result when the user clicks $label', ({ label, result }) => {
        createComponent({ title: 'Confirm', message: 'Proceed?' });
        const actions = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.fd-ui-confirm-dialog__footer button');
        expect([...actions].map(button => button.textContent.trim())).toEqual(['COMMON.CANCEL', 'COMMON.CONFIRM']);
        const action = [...actions].find(button => button.textContent.trim() === label);
        if (action === undefined) {
            throw new Error(`Expected action ${label}`);
        }
        action.click();
        expect(dialogRefSpy.close).toHaveBeenCalledExactlyOnceWith(result);
    });

    it('should use danger variant when danger is true', () => {
        createComponent({ title: 'Delete', message: 'Delete this?', danger: true });
        const nativeEl = fixture.nativeElement as HTMLElement;
        const confirmBtn = nativeEl.querySelector('.fd-ui-dialog__footer fd-ui-button:last-child button');
        expect(confirmBtn).toBeTruthy();
        expect(confirmBtn?.classList).toContain('fd-ui-button--danger');
    });

    it('should use custom button labels when provided', () => {
        createComponent({
            title: 'Confirm',
            message: 'Sure?',
            confirmLabel: 'Yes, do it',
            cancelLabel: 'No, go back',
        });
        const nativeEl = fixture.nativeElement as HTMLElement;
        const buttons = nativeEl.querySelectorAll('fd-ui-button');
        expect(requiredItem(buttons, 0).textContent).toContain('No, go back');
        expect(requiredItem(buttons, 1).textContent).toContain('Yes, do it');
    });

    it('should group footer actions with the confirm dialog footer class', () => {
        createComponent({ title: 'Confirm', message: 'Sure?' });
        const nativeEl = fixture.nativeElement as HTMLElement;
        const footer = nativeEl.querySelector('[fdUiDialogFooter]');
        expect(footer).toBeTruthy();
        expect(footer?.classList).toContain('fd-ui-confirm-dialog__footer');
    });
});
