import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { NEVER, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideAdminTranslateTesting } from '../../../../testing/admin-translate-testing';
import { AdminUsersService } from '../api/admin-users.service';
import { AdminUserEditDialogComponent } from './admin-user-edit-dialog';

let component: AdminUserEditDialogComponent;
let fixture: ComponentFixture<AdminUserEditDialogComponent>;
let usersService: { updateUser: ReturnType<typeof vi.fn> };
let dialogRef: { close: ReturnType<typeof vi.fn> };

const user = {
    id: 'u1',
    email: 'user@example.com',
    language: 'en',
    isActive: true,
    isEmailConfirmed: false,
    createdOnUtc: '2026-01-01T00:00:00Z',
    roles: ['Admin'],
};

async function setupDialogAsync(account: Omit<typeof user, 'language'> & { language?: string | null } = user): Promise<void> {
    usersService = { updateUser: vi.fn() };
    dialogRef = { close: vi.fn() };
    usersService.updateUser.mockReturnValue(of(user));

    await TestBed.configureTestingModule({
        imports: [AdminUserEditDialogComponent],
        providers: [
            provideAdminTranslateTesting(),
            { provide: AdminUsersService, useValue: usersService },
            { provide: FdUiDialogRef, useValue: dialogRef },
            { provide: FD_UI_DIALOG_DATA, useValue: account },
        ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminUserEditDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
}

function clickSave(): void {
    const element = fixture.nativeElement as HTMLElement;
    const save = [...element.querySelectorAll('button')].find(button => button.textContent.trim() === 'Save');
    if (save === undefined) {
        throw new Error('Expected the Save button.');
    }
    save.click();
}

function checkbox(name: string): HTMLInputElement {
    const control = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(`#admin-user-edit-${name}`);
    if (control === null) {
        throw new Error(`Expected the ${name} checkbox.`);
    }
    return control;
}

function toggleCheckbox(name: string): void {
    checkbox(name).click();
    fixture.detectChanges();
}

describe('AdminUserEditDialogComponent', () => {
    beforeEach(async () => {
        await setupDialogAsync();
    });

    it('should close with false on cancel', () => {
        component['close']();
        expect(dialogRef.close).toHaveBeenCalledWith(false);
    });

    it('should save and close with true on success', () => {
        component['formModel'].update(value => ({ ...value, isEmailConfirmed: true, language: 'ru' }));
        component['save']();

        expect(usersService.updateUser).toHaveBeenCalledWith('u1', {
            isEmailConfirmed: true,
            language: 'ru',
        });
        expect(dialogRef.close).toHaveBeenCalledWith(true);
    });

    it('sends an empty list when clearing the last role and explicitly disabling the account', () => {
        toggleCheckbox('role-Admin');
        toggleCheckbox('is-active');
        clickSave();

        expect(usersService.updateUser).toHaveBeenCalledExactlyOnceWith('u1', { roles: [], isActive: false });
    });

    it('shows the assigned roles and saves a replacement when the number of roles stays the same', () => {
        expect(checkbox('role-Admin').checked).toBe(true);
        expect(checkbox('role-Support').checked).toBe(false);

        toggleCheckbox('role-Support');
        expect(checkbox('role-Admin').checked).toBe(true);
        expect(checkbox('role-Support').checked).toBe(true);

        toggleCheckbox('role-Admin');
        expect(checkbox('role-Admin').checked).toBe(false);
        expect(checkbox('role-Support').checked).toBe(true);

        clickSave();
        expect(usersService.updateUser).toHaveBeenCalledExactlyOnceWith('u1', { roles: ['Support'] });
    });

    it('closes without writing when every change was reverted', () => {
        toggleCheckbox('role-Support');
        toggleCheckbox('role-Support');
        clickSave();

        expect(usersService.updateUser).not.toHaveBeenCalled();
        expect(dialogRef.close).toHaveBeenCalledWith(false);
    });
});

describe('Admin edit dialog pending saves and retries', () => {
    beforeEach(async () => {
        await setupDialogAsync();
    });

    it('should not submit twice while save is running', () => {
        usersService.updateUser.mockReturnValueOnce(NEVER);
        component['toggleRole']('Support');

        component['save']();
        component['save']();

        expect(usersService.updateUser).toHaveBeenCalledTimes(1);
        expect(component['isSaving']()).toBe(true);
    });

    it('detaches a pending save when its dialog is destroyed', () => {
        const pending = new Subject<typeof user>();
        usersService.updateUser.mockReturnValueOnce(pending);
        toggleCheckbox('role-Support');
        clickSave();
        expect(pending.observed).toBe(true);

        fixture.destroy();
        expect(pending.observed).toBe(false);
        pending.next(user);
        expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it('locks account fields, role changes and dismissal until a pending save fails', () => {
        const pending = new Subject<typeof user>();
        usersService.updateUser.mockReturnValueOnce(pending);
        component['form'].language().value.set('ru');
        component['save']();
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const controls = element.querySelectorAll('input');
        expect(controls).toHaveLength(2 + component['roles'].length);
        for (const control of controls) {
            expect(control.disabled).toBe(true);
        }
        expect(element.querySelector<HTMLButtonElement>('fd-ui-select button')?.disabled).toBe(true);
        expect(element.querySelector<HTMLButtonElement>('.fd-ui-dialog__close-button')?.disabled).toBe(true);
        component['toggleRole']('Support');
        component['close']();
        expect(component['formModel']().roles).not.toContain('Support');
        expect(dialogRef.close).not.toHaveBeenCalled();

        pending.error(new Error('offline'));
        fixture.detectChanges();
        expect(element.querySelector<HTMLInputElement>('input')?.disabled).toBe(false);
        expect(component['formModel']().isActive).toBe(true);
        expect(component['saveFailed']()).toBe(true);
    });

    it('preserves edits after a failed save, shows the error and allows retry', () => {
        usersService.updateUser.mockReturnValueOnce(throwError(() => new Error('save failed')));
        component['toggleRole']('Support');

        component['save']();

        fixture.detectChanges();
        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(component['isSaving']()).toBe(false);
        expect(component['formModel']().roles).toContain('Support');
        expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain(
            'Could not save the account. Your edits are preserved. Try again.',
        );

        component['save']();
        expect(usersService.updateUser).toHaveBeenLastCalledWith('u1', expect.objectContaining({ roles: ['Admin', 'Support'] }));
        expect(dialogRef.close).toHaveBeenCalledWith(true);
        expect(component['saveFailed']()).toBe(false);
    });
});

describe('Admin edit dialog account changes', () => {
    it('changes only language after restoring the original flags and role set in a different order', async () => {
        await setupDialogAsync({ ...user, roles: ['Premium', 'Support'] });
        toggleCheckbox('role-Premium');
        toggleCheckbox('role-Premium');
        toggleCheckbox('is-active');
        toggleCheckbox('is-active');
        toggleCheckbox('is-email-confirmed');
        toggleCheckbox('is-email-confirmed');
        component['form'].language().value.set('ru');
        clickSave();

        expect(usersService.updateUser).toHaveBeenCalledExactlyOnceWith('u1', { language: 'ru' });
    });

    it('sends reactivation and removing email confirmation without replacing roles', async () => {
        await setupDialogAsync({ ...user, isActive: false, isEmailConfirmed: true });
        toggleCheckbox('is-active');
        toggleCheckbox('is-email-confirmed');
        clickSave();

        expect(usersService.updateUser).toHaveBeenCalledExactlyOnceWith('u1', { isActive: true, isEmailConfirmed: false });
    });
});

describe('Admin edit dialog language', () => {
    it.each([
        { language: undefined, label: 'English' },
        { language: null, label: 'English' },
        { language: '  ', label: 'English' },
        { language: 'de-DE', label: 'English' },
        { language: ' EN-GB ', label: 'English' },
        { language: 'ru', label: 'Russian' },
        { language: ' RU-RU ', label: 'Russian' },
    ])('renders $label for $language without overwriting the stored language on unrelated edits', async ({ language, label }) => {
        await setupDialogAsync({ ...user, language });
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('fd-ui-select button')?.textContent).toContain(label);
        element.querySelector<HTMLInputElement>('#admin-user-edit-is-email-confirmed')?.click();
        clickSave();

        expect(usersService.updateUser).toHaveBeenCalledExactlyOnceWith('u1', { isEmailConfirmed: true });
        expect(dialogRef.close).toHaveBeenCalledWith(true);
    });
});
