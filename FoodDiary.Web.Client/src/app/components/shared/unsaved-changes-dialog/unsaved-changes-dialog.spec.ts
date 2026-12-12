import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, vi } from 'vitest';

import { findDialogAction } from '../../../../testing/dialog-actions';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { UnsavedChangesDialogComponent, type UnsavedChangesDialogData } from './unsaved-changes-dialog';

describe('UnsavedChangesDialogComponent', () => {
    let fixture: ComponentFixture<UnsavedChangesDialogComponent>;
    let dialogRefSpy: { close: ReturnType<typeof vi.fn> };

    function createComponent(data: UnsavedChangesDialogData | null = null): void {
        dialogRefSpy = { close: vi.fn() };

        TestBed.configureTestingModule({
            imports: [UnsavedChangesDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FdUiDialogRef, useValue: dialogRefSpy },
                { provide: FD_UI_DIALOG_DATA, useValue: data },
            ],
        });

        fixture = TestBed.createComponent(UnsavedChangesDialogComponent);
        fixture.detectChanges();
    }

    it.each([
        { label: 'UNSAVED_CHANGES.SAVE', choice: 'save' },
        { label: 'UNSAVED_CHANGES.DISCARD', choice: 'discard' },
        { label: 'UNSAVED_CHANGES.STAY', choice: 'stay' },
    ])('returns $choice when the user clicks $label without custom data', ({ label, choice }) => {
        createComponent(null);
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('UNSAVED_CHANGES.TITLE');
        expect(host.textContent).toContain('UNSAVED_CHANGES.MESSAGE');

        findDialogAction(host, label).click();
        expect(dialogRefSpy.close).toHaveBeenCalledExactlyOnceWith(choice);
    });

    it('should accept custom labels', () => {
        createComponent({
            title: 'Leave page?',
            message: 'You have unsaved work.',
            saveLabel: 'Save & Leave',
            discardLabel: 'Discard Changes',
            stayLabel: 'Keep Editing',
        });
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('Leave page?');
        expect(host.textContent).toContain('You have unsaved work.');
        for (const label of ['Save & Leave', 'Discard Changes', 'Keep Editing']) {
            expect(findDialogAction(host, label).disabled).toBe(false);
        }
    });
});
