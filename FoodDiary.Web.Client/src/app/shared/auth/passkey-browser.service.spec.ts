import { DOCUMENT } from '@angular/common';
import { signal } from '@angular/core';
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

describe('Passkey browser adapter', () => {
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

    it('converts WebAuthn binary fields for browsers without JSON helpers', async () => {
        const { service, view, credentials } = setup();
        const maxByte = 255;
        const urlSafePrefix = 251;
        const expectedChallenge = Uint8Array.from([0, maxByte]);
        const credentialBytes = Uint8Array.from([urlSafePrefix, maxByte]);
        class LegacyAttestation {
            public readonly clientDataJSON = Uint8Array.of(1).buffer;
            public readonly attestationObject = credentialBytes.buffer;
        }
        class LegacyCredential {
            public readonly id = 'AQ';
            public readonly rawId = Uint8Array.of(1).buffer;
            public readonly type = 'public-key';
            public readonly response = new LegacyAttestation();
            public getClientExtensionResults(): object {
                return {};
            }
        }
        Object.assign(view, { PublicKeyCredential: LegacyCredential, AuthenticatorAttestationResponse: LegacyAttestation });
        credentials.create.mockResolvedValue(new LegacyCredential());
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
            response: { attestationObject: '-_8', clientDataJSON: 'AQ' },
        });
    });
});
