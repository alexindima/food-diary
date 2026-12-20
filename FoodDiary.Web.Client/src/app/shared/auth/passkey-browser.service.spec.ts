import { DOCUMENT } from '@angular/common';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { BrowserSessionStateService } from './browser-session-state.service';
import { PasskeyBrowserService } from './passkey-browser.service';

class ModernCredential {
    public static readonly parseCreationOptionsFromJSON = vi.fn(() => ({ challenge: 'native-create' }));
    public static readonly parseRequestOptionsFromJSON = vi.fn(() => ({ challenge: 'native-get' }));
    public static readonly isConditionalMediationAvailable = vi.fn().mockResolvedValue(true);

    public toJSON(): object {
        return { id: 'credential', response: {} };
    }
}

const MAX_BYTE = 0xff;
const URL_SAFE_PREFIX = 0xfb;

class LegacyAttestation {
    public readonly clientDataJSON = Uint8Array.of(1).buffer;
    public readonly attestationObject = Uint8Array.from([URL_SAFE_PREFIX, MAX_BYTE]).buffer;
}

class LegacyAssertion {
    public readonly clientDataJSON = Uint8Array.of(1).buffer;
    public readonly authenticatorData = Uint8Array.of(0, MAX_BYTE).buffer;
    public readonly signature = Uint8Array.of(URL_SAFE_PREFIX, MAX_BYTE).buffer;
    public constructor(public readonly userHandle: ArrayBuffer | null) {}
}

class LegacyCredential {
    public readonly id = 'AQ';
    public readonly rawId = Uint8Array.of(1).buffer;
    public readonly type = 'public-key';
    public constructor(public readonly response: { clientDataJSON: ArrayBuffer }) {}

    public getClientExtensionResults(): object {
        return {};
    }
}

const challenge = 'AP8';
const options = {
    state: 'attempt',
    optionsJson: JSON.stringify({
        challenge,
        rp: { name: 'Food Diary' },
        user: { id: 'AQ', name: 'user', displayName: 'user' },
        excludeCredentials: [{ id: '-_8', type: 'public-key' }],
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    }),
};

function setup(): {
    service: PasskeyBrowserService;
    session: { telegram: boolean; contextId: ReturnType<typeof signal<string | null>> };
    view: { isSecureContext: boolean };
    credentials: { create: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> };
} {
    const credentials = {
        create: vi.fn().mockResolvedValue(new ModernCredential()),
        get: vi.fn().mockResolvedValue(new ModernCredential()),
    };
    const session = { telegram: false, contextId: signal<string | null>(null) };
    const view = {
        isSecureContext: true,
        location: { protocol: 'https:', hostname: 'fooddiary.club' },
        navigator: { credentials },
        PublicKeyCredential: ModernCredential,
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: DOCUMENT, useValue: { defaultView: view } },
            { provide: BrowserSessionStateService, useValue: session },
        ],
    });
    return { service: TestBed.inject(PasskeyBrowserService), session, view, credentials };
}

function setupLegacy(): ReturnType<typeof setup> {
    const context = setup();
    Object.assign(context.view, {
        PublicKeyCredential: LegacyCredential,
        AuthenticatorAttestationResponse: LegacyAttestation,
        AuthenticatorAssertionResponse: LegacyAssertion,
    });
    return context;
}

describe('Passkey browser adapter', () => {
    it('keeps browser prompts unavailable during server rendering', async () => {
        TestBed.configureTestingModule({
            providers: [
                { provide: PLATFORM_ID, useValue: 'server' },
                { provide: BrowserSessionStateService, useValue: { telegram: false, contextId: signal(null) } },
            ],
        });
        const service = TestBed.inject(PasskeyBrowserService);
        expect(service.canManage()).toBe(false);
        await expect(service.supportsAutofillAsync()).resolves.toBe(false);
        await expect(service.registerAsync(options, new AbortController().signal)).rejects.toThrow('Passkeys unavailable');
    });

    it('exposes WebAuthn only to secure, ordinary browser sessions', () => {
        const { service, session, view } = setup();
        expect(service.isSupported()).toBe(true);
        session.contextId.set('impersonation');
        expect(service.isSupported()).toBe(false);
        session.contextId.set(null);
        session.telegram = true;
        expect(service.isSupported()).toBe(false);
        session.telegram = false;
        view.isSecureContext = false;
        expect(service.isSupported()).toBe(false);
    });

    it('lets the browser encode both ceremonies and returns only the signed credential plus opaque state', async () => {
        const { service, credentials } = setup();
        const abort = new AbortController();
        const proof = { state: options.state, credentialJson: JSON.stringify(new ModernCredential()) };
        await expect(service.supportsAutofillAsync()).resolves.toBe(true);
        await expect(service.registerAsync(options, abort.signal)).resolves.toEqual(proof);
        expect(credentials.create).toHaveBeenCalledWith({ publicKey: { challenge: 'native-create' }, signal: abort.signal });
        await expect(service.signInAsync(options, true, abort.signal)).resolves.toEqual(proof);
        expect(credentials.get).toHaveBeenCalledWith({
            publicKey: { challenge: 'native-get' },
            mediation: 'conditional',
            signal: abort.signal,
        });
    });

    it('rejects incomplete options before starting either ceremony', async () => {
        const { service, credentials } = setup();
        const abort = new AbortController();
        await expect(service.registerAsync({ ...options, optionsJson: JSON.stringify({ challenge }) }, abort.signal)).rejects.toThrow(
            'Invalid passkey creation options',
        );
        await expect(service.signInAsync({ ...options, optionsJson: '{}' }, false, abort.signal)).rejects.toThrow(
            'Invalid passkey request options',
        );
        expect(credentials.create).not.toHaveBeenCalled();
        expect(credentials.get).not.toHaveBeenCalled();
    });

    it('discards a browser response if the session enters impersonation during the prompt', async () => {
        const { service, session } = setup();
        const proof = service.signInAsync(options, false, new AbortController().signal);
        session.contextId.set('impersonation');
        await expect(proof).rejects.toThrow('Passkeys unavailable');
    });
});

describe('Legacy WebAuthn responses', () => {
    it('does not submit a missing credential or an unknown legacy response', async () => {
        const { service, credentials } = setupLegacy();
        const abort = new AbortController();
        credentials.get
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(new LegacyCredential({ clientDataJSON: Uint8Array.of(1).buffer }));
        await expect(service.signInAsync(options, false, abort.signal)).rejects.toThrow('Missing passkey');
        await expect(service.signInAsync(options, false, abort.signal)).rejects.toThrow('Invalid passkey response');
    });

    it.each([null, Uint8Array.of(1).buffer])(
        'preserves the nullable user handle and signed bytes on legacy sign-in with %s',
        async userHandle => {
            const { service, credentials } = setupLegacy();
            const abort = new AbortController();
            const request = { challenge, rpId: 'fooddiary.club', allowCredentials: [{ id: '-_8', type: 'public-key' }] };
            credentials.get.mockResolvedValue(new LegacyCredential(new LegacyAssertion(userHandle)));
            const proof = await service.signInAsync({ state: 'login', optionsJson: JSON.stringify(request) }, false, abort.signal);

            expect(credentials.get).toHaveBeenCalledExactlyOnceWith({
                publicKey: {
                    challenge: Uint8Array.of(0, MAX_BYTE),
                    rpId: request.rpId,
                    userVerification: 'required',
                    allowCredentials: [{ id: Uint8Array.of(URL_SAFE_PREFIX, MAX_BYTE), type: 'public-key' }],
                },
                mediation: 'optional',
                signal: abort.signal,
            });
            expect(proof.state).toBe('login');
            expect(JSON.parse(proof.credentialJson)).toMatchObject({
                rawId: 'AQ',
                response: {
                    clientDataJSON: 'AQ',
                    authenticatorData: 'AP8',
                    signature: '-_8',
                    userHandle: userHandle === null ? null : 'AQ',
                },
            });
        },
    );

    it.each([false, true])('converts legacy attestation bytes with transport discovery available: %s', async supportsTransports => {
        const { service, credentials } = setupLegacy();
        const expectedChallenge = Uint8Array.of(0, MAX_BYTE);
        const credentialBytes = Uint8Array.of(URL_SAFE_PREFIX, MAX_BYTE);
        const response = new LegacyAttestation();
        if (supportsTransports) {
            Object.assign(response, { getTransports: () => ['internal'] });
        }
        credentials.create.mockResolvedValue(new LegacyCredential(response));
        const proof = await service.registerAsync(options, new AbortController().signal);
        expect(credentials.create.mock.calls).toMatchObject([
            [
                {
                    publicKey: {
                        challenge: expectedChallenge,
                        user: { id: Uint8Array.of(1) },
                        excludeCredentials: [{ id: credentialBytes, type: 'public-key' }],
                    },
                },
            ],
        ]);
        expect(JSON.parse(proof.credentialJson)).toMatchObject({
            rawId: 'AQ',
            response: { attestationObject: '-_8', clientDataJSON: 'AQ', transports: supportsTransports ? ['internal'] : [] },
        });
    });
});
