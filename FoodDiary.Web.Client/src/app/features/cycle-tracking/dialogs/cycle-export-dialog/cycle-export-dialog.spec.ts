import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { assert, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { UserFacade } from '../../../../shared/lib/user.facade';
import { CycleExportDialogComponent, type CycleExportDialogData } from './cycle-export-dialog';

function setup(
    data: Partial<CycleExportDialogData> = {},
    hasPassword = true,
    isEmailConfirmed = true,
): {
    fixture: ComponentFixture<CycleExportDialogComponent>;
    close: ReturnType<typeof vi.fn>;
    component: CycleExportDialogComponent;
} {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [CycleExportDialogComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            {
                provide: UserFacade,
                useValue: { user: vi.fn().mockReturnValue({ hasPassword, isEmailConfirmed, email: 'owner@example.test' }) },
            },
            { provide: FdUiDialogRef, useValue: { close } },
            {
                provide: FD_UI_DIALOG_DATA,
                useValue: { sensitive: false, today: '2026-10-02', dateFrom: '2025-10-01', dateTo: '2026-10-02', ...data },
            },
        ],
    });
    const fixture = TestBed.createComponent(CycleExportDialogComponent);
    fixture.detectChanges();
    return { fixture, close, component: fixture.componentInstance };
}

function submit(fixture: ComponentFixture<CycleExportDialogComponent>): void {
    const element: unknown = fixture.nativeElement;
    assert.instanceOf(element, HTMLElement);
    const button = element.querySelector('button[type="submit"]');
    assert.instanceOf(button, HTMLButtonElement);
    button.click();
}

describe('CycleExportDialogComponent', () => {
    it('returns the chosen historical range without requesting a password for standard export', () => {
        const { fixture, close } = setup({}, false);
        submit(fixture);
        expect(close).toHaveBeenCalledExactlyOnceWith({ dateFrom: '2025-10-01', dateTo: '2026-10-02' });
        expect((fixture.nativeElement as HTMLElement).querySelector('input[type="password"]')).toBeNull();
    });

    it.each([
        { isEmailConfirmed: true, queryParams: { intent: 'set-password' }, hint: 'EXPORT_SET_PASSWORD' },
        { isEmailConfirmed: false, queryParams: { section: 'security' }, hint: 'EXPORT_VERIFY_EMAIL' },
    ])('offers setup instead of exporting for a passwordless account ($hint)', ({ isEmailConfirmed, queryParams, hint }) => {
        const { fixture, close } = setup({ sensitive: true }, false, isEmailConfirmed);
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const root: unknown = fixture.nativeElement;
        assert.instanceOf(root, HTMLElement);
        expect(root.querySelector('input[type="password"]')).toBeNull();
        expect(root.textContent).toContain(`CYCLE_TRACKING.${hint}`);
        submit(fixture);
        expect(close).toHaveBeenCalledExactlyOnceWith(null);
        expect(navigate).toHaveBeenCalledExactlyOnceWith(['/profile'], { queryParams });
    });

    it('keeps an overlong history open so the user can choose a smaller range', () => {
        const { fixture, close } = setup({ dateFrom: '2025-09-30' });
        submit(fixture);
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('CYCLE_TRACKING.EXPORT_RANGE_TOO_LONG');
    });

    it('requires a password before returning a sensitive range', () => {
        const { fixture, close, component } = setup({ sensitive: true });
        submit(fixture);
        expect(close).not.toHaveBeenCalled();
        component['model'].update(value => ({ ...value, currentPassword: 'test-password' }));
        fixture.detectChanges();
        submit(fixture);
        expect(close).toHaveBeenCalledExactlyOnceWith({ dateFrom: '2025-10-01', dateTo: '2026-10-02', currentPassword: 'test-password' });
    });

    it('returns no request when cancelled', () => {
        const { component, close } = setup({ sensitive: true });
        component['cancel']();
        expect(close).toHaveBeenCalledExactlyOnceWith(null);
    });
});
