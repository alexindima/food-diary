import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID, Service } from '@angular/core';

import { getStringProperty, isRecord } from '../lib/unknown-value.utils';
import { isMobileShellWindow } from '../platform/mobile-shell-runtime';
import { BrowserSessionStateService } from './browser-session-state.service';
import type { PasskeyOptions, PasskeyProof } from './passkey.data';

@Service()
export class PasskeyBrowserService {
    private readonly session = inject(BrowserSessionStateService);
    private readonly view = isPlatformBrowser(inject(PLATFORM_ID)) ? inject(DOCUMENT).defaultView : null;

    public canManage(): boolean {
        const view = this.view;
        return view?.isSecureContext === true && !this.session.telegram && this.session.contextId() === null && !isMobileShellWindow(view);
    }

    public isSupported(): boolean {
        const view = this.view;
        return (
            view !== null &&
            this.canManage() &&
            typeof view.PublicKeyCredential === 'function' &&
            typeof view.navigator.credentials === 'object' &&
            typeof view.navigator.credentials.create === 'function' &&
            typeof view.navigator.credentials.get === 'function'
        );
    }

    public async supportsAutofillAsync(): Promise<boolean> {
        return (
            this.isSupported() &&
            typeof this.view?.PublicKeyCredential.isConditionalMediationAvailable === 'function' &&
            this.view.PublicKeyCredential.isConditionalMediationAvailable()
        );
    }

    public async registerAsync(options: PasskeyOptions, signal: AbortSignal): Promise<PasskeyProof> {
        const view = this.requireBrowser();
        const json: unknown = JSON.parse(options.optionsJson);
        if (!isCreationOptions(json)) {
            throw new Error('Invalid passkey creation options');
        }
        const publicKey: PublicKeyCredentialCreationOptions =
            typeof view.PublicKeyCredential.parseCreationOptionsFromJSON === 'function'
                ? view.PublicKeyCredential.parseCreationOptionsFromJSON(json)
                : {
                      challenge: decode(json.challenge),
                      rp: json.rp,
                      user: { ...json.user, id: decode(json.user.id) },
                      pubKeyCredParams: json.pubKeyCredParams,
                      authenticatorSelection: json.authenticatorSelection,
                      excludeCredentials: json.excludeCredentials?.map(descriptor),
                      timeout: json.timeout,
                  };
        const credential = await view.navigator.credentials.create({ publicKey, signal });
        return this.serialize(options.state, credential);
    }

    public async signInAsync(options: PasskeyOptions, conditional: boolean, signal: AbortSignal): Promise<PasskeyProof> {
        const view = this.requireBrowser();
        const json: unknown = JSON.parse(options.optionsJson);
        if (!isRequestOptions(json)) {
            throw new Error('Invalid passkey request options');
        }
        const publicKey: PublicKeyCredentialRequestOptions =
            typeof view.PublicKeyCredential.parseRequestOptionsFromJSON === 'function'
                ? view.PublicKeyCredential.parseRequestOptionsFromJSON(json)
                : {
                      challenge: decode(json.challenge),
                      rpId: json.rpId,
                      allowCredentials: json.allowCredentials?.map(descriptor),
                      userVerification: 'required',
                      timeout: json.timeout,
                  };
        const credential = await view.navigator.credentials.get({ publicKey, signal, mediation: conditional ? 'conditional' : 'optional' });
        return this.serialize(options.state, credential);
    }

    private requireBrowser(): Window & typeof globalThis {
        if (this.view === null || !this.isSupported()) {
            throw new Error('Passkeys unavailable');
        }
        return this.view;
    }

    private serialize(state: string, credential: Credential | null): PasskeyProof {
        const view = this.requireBrowser();
        if (!(credential instanceof view.PublicKeyCredential)) {
            throw new Error('Missing passkey');
        }
        // Browsers with WebAuthn Level 2 need explicit base64url conversion of binary response fields.
        if (typeof credential.toJSON === 'function') {
            return { state, credentialJson: JSON.stringify(credential.toJSON()) };
        }
        const response = credential.response;
        const clientDataJSON = encode(response.clientDataJSON);
        const base = {
            id: credential.id,
            rawId: encode(credential.rawId),
            type: credential.type,
            authenticatorAttachment: credential.authenticatorAttachment,
            clientExtensionResults: credential.getClientExtensionResults(),
        };
        if (response instanceof view.AuthenticatorAttestationResponse) {
            const data = {
                clientDataJSON,
                attestationObject: encode(response.attestationObject),
                transports: typeof response.getTransports === 'function' ? response.getTransports() : [],
            };
            return { state, credentialJson: JSON.stringify({ ...base, response: data }) };
        }
        if (!(response instanceof view.AuthenticatorAssertionResponse)) {
            throw new Error('Invalid passkey response');
        }
        const data = {
            clientDataJSON,
            authenticatorData: encode(response.authenticatorData),
            signature: encode(response.signature),
            userHandle: response.userHandle === null ? null : encode(response.userHandle),
        };
        return { state, credentialJson: JSON.stringify({ ...base, response: data }) };
    }
}

function isRequestOptions(value: unknown): value is PublicKeyCredentialRequestOptionsJSON {
    return typeof getStringProperty(value, 'challenge') === 'string';
}

function isCreationOptions(value: unknown): value is PublicKeyCredentialCreationOptionsJSON {
    return (
        isRecord(value) &&
        typeof value['challenge'] === 'string' &&
        isRecord(value['rp']) &&
        typeof getStringProperty(value['user'], 'id') === 'string' &&
        Array.isArray(value['pubKeyCredParams'])
    );
}

function descriptor(value: PublicKeyCredentialDescriptorJSON): PublicKeyCredentialDescriptor {
    return { id: decode(value.id), type: 'public-key' };
}

function decode(value: string): Uint8Array<ArrayBuffer> {
    return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), char => Number(char.codePointAt(0)));
}

function encode(value: ArrayBuffer): string {
    return btoa(Array.from(new Uint8Array(value), byte => String.fromCodePoint(byte)).join(''))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/=+$/u, '');
}
