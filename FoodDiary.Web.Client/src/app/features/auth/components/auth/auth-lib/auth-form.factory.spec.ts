import { describe, expect, it } from 'vitest';

import {
    createEmptyLoginFieldErrors,
    createEmptyPasswordResetFieldErrors,
    createLoginFormModel,
    createPasswordResetFormModel,
} from './auth-form.factory';

describe('auth form factory', () => {
    it('should create login form model defaults', () => {
        expect(createLoginFormModel()).toEqual({
            email: '',
            password: '',
        });
    });

    it('should create password reset form model defaults', () => {
        expect(createPasswordResetFormModel()).toEqual({ email: '' });
    });

    it('should create empty field error maps', () => {
        expect(createEmptyLoginFieldErrors()).toEqual({ email: null, password: null });
        expect(createEmptyPasswordResetFieldErrors()).toEqual({ email: null });
    });
});
