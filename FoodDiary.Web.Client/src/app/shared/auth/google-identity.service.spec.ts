import { PLATFORM_ID, type Renderer2, RendererFactory2, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AppThemeName } from '../../theme/app-theme.config';
import { ThemeService } from '../theme/theme.service';
import { GoogleIdentityService } from './google-identity.service';

const CLIENT_ID = 'google-client-id';
const UPDATED_CLIENT_ID = 'updated-client-id';
const CREDENTIAL = 'credential-token';

type GoogleIdentityApiMock = {
    initialize: ReturnType<typeof vi.fn<GoogleIdentityApi['initialize']>>;
    renderButton: ReturnType<typeof vi.fn<GoogleIdentityApi['renderButton']>>;
} & GoogleIdentityApi;

type GoogleIdentityApi = {
    initialize: (config: { client_id: string; callback: (response: { credential?: string | null }) => void }) => void;
    renderButton: (element: HTMLElement, options: Record<string, unknown>) => void;
};

type PopupConfig = {
    callback: (response: { code?: string; error?: string }) => void;
    error_callback: (response: { type: string }) => void;
};

const googleWindow = window as Window & {
    google?: {
        accounts?: {
            id?: GoogleIdentityApi;
            oauth2?: { initCodeClient: (config: PopupConfig) => { requestCode: () => void } };
        };
    };
};

describe('GoogleIdentityService browser authorization', () => {
    beforeEach(resetGoogleIdentityTestState);
    afterEach(resetGoogleIdentityTestState);
    it('prepares OAuth without prompting, requests one code on click and ignores a duplicate callback', async () => {
        const service = setupBrowserService();
        const requestCode = vi.fn();
        const initCodeClient = vi.fn((config: PopupConfig) => ({
            requestCode: (): void => {
                requestCode();
                config.callback({ code: 'first-code' });
                config.callback({ code: 'duplicate' });
            },
        }));
        const ready = service.prepareCodeRequestAsync(CLIENT_ID);
        googleWindow.google = { accounts: { oauth2: { initCodeClient } } };
        getGoogleScript().onload?.(new Event('load'));
        const request = await ready;
        expect(initCodeClient).not.toHaveBeenCalled();
        const result = request();
        expect(requestCode).toHaveBeenCalledOnce();
        expect(initCodeClient).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                client_id: CLIENT_ID,
                scope: 'openid email profile',
                ux_mode: 'popup',
                select_account: true,
                include_granted_scopes: false,
            }),
        );
        await expect(result).resolves.toBe('first-code');
    });

    it('distinguishes cancellations from provider and popup failures', async () => {
        const service = setupBrowserService();
        const initCodeClient = vi.fn((_config: PopupConfig) => ({ requestCode: vi.fn() }));
        const ready = service.prepareCodeRequestAsync(CLIENT_ID);
        googleWindow.google = { accounts: { oauth2: { initCodeClient } } };
        getGoogleScript().onload?.(new Event('load'));
        const request = await ready;
        const respondAsync = async (respondTo: (config: PopupConfig) => void): Promise<string | null> => {
            const result = request();
            const config = initCodeClient.mock.calls.at(-1)?.[0];
            if (config === undefined) {
                throw new Error('Missing popup config');
            }
            respondTo(config);
            return result;
        };
        await expect(
            respondAsync(config => {
                config.callback({ error: 'access_denied' });
            }),
        ).resolves.toBeNull();
        await expect(
            respondAsync(config => {
                config.error_callback({ type: 'popup_closed' });
            }),
        ).resolves.toBeNull();
        await expect(
            respondAsync(config => {
                config.callback({});
            }),
        ).rejects.toThrow('Google authorization failed');
        await expect(
            respondAsync(config => {
                config.callback({ error: 'invalid_request' });
            }),
        ).rejects.toThrow('Google authorization failed');
        await expect(
            respondAsync(config => {
                config.error_callback({ type: 'popup_failed_to_open' });
            }),
        ).rejects.toThrow('Google authorization failed');
    });

    it('rejects a loaded SDK without the OAuth client', async () => {
        const ready = setupBrowserService().prepareCodeRequestAsync(CLIENT_ID);
        getGoogleScript().onload?.(new Event('load'));
        await expect(ready).rejects.toThrow('Google authorization unavailable');
    });
});

describe('GoogleIdentityService browser initialization', () => {
    let googleIdentityApi: GoogleIdentityApiMock;

    beforeEach(() => {
        resetGoogleIdentityTestState();
        googleIdentityApi = createGoogleIdentityApiMock();
    });

    afterEach(() => {
        resetGoogleIdentityTestState();
        vi.restoreAllMocks();
    });

    it('loads Google script and initializes client once script resolves', async () => {
        const service = setupBrowserService();
        const callback = vi.fn();

        const initialized = service.initializeAsync({ clientId: CLIENT_ID, callback });
        const script = getGoogleScript();
        googleWindow.google = { accounts: { id: googleIdentityApi } };
        script.onload?.(new Event('load'));
        await initialized;

        expect(script.async).toBe(true);
        expect(script.defer).toBe(true);
        expect(googleIdentityApi.initialize).toHaveBeenCalledWith(
            expect.objectContaining({
                client_id: CLIENT_ID,
                ux_mode: 'popup',
                auto_select: false,
                cancel_on_tap_outside: true,
            }),
        );
    });

    it('forwards non-empty credential to the latest callback for the same client', async () => {
        const service = setupBrowserService();
        const firstCallback = vi.fn();
        const latestCallback = vi.fn();

        const initialized = service.initializeAsync({ clientId: CLIENT_ID, callback: firstCallback });
        googleWindow.google = { accounts: { id: googleIdentityApi } };
        getGoogleScript().onload?.(new Event('load'));
        await initialized;

        await service.initializeAsync({ clientId: CLIENT_ID, callback: latestCallback });
        const initializeConfig = googleIdentityApi.initialize.mock.calls.at(-1)?.[0] as {
            callback: (response: { credential?: string | null }) => void;
        };
        initializeConfig.callback({ credential: CREDENTIAL });
        initializeConfig.callback({ credential: '' });
        initializeConfig.callback({ credential: null });
        initializeConfig.callback({});

        expect(googleIdentityApi.initialize).toHaveBeenCalledTimes(1);
        expect(firstCallback).not.toHaveBeenCalled();
        expect(latestCallback).toHaveBeenCalledOnce();
        expect(latestCallback).toHaveBeenCalledWith(CREDENTIAL);
    });
});

describe('GoogleIdentityService browser controls', () => {
    let googleIdentityApi: GoogleIdentityApiMock;

    beforeEach(() => {
        resetGoogleIdentityTestState();
        googleIdentityApi = createGoogleIdentityApiMock();
    });

    afterEach(() => {
        resetGoogleIdentityTestState();
        vi.restoreAllMocks();
    });

    it('renders the account linking button when Google API is available', () => {
        const service = setupBrowserService();
        const target = document.createElement('div');
        googleWindow.google = { accounts: { id: googleIdentityApi } };

        service.renderButton(target, 'filled_blue');

        expect(googleIdentityApi.renderButton).toHaveBeenCalledWith(
            target,
            expect.objectContaining({
                theme: 'filled_blue',
                shape: 'pill',
                locale: 'en',
            }),
        );
    });

    it('uses the dark Google button and keeps the iframe backdrop transparent on dark pages', () => {
        const theme = signal<AppThemeName>('dark');
        const service = setupBrowserService(theme);
        const target = document.createElement('div');
        googleWindow.google = { accounts: { id: googleIdentityApi } };

        service.renderButton(target, 'filled_blue', 'ru');

        expect(googleIdentityApi.renderButton).toHaveBeenLastCalledWith(
            target,
            expect.objectContaining({ theme: 'filled_black', locale: 'ru' }),
        );
        expect(target.style.getPropertyValue('color-scheme')).toBe('light only');

        theme.set('ocean');
        service.renderButton(target, 'filled_blue', 'ru');

        expect(googleIdentityApi.renderButton).toHaveBeenLastCalledWith(
            target,
            expect.objectContaining({ theme: 'filled_blue', locale: 'ru' }),
        );
    });
});

describe('GoogleIdentityService browser script errors', () => {
    beforeEach(() => {
        resetGoogleIdentityTestState();
    });

    afterEach(() => {
        resetGoogleIdentityTestState();
        vi.restoreAllMocks();
    });

    it('keeps the local sign-in fallback and uses a late SDK without reloading the script', async () => {
        const service = setupBrowserService();
        const callback = vi.fn();
        const initialized = service.initializeAsync({ clientId: CLIENT_ID, callback });
        const unavailable = expect(initialized).rejects.toThrow('Google Identity Services unavailable');
        const script = getGoogleScript();
        script.dispatchEvent(new Event('load'));
        await unavailable;

        const target = document.createElement('div');
        const fallback = document.createElement('span');
        fallback.textContent = 'Sign in with email';
        target.append(fallback);
        service.renderButton(target);
        expect(target.firstElementChild).toBe(fallback);

        const googleApi = createGoogleIdentityApiMock();
        googleWindow.google = { accounts: { id: googleApi } };
        await service.initializeAsync({ clientId: CLIENT_ID, callback });
        expect(document.head.querySelectorAll('script[src="https://accounts.google.com/gsi/client"]')).toHaveLength(1);
        expect(getGoogleScript()).toBe(script);
        expect(googleApi.initialize).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ client_id: CLIENT_ID }));

        service.renderButton(target);
        expect(target.textContent).toBe('');
        expect(googleApi.renderButton).toHaveBeenCalledExactlyOnceWith(target, expect.objectContaining({ theme: 'outline' }));
        expect(callback).not.toHaveBeenCalled();
    });
    it('rejects initialization when Google script fails to load', async () => {
        const service = setupBrowserService();

        const initialized = service.initializeAsync({ clientId: UPDATED_CLIENT_ID, callback: vi.fn() });
        getGoogleScript().onerror?.(new Event('error'));

        await expect(initialized).rejects.toThrow('Failed to load Google Identity script');
    });

    it('can initialize on a later visit after a shared script load failure', async () => {
        const service = setupBrowserService();
        const options = { clientId: CLIENT_ID, callback: vi.fn() };
        const failed = Promise.all([
            expect(service.initializeAsync(options)).rejects.toThrow('Failed to load Google Identity script'),
            expect(service.initializeAsync(options)).rejects.toThrow('Failed to load Google Identity script'),
        ]);
        const interruptedScript = getGoogleScript();
        expect(document.head.querySelectorAll('script[src="https://accounts.google.com/gsi/client"]')).toHaveLength(1);
        interruptedScript.dispatchEvent(new Event('error'));
        await failed;

        const retried = service.initializeAsync(options).catch(() => 'failed');
        const replacement = getGoogleScript();
        expect(replacement).not.toBe(interruptedScript);
        expect(interruptedScript.isConnected).toBe(false);
        expect(document.head.querySelectorAll('script[src="https://accounts.google.com/gsi/client"]')).toHaveLength(1);

        const googleApi = createGoogleIdentityApiMock();
        googleWindow.google = { accounts: { id: googleApi } };
        replacement.dispatchEvent(new Event('load'));

        await expect(retried).resolves.toBeUndefined();
        expect(googleApi.initialize).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ client_id: CLIENT_ID }));
        expect(options.callback).not.toHaveBeenCalled();
    });
});

describe('GoogleIdentityService server guards', () => {
    beforeEach(() => {
        TestBed.resetTestingModule();
        delete googleWindow.google;
    });

    afterEach(() => {
        delete googleWindow.google;
    });

    it('throws during initialization and ignores UI methods outside browser platform', async () => {
        const service = setupServerService();
        const googleApi = createGoogleIdentityApiMock();
        googleWindow.google = { accounts: { id: googleApi } };

        await expect(service.initializeAsync({ clientId: CLIENT_ID, callback: vi.fn() })).rejects.toThrow(
            'Google Identity Services are only available in the browser',
        );

        await expect(service.prepareCodeRequestAsync(CLIENT_ID)).rejects.toThrow(
            'Google Identity Services are only available in the browser',
        );
        service.renderButton(document.createElement('div'));

        expect(googleApi.renderButton).not.toHaveBeenCalled();
    });
});

function setupBrowserService(theme = signal<AppThemeName>('ocean')): GoogleIdentityService {
    TestBed.configureTestingModule({
        providers: [GoogleIdentityService, { provide: ThemeService, useValue: { theme } }],
    });

    return TestBed.inject(GoogleIdentityService);
}

function setupServerService(): GoogleIdentityService {
    TestBed.configureTestingModule({
        providers: [
            GoogleIdentityService,
            { provide: PLATFORM_ID, useValue: 'server' },
            { provide: RendererFactory2, useValue: createRendererFactoryMock() },
        ],
    });

    return TestBed.inject(GoogleIdentityService);
}

function resetGoogleIdentityTestState(): void {
    TestBed.resetTestingModule();
    document.head.querySelectorAll('script[src="https://accounts.google.com/gsi/client"]').forEach(script => {
        script.remove();
    });
    delete googleWindow.google;
}

function createGoogleIdentityApiMock(): GoogleIdentityApiMock {
    return {
        initialize: vi.fn<GoogleIdentityApi['initialize']>(),
        renderButton: vi.fn<GoogleIdentityApi['renderButton']>(),
    };
}

function createRendererFactoryMock(): { createRenderer: () => Pick<Renderer2, 'appendChild' | 'setAttribute' | 'setProperty'> } {
    return {
        createRenderer: () => ({
            appendChild: vi.fn(),
            setAttribute: vi.fn(),
            setProperty: vi.fn(),
        }),
    };
}

function getGoogleScript(): HTMLScriptElement {
    const script = document.head.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    if (script === null) {
        throw new Error('Expected Google Identity script to be appended');
    }

    return script;
}
