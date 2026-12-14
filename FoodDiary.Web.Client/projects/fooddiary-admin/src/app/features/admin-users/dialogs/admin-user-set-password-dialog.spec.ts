import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { assert, beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../../src/testing/required-item';
import { provideAdminTranslateTesting } from '../../../../testing/admin-translate-testing';
import { AdminUsersService } from '../api/admin-users.service';
import { AdminUserSetPasswordDialogComponent } from './admin-user-set-password-dialog';

const user = {
    id: 'u1',
    email: 'user@example.com',
    username: 'alex',
    isActive: true,
    isEmailConfirmed: true,
    createdOnUtc: '2026-01-01T00:00:00Z',
    roles: [],
};

let component: AdminUserSetPasswordDialogComponent;
let fixture: ComponentFixture<AdminUserSetPasswordDialogComponent>;
let usersService: { setPassword: ReturnType<typeof vi.fn> };
let dialogRef: { close: ReturnType<typeof vi.fn> };

beforeEach(async () => {
    usersService = { setPassword: vi.fn() };
    dialogRef = { close: vi.fn() };
    usersService.setPassword.mockReturnValue(of(null));

    await TestBed.configureTestingModule({
        imports: [AdminUserSetPasswordDialogComponent],
        providers: [
            provideAdminTranslateTesting(),
            { provide: AdminUsersService, useValue: usersService },
            { provide: FdUiDialogRef, useValue: dialogRef },
            { provide: FD_UI_DIALOG_DATA, useValue: user },
        ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminUserSetPasswordDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
});

describe('Admin password validation through the form', () => {
    const PASSWORD_MAXIMUM = 256;
    const oversizedPassword = 'p'.repeat(PASSWORD_MAXIMUM + 1);

    it.each([
        { password: '       ', confirmation: '       ', lang: 'en', message: 'New password must be at least 6 characters.' },
        { password: '   five!  ', confirmation: '   five!  ', lang: 'en', message: 'New password must be at least 6 characters.' },
        { password: oversizedPassword, confirmation: oversizedPassword, lang: 'en', message: 'Use 256 characters or fewer' },
        { password: oversizedPassword, confirmation: oversizedPassword, lang: 'ru', message: 'Не больше 256 символов' },
        { password: 'test-password', confirmation: '', lang: 'en', message: 'Confirm password is required.' },
    ])('blocks the request and displays $message', async ({ password, confirmation, lang, message }) => {
        await firstValueFrom(TestBed.inject(TranslateService).use(lang));
        const element = fixture.nativeElement as HTMLElement;
        const inputs = element.querySelectorAll<HTMLInputElement>('input[type="password"]');
        for (const [index, value] of [password, confirmation].entries()) {
            requiredItem(inputs, index).value = value;
            requiredItem(inputs, index).dispatchEvent(new Event('input', { bubbles: true }));
        }
        fixture.detectChanges();
        const submit = element.querySelector('button[type="submit"]');
        assert.instanceOf(submit, HTMLButtonElement);
        submit.click();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(usersService.setPassword).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(element.textContent).toContain(message);
    });
});

describe('AdminUserSetPasswordDialogComponent', () => {
    it('should require a new password', () => {
        component['submit']();

        expect(usersService.setPassword).not.toHaveBeenCalled();
        expect(component['newPasswordError']()).toBe('ADMIN_USER.PASSWORD.REQUIRED');
    });

    it.each([
        {
            title: 'should validate minimum password length',
            password: '123',
            confirmation: '123',
            passwordError: 'ADMIN_USER.PASSWORD.TOO_SHORT',
            confirmationError: null,
        },
        {
            title: 'should validate password confirmation',
            password: 'NewPassword123!',
            confirmation: 'Different123!',
            passwordError: null,
            confirmationError: 'ADMIN_USER.PASSWORD.MISMATCH',
        },
    ])('$title', ({ password, confirmation, passwordError, confirmationError }) => {
        component['form'].newPassword().value.set(password);
        component['form'].confirmPassword().value.set(confirmation);
        component['submit']();

        expect(usersService.setPassword).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(component['newPasswordError']()).toBe(passwordError);
        expect(component['confirmPasswordError']()).toBe(confirmationError);
    });

    it('should set password and close with success', async () => {
        component['form'].newPassword().value.set(' NewPassword123! ');
        component['form'].confirmPassword().value.set(' NewPassword123! ');
        component['submit']();

        expect(usersService.setPassword).toHaveBeenCalledWith('u1', { newPassword: 'NewPassword123!' });
        await vi.waitFor(() => {
            expect(dialogRef.close).toHaveBeenCalledWith(true);
        });
    });

    it('should prevent native form submit when setting password', async () => {
        component['form'].newPassword().value.set('NewPassword123!');
        component['form'].confirmPassword().value.set('NewPassword123!');
        fixture.detectChanges();

        const form = (fixture.nativeElement as HTMLElement).querySelector('form');
        expect(form).not.toBeNull();

        const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
        const wasNotCancelled = form?.dispatchEvent(submitEvent);
        await fixture.whenStable();

        expect(wasNotCancelled).toBe(false);
        expect(submitEvent.defaultPrevented).toBe(true);
        expect(usersService.setPassword).toHaveBeenCalledWith('u1', { newPassword: 'NewPassword123!' });
    });

    it('should show submit error on failure', async () => {
        usersService.setPassword.mockReturnValueOnce(throwError(() => new Error('failed')));
        component['form'].newPassword().value.set('NewPassword123!');
        component['form'].confirmPassword().value.set('NewPassword123!');
        component['submit']();

        expect(dialogRef.close).not.toHaveBeenCalled();
        await vi.waitFor(() => {
            expect(component['submitError']()).toBe('ADMIN_USER.PASSWORD.ERROR');
        });
        expect(component['isSubmitting']()).toBe(false);
    });

    it('should close with false on cancel', () => {
        component['close']();

        expect(dialogRef.close).toHaveBeenCalledWith(false);
    });
});

describe('AdminUserSetPasswordDialogComponent pending saves', () => {
    it('locks both password fields and cancellation during a pending request, then permits retry', async () => {
        const pending = new Subject<null>();
        usersService.setPassword.mockReturnValueOnce(pending);
        component['formModel'].set({ newPassword: 'QaPassword123!', confirmPassword: 'QaPassword123!' });
        component['submit']();
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const controls = element.querySelectorAll('input');
        expect(controls).toHaveLength(2);
        for (const control of controls) {
            expect(control.disabled).toBe(true);
        }
        component['close']();
        expect(dialogRef.close).not.toHaveBeenCalled();

        pending.error(new Error('offline'));
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(element.querySelector<HTMLInputElement>('input')?.disabled).toBe(false);
        });
        expect(component['formModel']().newPassword).toBe('QaPassword123!');
        component['submit']();
        await vi.waitFor(() => {
            expect(dialogRef.close).toHaveBeenCalledWith(true);
        });
    });
});
