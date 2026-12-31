import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, type Mock, onTestFinished, vi } from 'vitest';

import { environment } from '../../../../../../environments/environment';
import { BrowserSessionStateService } from '../../../../../shared/auth/browser-session-state.service';
import { type GoogleCodeRequest, GoogleIdentityService } from '../../../../../shared/auth/google-identity.service';
import { AuthGoogleManager } from './auth-google.manager';

const originalGoogleClient = environment.googleClientId;
const clientId = 'google-client-id';
const onCredential = vi.fn();
const unavailable = vi.fn();
const requestCode = vi.fn<GoogleCodeRequest>();
const prepare = vi.fn<GoogleIdentityService['prepareCodeRequestAsync']>();

beforeEach(() => {
    environment.googleClientId = clientId;
    vi.resetAllMocks();
    prepare.mockResolvedValue(requestCode);
    TestBed.configureTestingModule({
        providers: [
            AuthGoogleManager,
            { provide: BrowserSessionStateService, useValue: { telegram: false } },
            { provide: GoogleIdentityService, useValue: { prepareCodeRequestAsync: prepare } },
        ],
    });
});

afterEach(() => {
    environment.googleClientId = originalGoogleClient;
});

describe('AuthGoogleManager web sign-in', () => {
    it.each(['missing client', 'server', 'Telegram Mini App'])('avoids loading Google with %s', async reason => {
        if (reason === 'server') {
            TestBed.overrideProvider(PLATFORM_ID, { useValue: 'server' });
        } else if (reason === 'Telegram Mini App') {
            TestBed.overrideProvider(BrowserSessionStateService, { useValue: { telegram: true } });
        } else {
            environment.googleClientId = undefined;
        }
        const manager = TestBed.inject(AuthGoogleManager);
        await manager.initializeAsync(onCredential, unavailable);
        manager.start();
        expect(manager.ready()).toBe(false);
        expect(prepare).not.toHaveBeenCalled();
    });

    it('opens a single popup on click, then releases the busy guard before submitting the code', async () => {
        const manager = TestBed.inject(AuthGoogleManager);
        const pending = new Subject<string>();
        requestCode.mockReturnValue(firstValueFrom(pending));
        onCredential.mockImplementation(() => {
            expect(manager.busy()).toBe(false);
        });
        await manager.initializeAsync(onCredential, unavailable);
        expect(manager.ready()).toBe(true);
        expect(manager.usesAuthorizationCode()).toBe(true);
        expect(prepare).toHaveBeenCalledExactlyOnceWith(clientId);
        expect(requestCode).not.toHaveBeenCalled();
        manager.start();
        manager.start();
        expect(requestCode).toHaveBeenCalledOnce();
        expect(manager.busy()).toBe(true);
        pending.next('code');
        await vi.waitFor(() => {
            expect(onCredential).toHaveBeenCalledExactlyOnceWith('code');
        });
        expect(unavailable).not.toHaveBeenCalled();
    });

    it('makes cancellation silent and allows retry after popup failure', async () => {
        const manager = TestBed.inject(AuthGoogleManager);
        requestCode.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('blocked'));
        await manager.initializeAsync(onCredential, unavailable);
        manager.start();
        await vi.waitFor(() => {
            expect(manager.busy()).toBe(false);
        });
        expect(unavailable).not.toHaveBeenCalled();
        manager.start();
        await vi.waitFor(() => {
            expect(unavailable).toHaveBeenCalledOnce();
        });
        expect(manager.busy()).toBe(false);
        expect(onCredential).not.toHaveBeenCalled();
    });
});

describe('AuthGoogleManager SDK preparation', () => {
    it('ignores early clicks until the SDK is ready without starting a second load or reporting a popup error', async () => {
        const pending = new Subject<GoogleCodeRequest>();
        requestCode.mockResolvedValueOnce(null);
        prepare.mockReturnValueOnce(firstValueFrom(pending));
        const manager = TestBed.inject(AuthGoogleManager);
        const loading = manager.initializeAsync(onCredential, unavailable);
        expect(manager.preparing()).toBe(true);
        manager.start();
        expect(prepare).toHaveBeenCalledOnce();
        expect(requestCode).not.toHaveBeenCalled();
        expect(unavailable).not.toHaveBeenCalled();
        pending.next(requestCode);
        await loading;
        expect(manager.preparing()).toBe(false);
        manager.start();
        expect(requestCode).toHaveBeenCalledOnce();
        await vi.waitFor(() => {
            expect(manager.busy()).toBe(false);
        });
    });

    it('keeps the button when the script fails and retries loading without automatically opening a popup', async () => {
        prepare.mockRejectedValueOnce(new Error('offline'));
        const manager = TestBed.inject(AuthGoogleManager);
        await manager.initializeAsync(onCredential, unavailable);
        expect(manager.ready()).toBe(true);
        manager.start();
        expect(unavailable).toHaveBeenCalledOnce();
        expect(prepare).toHaveBeenCalledTimes(2);
        expect(requestCode).not.toHaveBeenCalled();
    });
});

describe('AuthGoogleManager popup lifetime', () => {
    it.each([true, false])('ignores a late popup after closing the dialog (rejected %s)', async rejected => {
        const pending = new Subject<string>();
        requestCode.mockReturnValue(firstValueFrom(pending));
        const manager = TestBed.inject(AuthGoogleManager);
        await manager.initializeAsync(onCredential, unavailable);
        manager.start();
        TestBed.resetTestingModule();
        if (rejected) {
            pending.error(new Error('closed'));
        } else {
            pending.next('late');
        }
        await vi.waitFor(() => {
            expect(manager.busy()).toBe(false);
        });
        manager.start();
        expect(requestCode).toHaveBeenCalledOnce();
        expect(onCredential).not.toHaveBeenCalled();
        expect(unavailable).not.toHaveBeenCalled();
    });
});

describe('AuthGoogleManager mobile shell', () => {
    it('keeps the ID token flow and allows another tap after cancellation or missing token', async () => {
        const { initialize, login } = nativeGoogle();
        login
            .mockRejectedValueOnce(new Error('cancelled'))
            .mockResolvedValueOnce({ provider: 'google', result: null })
            .mockResolvedValueOnce({ provider: 'google', result: { idToken: '' } })
            .mockResolvedValueOnce({ provider: 'google', result: { idToken: 'native-token' } });
        const manager = TestBed.inject(AuthGoogleManager);
        await manager.initializeAsync(onCredential, unavailable);
        expect(initialize).toHaveBeenCalledExactlyOnceWith({ google: { webClientId: clientId } });
        expect(manager.usesAuthorizationCode()).toBe(false);
        expect(prepare).not.toHaveBeenCalled();
        manager.start();
        await vi.waitFor(() => {
            expect(manager.busy()).toBe(false);
        });
        manager.start();
        await vi.waitFor(() => {
            expect(manager.busy()).toBe(false);
        });
        manager.start();
        await vi.waitFor(() => {
            expect(manager.busy()).toBe(false);
        });
        manager.start();
        await vi.waitFor(() => {
            expect(onCredential).toHaveBeenCalledExactlyOnceWith('native-token');
        });
        expect(unavailable).not.toHaveBeenCalled();
    });

    it.each([true, false])('offers web sign-in when native is unavailable (installed %s)', async hasPlugin => {
        const { initialize } = nativeGoogle({ hasPlugin });
        initialize.mockRejectedValueOnce(new Error('not supported'));
        const manager = TestBed.inject(AuthGoogleManager);
        await manager.initializeAsync(onCredential, unavailable);
        expect(prepare).toHaveBeenCalledExactlyOnceWith(clientId);
        expect(manager.usesAuthorizationCode()).toBe(true);
    });

    it('avoids the web fallback if the owner is destroyed during plugin initialization', async () => {
        const { initialize } = nativeGoogle();
        const pending = new Subject<void>();
        initialize.mockReturnValue(firstValueFrom(pending));
        const manager = TestBed.inject(AuthGoogleManager);
        const initialization = manager.initializeAsync(onCredential, unavailable);
        TestBed.resetTestingModule();
        pending.error(new Error('unavailable'));
        await initialization;
        expect(prepare).not.toHaveBeenCalled();
        expect(manager.ready()).toBe(false);
    });
});

type NativeResult = { provider: 'google'; result?: { idToken: string } | null };
function nativeGoogle({ hasPlugin = true } = {}): {
    initialize: Mock<(options: { google: { webClientId: string } }) => Promise<void>>;
    login: Mock<(options: { provider: 'google' }) => Promise<NativeResult>>;
} {
    const initialize = vi.fn<(options: { google: { webClientId: string } }) => Promise<void>>().mockResolvedValue(undefined);
    const login = vi.fn<(options: { provider: 'google' }) => Promise<NativeResult>>();
    const original = Object.getOwnPropertyDescriptor(window, 'Capacitor');
    Object.defineProperty(window, 'Capacitor', {
        configurable: true,
        value: { isNativePlatform: (): boolean => true, Plugins: hasPlugin ? { SocialLogin: { initialize, login } } : {} },
    });
    onTestFinished(() => {
        if (original === undefined) {
            Reflect.deleteProperty(window, 'Capacitor');
        } else {
            Object.defineProperty(window, 'Capacitor', original);
        }
    });
    return { initialize, login };
}
