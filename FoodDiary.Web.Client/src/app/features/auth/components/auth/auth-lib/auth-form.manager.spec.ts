import { TestBed } from '@angular/core/testing';
import type { LangChangeEvent } from '@ngx-translate/core';
import { TranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AUTH_PASSWORD_MIN_LENGTH } from '../../../../../shared/auth/auth.constants';
import { AuthFormManager } from './auth-form.manager';

const PASSWORD_CONTRACT_MAX_LENGTH = 256;

describe('AuthFormManager', () => {
    let languageChanges: Subject<LangChangeEvent>;
    let language: string;
    let manager: AuthFormManager;

    beforeEach(() => {
        languageChanges = new Subject<LangChangeEvent>();
        language = 'en';

        TestBed.configureTestingModule({
            providers: [
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string): string => `${language}:${key}`,
                        onLangChange: languageChanges.asObservable(),
                    } satisfies Pick<TranslateService, 'instant' | 'onLangChange'>,
                },
            ],
        });
        manager = TestBed.runInInjectionContext(
            () =>
                new AuthFormManager({
                    loginAsync: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
                    requestPasswordResetAsync: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
                }),
        );
    });

    it('recomputes translated field errors when the language changes', () => {
        manager.loginModel.update(value => ({
            ...value,
            password: 'a'.repeat(AUTH_PASSWORD_MIN_LENGTH - 1),
        }));
        manager.loginForm.password().markAsTouched();

        expect(manager.loginFieldErrors().password).toBe('en:FORM_ERRORS.PASSWORD.MIN_LENGTH');

        language = 'ru';
        languageChanges.next({ lang: 'ru', translations: {} });

        expect(manager.loginFieldErrors().password).toBe('ru:FORM_ERRORS.PASSWORD.MIN_LENGTH');
    });

    it('accepts the 256-character login boundary literally and rejects longer passwords', () => {
        const password = ` ${'p'.repeat(PASSWORD_CONTRACT_MAX_LENGTH - 2)} `;
        manager.loginModel.set({ email: 'user@example.test', password });

        expect(manager.loginForm().valid()).toBe(true);
        expect(manager.loginModel().password).toBe(password);
        manager.loginModel.update(value => ({ ...value, password: 'p'.repeat(PASSWORD_CONTRACT_MAX_LENGTH + 1) }));
        expect(manager.loginForm.password().getError('maxLength')).toBeDefined();
    });
});
