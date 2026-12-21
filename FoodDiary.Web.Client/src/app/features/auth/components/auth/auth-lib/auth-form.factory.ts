import type { LoginFieldErrors, LoginFormValues, PasswordResetFieldErrors, PasswordResetFormValues } from './auth.types';

export function createLoginFormModel(): LoginFormValues {
    return {
        email: '',
        password: '',
    };
}

export function createPasswordResetFormModel(): PasswordResetFormValues {
    return {
        email: '',
    };
}

export function createEmptyLoginFieldErrors(): LoginFieldErrors {
    return {
        email: null,
        password: null,
    };
}

export function createEmptyPasswordResetFieldErrors(): PasswordResetFieldErrors {
    return {
        email: null,
    };
}
