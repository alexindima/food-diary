import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, vi } from 'vitest';

import { provideAdminTranslateTesting } from '../../../../testing/admin-translate-testing';
import { DEFAULT_ADMIN_USERS_COLUMNS } from '../models/admin-users-table.models';
import { AdminUsersColumnsDialogComponent } from './admin-users-columns-dialog';

function openColumnsDialog(): {
    fixture: ComponentFixture<AdminUsersColumnsDialogComponent>;
    close: ReturnType<typeof vi.fn>;
} {
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideAdminTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: DEFAULT_ADMIN_USERS_COLUMNS },
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    });
    const fixture = TestBed.createComponent(AdminUsersColumnsDialogComponent);
    fixture.detectChanges();
    return { fixture, close };
}

function byButton(fixture: ComponentFixture<AdminUsersColumnsDialogComponent>, name: string): HTMLButtonElement {
    const root = fixture.nativeElement as HTMLElement;
    const match = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        button => (button.getAttribute('aria-label') ?? button.textContent.trim()) === name,
    );
    if (match === undefined) {
        throw new Error(`Missing dialog button: ${name}`);
    }
    return match;
}

describe('Account table columns dialog', () => {
    it('moves a column, hides another and returns the edited layout only on save', () => {
        const { fixture, close } = openColumnsDialog();
        const toggles = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
        const [account, username] = toggles;
        expect(account.disabled).toBe(true);
        username.click();
        byButton(fixture, 'Move Registered up').click();
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();

        byButton(fixture, 'Save').click();
        expect(close).toHaveBeenCalledExactlyOnceWith([
            { id: 'account', visible: true },
            { id: 'username', visible: false },
            { id: 'roles', visible: true },
            { id: 'lastLogin', visible: true },
            { id: 'lastActive', visible: true },
            { id: 'registered', visible: true },
            { id: 'confirmed', visible: true },
        ]);
        expect(DEFAULT_ADMIN_USERS_COLUMNS.at(-1)?.id).toBe('registered');
    });

    it('resets the draft layout and discards it on cancel', () => {
        const { fixture, close } = openColumnsDialog();
        expect(byButton(fixture, 'Move Account up').disabled).toBe(true);
        expect(byButton(fixture, 'Move Registered down').disabled).toBe(true);
        byButton(fixture, 'Move Account down').click();
        fixture.detectChanges();
        expect(byButton(fixture, 'Move Account up').disabled).toBe(false);
        byButton(fixture, 'Reset columns').click();
        fixture.detectChanges();
        expect(byButton(fixture, 'Move Account up').disabled).toBe(true);
        byButton(fixture, 'Cancel').click();
        expect(close).toHaveBeenCalledExactlyOnceWith();
    });
});
