import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { UserFacade } from '../../../../shared/lib/user.facade';
import { ChangePasswordDialogComponent, type ChangePasswordDialogData } from './change-password-dialog';

const PASSWORD_CONTRACT_MAX_LENGTH = 256;

let component: ChangePasswordDialogComponent;
let fixture: ComponentFixture<ChangePasswordDialogComponent>;
let userServiceSpy: { changePassword: ReturnType<typeof vi.fn>; setPassword: ReturnType<typeof vi.fn> };
let dialogRefSpy: { close: ReturnType<typeof vi.fn> };
let translateServiceSpy: TranslateService;

function configureComponent(dialogData: ChangePasswordDialogData | null = null): void {
    userServiceSpy = { changePassword: vi.fn(), setPassword: vi.fn() };
    dialogRefSpy = { close: vi.fn() };

    TestBed.configureTestingModule({
        imports: [ChangePasswordDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: UserFacade, useValue: userServiceSpy },
            { provide: FdUiDialogRef, useValue: dialogRefSpy },
            { provide: FD_UI_DIALOG_DATA, useValue: dialogData },
        ],
    });

    translateServiceSpy = TestBed.inject(TranslateService);
    vi.spyOn(translateServiceSpy, 'instant').mockImplementation((key: string | string[]) =>
        Array.isArray(key) ? requiredItem(key, 0) : key,
    );

    fixture = TestBed.createComponent(ChangePasswordDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
}

beforeEach(() => {
    configureComponent();
});

describe('ChangePasswordDialogComponent validation', () => {
    it('should validate required fields', () => {
        const { currentPassword, newPassword, confirmPassword } = component['form'];

        currentPassword().markAsTouched();
        newPassword().markAsTouched();
        confirmPassword().markAsTouched();

        expect(currentPassword().getError('required')).toBeDefined();
        expect(newPassword().getError('required')).toBeDefined();
        expect(confirmPassword().getError('required')).toBeDefined();
    });

    it('should validate newPassword minimum length', () => {
        const control = component['form'].newPassword;
        control().value.set('abc');
        control().markAsTouched();
        expect(control().getError('minLength')).toBeDefined();

        control().value.set('abcdef');
        expect(control().getError('minLength')).toBeUndefined();
    });

    it('should validate password match', () => {
        component['form'].newPassword().value.set('validPass1');
        component['form'].confirmPassword().value.set('differentPass');
        component['form'].confirmPassword().markAsTouched();

        expect(component['form'].confirmPassword().getError('matchField')).toBeDefined();

        component['form'].confirmPassword().value.set('validPass1');
        expect(component['form'].confirmPassword().getError('matchField')).toBeUndefined();
    });

    it.each(['currentPassword', 'newPassword', 'confirmPassword'] as const)('blocks an oversized %s before the API', async field => {
        component['formModel'].set({ currentPassword: 'current-password', newPassword: 'new-password', confirmPassword: 'new-password' });
        component['form'][field]().value.set('p'.repeat(PASSWORD_CONTRACT_MAX_LENGTH + 1));

        await component['submitAsync']();

        expect(component['form'][field]().getError('maxLength')).toBeDefined();
        expect(userServiceSpy.changePassword).not.toHaveBeenCalled();
    });

    it('accepts literal boundary passwords without trimming whitespace', async () => {
        const currentPassword = ` ${'p'.repeat(PASSWORD_CONTRACT_MAX_LENGTH - 2)} `;
        const newPassword = ` ${'q'.repeat(PASSWORD_CONTRACT_MAX_LENGTH - 2)} `;
        userServiceSpy.changePassword.mockReturnValue(of(true));
        component['formModel'].set({ currentPassword, newPassword, confirmPassword: newPassword });

        await component['submitAsync']();

        expect(userServiceSpy.changePassword).toHaveBeenCalledWith({ currentPassword, newPassword });
    });
});

describe('ChangePasswordDialogComponent submit', () => {
    it('should prevent native form submit when changing password', async () => {
        userServiceSpy.changePassword.mockReturnValue(of(true));

        component['form'].currentPassword().value.set('oldPass');
        component['form'].newPassword().value.set('newPass123');
        component['form'].confirmPassword().value.set('newPass123');
        fixture.detectChanges();

        const form = (fixture.nativeElement as HTMLElement).querySelector('form');
        expect(form).not.toBeNull();

        const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
        const wasNotCancelled = form?.dispatchEvent(submitEvent);
        await fixture.whenStable();

        expect(wasNotCancelled).toBe(false);
        expect(submitEvent.defaultPrevented).toBe(true);
        expect(userServiceSpy.changePassword).toHaveBeenCalledTimes(1);
    });

    it('should call changePassword on submit', () => {
        userServiceSpy.changePassword.mockReturnValue(of(true));

        component['form'].currentPassword().value.set('oldPass');
        component['form'].newPassword().value.set('newPass123');
        component['form'].confirmPassword().value.set('newPass123');
        component['onSubmit']();

        expect(userServiceSpy.changePassword).toHaveBeenCalledWith({
            currentPassword: 'oldPass',
            newPassword: 'newPass123',
        });
    });

    it('should close dialog on success', async () => {
        userServiceSpy.changePassword.mockReturnValue(of(true));

        component['form'].currentPassword().value.set('oldPass');
        component['form'].newPassword().value.set('newPass123');
        component['form'].confirmPassword().value.set('newPass123');
        component['onSubmit']();

        await vi.waitFor(() => {
            expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
        });
        expect(component['isSubmitting']()).toBe(false);
    });

    it('should handle error response from service returning false', async () => {
        userServiceSpy.changePassword.mockReturnValue(of(false));

        component['form'].currentPassword().value.set('oldPass');
        component['form'].newPassword().value.set('newPass123');
        component['form'].confirmPassword().value.set('newPass123');
        component['onSubmit']();

        expect(dialogRefSpy.close).not.toHaveBeenCalled();
        await vi.waitFor(() => {
            expect(component['passwordError']()).toBe('USER_MANAGE.CHANGE_PASSWORD_ERROR');
        });
        expect(component['isSubmitting']()).toBe(false);
    });

    it('should handle error response from service throwing', async () => {
        userServiceSpy.changePassword.mockReturnValue(throwError(() => new Error('network error')));

        component['form'].currentPassword().value.set('oldPass');
        component['form'].newPassword().value.set('newPass123');
        component['form'].confirmPassword().value.set('newPass123');
        component['onSubmit']();

        await vi.waitFor(() => {
            expect(component['passwordError']()).toBe('USER_MANAGE.CHANGE_PASSWORD_ERROR');
        });
        expect(component['isSubmitting']()).toBe(false);
    });

    it('should not submit when form is invalid', () => {
        component['form'].currentPassword().value.set('');
        component['onSubmit']();
        expect(userServiceSpy.changePassword).not.toHaveBeenCalled();
    });
});

describe('ChangePasswordDialogComponent exact password values', () => {
    it.each([true, false])('preserves whitespace when submitting (has password: %s)', async hasPassword => {
        TestBed.resetTestingModule();
        configureComponent({ hasPassword });
        userServiceSpy.changePassword.mockReturnValue(of(true));
        userServiceSpy.setPassword.mockReturnValue(of(true));
        const currentPassword = ' oldPass ';
        const newPassword = ' newPass123 ';
        component['form'].currentPassword().value.set(currentPassword);
        component['form'].newPassword().value.set(newPassword);
        component['form'].confirmPassword().value.set(newPassword);
        fixture.detectChanges();

        const form = (fixture.nativeElement as HTMLElement).querySelector('form');
        expect(form).not.toBeNull();
        form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await fixture.whenStable();

        if (hasPassword) {
            expect(userServiceSpy.changePassword).toHaveBeenCalledWith({ currentPassword, newPassword });
            expect(userServiceSpy.setPassword).not.toHaveBeenCalled();
        } else {
            expect(userServiceSpy.setPassword).toHaveBeenCalledWith({ newPassword });
            expect(userServiceSpy.changePassword).not.toHaveBeenCalled();
        }
    });
});

describe('ChangePasswordDialogComponent cancel and set password mode', () => {
    it('should not close dialog on cancel while submitting', () => {
        component['isSubmitting'].set(true);
        component['onCancel']();
        expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });

    it('should close dialog on cancel when not submitting', () => {
        component['onCancel']();
        expect(dialogRefSpy.close).toHaveBeenCalledWith(false);
    });

    it('should use setPassword mode when account has no password', async () => {
        TestBed.resetTestingModule();
        configureComponent({ hasPassword: false });

        expect(component['hasPassword']).toBe(false);

        userServiceSpy.setPassword.mockReturnValue(of(true));
        component['form'].newPassword().value.set('newPass123');
        component['form'].confirmPassword().value.set('newPass123');
        component['onSubmit']();

        expect(userServiceSpy.setPassword).toHaveBeenCalledWith({
            newPassword: 'newPass123',
        });
        expect(userServiceSpy.changePassword).not.toHaveBeenCalled();
        await vi.waitFor(() => {
            expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
        });
    });
});

describe('Rendered password change validation', () => {
    it('keeps the reuse error ahead of the length error and accepts a valid correction', async () => {
        const existingPassword = 'old';
        const nextPassword = 'corrected-test-password';
        writePassword('CURRENT_PASSWORD', existingPassword);
        writePassword('NEW_PASSWORD', existingPassword);
        writePassword('CONFIRM_NEW_PASSWORD', existingPassword);
        expect(newPasswordError()).toBe('USER_MANAGE.CHANGE_PASSWORD_SAME_ERROR');
        passwordButton('submit').click();
        expect(userServiceSpy.changePassword).not.toHaveBeenCalled();

        writePassword('NEW_PASSWORD', 'new');
        writePassword('CONFIRM_NEW_PASSWORD', 'new');
        expect(newPasswordError()).toBe('FORM_ERRORS.PASSWORD.MIN_LENGTH');
        passwordButton('submit').click();
        expect(userServiceSpy.changePassword).not.toHaveBeenCalled();

        writePassword('NEW_PASSWORD', nextPassword);
        writePassword('CONFIRM_NEW_PASSWORD', nextPassword);
        expect(newPasswordError()).toBeNull();
        userServiceSpy.changePassword.mockReturnValueOnce(of(true));
        passwordButton('submit').click();
        await vi.waitFor(() => {
            expect(dialogRefSpy.close).toHaveBeenCalledExactlyOnceWith(true);
        });
        expect(userServiceSpy.changePassword).toHaveBeenCalledExactlyOnceWith({
            currentPassword: existingPassword,
            newPassword: nextPassword,
        });
    });

    it('rejects reusing the current password and updates the error when the language changes', async () => {
        vi.restoreAllMocks();
        translateServiceSpy.setTranslation('en', { USER_MANAGE: { CHANGE_PASSWORD_SAME_ERROR: 'Choose a different password' } });
        translateServiceSpy.setTranslation('ru', { USER_MANAGE: { CHANGE_PASSWORD_SAME_ERROR: 'Выберите другой пароль' } });
        await firstValueFrom(translateServiceSpy.use('en'));
        fixture.detectChanges();
        writePassword('CURRENT_PASSWORD', 'same-test-password');
        writePassword('NEW_PASSWORD', 'same-test-password');
        writePassword('CONFIRM_NEW_PASSWORD', 'same-test-password');
        expect(newPasswordError()).toBe('Choose a different password');
        passwordButton('submit').click();
        expect(userServiceSpy.changePassword).not.toHaveBeenCalled();

        await firstValueFrom(translateServiceSpy.use('ru'));
        fixture.detectChanges();
        expect(newPasswordError()).toBe('Выберите другой пароль');

        writePassword('NEW_PASSWORD', 'new-test-password');
        writePassword('CONFIRM_NEW_PASSWORD', 'new-test-password');
        userServiceSpy.changePassword.mockReturnValueOnce(of(true));
        passwordButton('submit').click();
        await vi.waitFor(() => {
            expect(dialogRefSpy.close).toHaveBeenCalledExactlyOnceWith(true);
        });
        expect(userServiceSpy.changePassword).toHaveBeenCalledExactlyOnceWith({
            currentPassword: 'same-test-password',
            newPassword: 'new-test-password',
        });
    });
});

describe('Rendered first-password setup', () => {
    it.each(['rejected', 'unavailable'] as const)('preserves the form and supports retry when setup is %s', async failure => {
        TestBed.resetTestingModule();
        configureComponent({ hasPassword: false });
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelectorAll('input[type="password"]')).toHaveLength(2);
        expect(root.textContent).toContain('USER_MANAGE.SET_PASSWORD_HINT');
        writePassword('NEW_PASSWORD', 'first-test-password');
        writePassword('CONFIRM_NEW_PASSWORD', 'first-test-password');
        const request = new Subject<boolean>();
        userServiceSpy.setPassword.mockReturnValueOnce(request).mockReturnValueOnce(of(true));
        const submit = passwordButton('submit');
        submit.click();
        fixture.detectChanges();
        expect(root.querySelector('form')?.getAttribute('aria-busy')).toBe('true');
        submit.click();
        passwordButton('button').click();
        expect(userServiceSpy.setPassword).toHaveBeenCalledExactlyOnceWith({ newPassword: 'first-test-password' });
        expect(dialogRefSpy.close).not.toHaveBeenCalled();

        if (failure === 'rejected') {
            request.next(false);
            request.complete();
        } else {
            request.error(new Error('Password service unavailable'));
        }
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(root.querySelector('.change-password-dialog__submit-error')?.textContent).toContain('USER_MANAGE.SET_PASSWORD_ERROR');
        });
        expect(root.querySelector('form')?.getAttribute('aria-busy')).toBe('false');
        expect(passwordInput('NEW_PASSWORD').value).toBe('first-test-password');
        expect(userServiceSpy.changePassword).not.toHaveBeenCalled();

        submit.click();
        await vi.waitFor(() => {
            expect(dialogRefSpy.close).toHaveBeenCalledExactlyOnceWith(true);
        });
        expect(userServiceSpy.setPassword).toHaveBeenCalledTimes(2);
    });
});

function writePassword(field: string, value: string): void {
    const input = passwordInput(field);
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
}

function passwordInput(field: string): HTMLInputElement {
    const root = fixture.nativeElement as HTMLElement;
    const input = root.querySelector(`input[aria-label="USER_MANAGE.${field}"]`);
    if (!(input instanceof HTMLInputElement)) {
        throw new Error(`Expected the password field ${field}`);
    }
    return input;
}

function newPasswordError(): string | null {
    return (
        passwordInput('NEW_PASSWORD')
            .closest('.change-password-dialog__field')
            ?.querySelector('.change-password-dialog__error')
            ?.textContent.trim() ?? null
    );
}

function passwordButton(type: 'submit' | 'button'): HTMLButtonElement {
    const root = fixture.nativeElement as HTMLElement;
    const button = root.querySelector(`.change-password-dialog__footer button[type="${type}"]`);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Expected the password action ${type}`);
    }
    return button;
}
