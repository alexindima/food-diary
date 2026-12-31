import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { computed, DestroyRef, inject, PLATFORM_ID, Service, signal } from '@angular/core';

import { environment } from '../../../../../../environments/environment';
import { BrowserSessionStateService } from '../../../../../shared/auth/browser-session-state.service';
import { type GoogleCodeRequest, GoogleIdentityService } from '../../../../../shared/auth/google-identity.service';
import { isMobileShellWindow } from '../../../../../shared/platform/mobile-shell-runtime';

type SocialLoginGoogleResult = {
    provider: 'google';
    result?: {
        idToken?: string | null;
    } | null;
};

type SocialLoginPlugin = {
    initialize: (options: { google: { webClientId: string } }) => Promise<void>;
    login: (options: { provider: 'google' }) => Promise<SocialLoginGoogleResult>;
};

type CapacitorPlugins = {
    SocialLogin?: SocialLoginPlugin;
};

type CapacitorWindow = Window & {
    Capacitor?: {
        Plugins?: CapacitorPlugins;
    };
};

@Service()
export class AuthGoogleManager {
    private readonly googleIdentityService = inject(GoogleIdentityService);
    private readonly session = inject(BrowserSessionStateService);
    private readonly document = inject(DOCUMENT);
    private readonly platformId = inject(PLATFORM_ID);
    private readonly destroyRef = inject(DestroyRef);
    private readonly clientId = environment.googleClientId ?? '';
    private readonly nativePlugin = signal<SocialLoginPlugin | null>(null);
    private requestCodeAsync: GoogleCodeRequest | null = null;
    private onCredential?: (credential: string) => void;
    private onUnavailable?: () => void;

    public readonly ready = signal(false);
    public readonly preparing = signal(false);
    public readonly busy = signal(false);
    public readonly usesAuthorizationCode = computed(() => this.nativePlugin() === null);

    public async initializeAsync(onCredential: (credential: string) => void, onUnavailable: () => void): Promise<void> {
        if (!isPlatformBrowser(this.platformId) || this.clientId.length === 0) {
            return;
        }

        this.onCredential = onCredential;
        this.onUnavailable = onUnavailable;
        const plugin = this.getNativePlugin();
        if (plugin !== undefined) {
            try {
                await plugin.initialize({ google: { webClientId: this.clientId } });
                this.nativePlugin.set(plugin);
            } catch {
                // A shell without an available plugin can still offer the web flow.
            }
        }
        // The popup exchange requires browser cookie transport. Mini Apps use Telegram bearer sessions.
        if (this.destroyRef.destroyed || (this.session.telegram && this.usesAuthorizationCode())) {
            return;
        }
        this.ready.set(true);
        if (this.usesAuthorizationCode()) {
            await this.prepareBrowserAsync();
        }
    }

    public start(): void {
        if (!this.ready() || this.busy() || this.preparing() || this.destroyRef.destroyed) {
            return;
        }
        void this.loginAsync();
    }

    private async prepareBrowserAsync(): Promise<void> {
        this.preparing.set(true);
        try {
            this.requestCodeAsync = await this.googleIdentityService.prepareCodeRequestAsync(this.clientId);
        } catch {
            this.requestCodeAsync = null;
        } finally {
            this.preparing.set(false);
        }
    }

    private getNativePlugin(): SocialLoginPlugin | undefined {
        const windowRef = this.document.defaultView as CapacitorWindow | null;
        return windowRef !== null && isMobileShellWindow(windowRef) ? windowRef.Capacitor?.Plugins?.SocialLogin : undefined;
    }

    private async requestCredentialAsync(plugin: SocialLoginPlugin | null): Promise<string | null> {
        if (plugin !== null) {
            const response = await plugin.login({ provider: 'google' });
            return response.result?.idToken ?? null;
        }
        if (this.requestCodeAsync === null) {
            void this.prepareBrowserAsync();
            this.onUnavailable?.();
            return null;
        }
        return this.requestCodeAsync();
    }

    private async loginAsync(): Promise<void> {
        const plugin = this.nativePlugin();
        this.busy.set(true);
        let credential: string | null;
        try {
            credential = await this.requestCredentialAsync(plugin);
        } catch {
            if (plugin === null && !this.destroyRef.destroyed) {
                this.onUnavailable?.();
            }
            return;
        } finally {
            this.busy.set(false);
        }
        if (credential !== null && credential.length > 0 && !this.destroyRef.destroyed) {
            this.onCredential?.(credential);
        }
    }
}
