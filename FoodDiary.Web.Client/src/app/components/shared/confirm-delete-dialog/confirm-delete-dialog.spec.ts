import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, vi } from 'vitest';

import { findDialogAction } from '../../../../testing/dialog-actions';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { ConfirmDeleteDialogComponent, type ConfirmDeleteDialogData } from './confirm-delete-dialog';

describe('ConfirmDeleteDialogComponent', () => {
    let fixture: ComponentFixture<ConfirmDeleteDialogComponent>;
    let dialogRefSpy: { close: ReturnType<typeof vi.fn> };

    function createComponent(data: ConfirmDeleteDialogData = {}): void {
        dialogRefSpy = { close: vi.fn() };

        TestBed.configureTestingModule({
            imports: [ConfirmDeleteDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FdUiDialogRef, useValue: dialogRefSpy },
                { provide: FD_UI_DIALOG_DATA, useValue: data },
            ],
        });

        fixture = TestBed.createComponent(ConfirmDeleteDialogComponent);
        fixture.detectChanges();
    }

    it.each([
        { label: 'CONFIRM_DELETE.CONFIRM', confirmed: true },
        { label: 'CONFIRM_DELETE.CANCEL', confirmed: false },
    ])('returns $confirmed when the user clicks $label', ({ label, confirmed }) => {
        createComponent();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('CONFIRM_DELETE.TITLE');
        expect(host.textContent).toContain('CONFIRM_DELETE.MESSAGE');

        findDialogAction(host, label).click();
        expect(dialogRefSpy.close).toHaveBeenCalledExactlyOnceWith(confirmed);
    });

    it('displays the supplied title, message and labels', () => {
        createComponent({ title: 'Remove item?', message: 'This cannot be undone.', confirmLabel: 'Remove', cancelLabel: 'Keep' });
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('Remove item?');
        expect(host.textContent).toContain('This cannot be undone.');
        expect(findDialogAction(host, 'Remove').disabled).toBe(false);
        expect(findDialogAction(host, 'Keep').disabled).toBe(false);
    });

    it('should use the configured confirm icon and localized close label', () => {
        createComponent({ confirmIcon: 'logout' });

        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('.fd-ui-button--danger .fd-ui-icon__glyph')?.textContent).toContain('logout');
        expect(element.querySelector('.fd-ui-dialog__close-button')?.getAttribute('aria-label')).toBe('COMMON.CLOSE');
    });

    it('interpolates the entity type and name into the default copy', () => {
        createComponent({ entityType: 'product', name: 'Apple' });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { CONFIRM_DELETE: { TITLE: 'Delete {{type}}?', MESSAGE: 'Remove {{name}}' } });
        translate.use('en');
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('Delete product?');
        expect(host.textContent).toContain('Remove Apple');
    });
});
