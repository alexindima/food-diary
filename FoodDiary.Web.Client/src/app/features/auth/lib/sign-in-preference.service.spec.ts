import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { SignInPreferenceService } from './sign-in-preference.service';

describe('SignInPreferenceService', () => {
    it('reads only supported providers and clears quick sign-in when email succeeds', () => {
        const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
        TestBed.configureTestingModule({ providers: [{ provide: BrowserStorageService, useValue: storage }] });
        const preference = TestBed.inject(SignInPreferenceService);
        storage.getItem.mockReturnValue('unknown');
        expect(preference.read()).toBeNull();
        for (const method of ['google', 'telegram', 'facebook', 'passkey'] as const) {
            preference.remember(method);
            expect(storage.setItem).toHaveBeenLastCalledWith('local', 'fd.auth.lastMethod', method);
            storage.getItem.mockReturnValue(method);
            expect(preference.read()).toBe(method);
        }
        preference.remember('email');
        expect(storage.removeItem).toHaveBeenCalledExactlyOnceWith('local', 'fd.auth.lastMethod');
    });
});
