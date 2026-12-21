import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID, RendererFactory2, RendererStyleFlags2, Service, signal } from '@angular/core';

import { ThemeService } from '../theme/theme.service';

type GoogleInitOptions = {
    clientId: string;
    callback: (credential: string) => void;
};

type GoogleIdentityApi = {
    initialize: (config: {
        client_id: string;
        callback: (response: { credential?: string | null }) => void;
        ux_mode?: 'popup' | 'redirect';
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
    }) => void;
    renderButton: (element: HTMLElement, options: Record<string, unknown>) => void;
};

type GoogleAuthorizationApi = {
    initCodeClient: (options: {
        client_id: string;
        scope: string;
        ux_mode: 'popup';
        select_account: boolean;
        include_granted_scopes: boolean;
        callback: (response: { code?: string; error?: string }) => void;
        error_callback: (error: { type: string }) => void;
    }) => { requestCode: () => void };
};

type GoogleIdentityWindow = Window & {
    google?: {
        accounts?: {
            id?: GoogleIdentityApi;
            oauth2?: GoogleAuthorizationApi;
        };
    };
};

export type GoogleCodeRequest = () => Promise<string | null>;

@Service()
export class GoogleIdentityService {
    private readonly document = inject(DOCUMENT);
    private readonly platformId = inject(PLATFORM_ID);
    private readonly renderer = inject(RendererFactory2).createRenderer(null, null);
    private readonly themeService = inject(ThemeService);
    private readonly isBrowser = isPlatformBrowser(this.platformId);
    private readonly scriptUrl = 'https://accounts.google.com/gsi/client';
    private readonly scriptLoaded = signal<boolean>(false);
    private initializationPromise: Promise<void> | null = null;
    private initializedClientId: string | null = null;
    private callback: ((credential: string) => void) | null = null;

    public async initializeAsync(options: GoogleInitOptions): Promise<void> {
        if (!this.isBrowser) {
            throw new Error('Google Identity Services are only available in the browser');
        }

        if (this.initializedClientId === options.clientId && this.callback !== null) {
            this.callback = options.callback;
            return;
        }

        await this.loadScriptAsync();

        const googleIdentity = this.getGoogleIdentityApi();
        if (googleIdentity === undefined) {
            throw new Error('Google Identity Services unavailable');
        }

        this.callback = options.callback;
        googleIdentity.initialize({
            client_id: options.clientId,
            callback: response => {
                if (response.credential !== null && response.credential !== undefined && response.credential.length > 0) {
                    this.callback?.(response.credential);
                }
            },
            ux_mode: 'popup',
            auto_select: false,
            cancel_on_tap_outside: true,
        });

        this.initializedClientId = options.clientId;
    }

    public renderButton(target: HTMLElement, theme: 'outline' | 'filled_blue' = 'outline', locale = 'en'): void {
        if (!this.isBrowser) {
            return;
        }

        const googleIdentity = this.getGoogleIdentityApi();
        if (googleIdentity === undefined) {
            return;
        }

        // A dark embedding color scheme makes the light Google document paint an opaque canvas.
        this.renderer.setStyle(target, 'color-scheme', 'only light', RendererStyleFlags2.DashCase);
        this.renderer.setProperty(target, 'textContent', '');
        googleIdentity.renderButton(target, {
            type: 'standard',
            size: 'large',
            theme: this.themeService.theme() === 'dark' ? 'filled_black' : theme,
            text: 'continue_with',
            shape: 'pill',
            logo_alignment: 'left',
            locale,
        });
    }

    public async prepareCodeRequestAsync(clientId: string): Promise<GoogleCodeRequest> {
        if (!this.isBrowser) {
            throw new Error('Google Identity Services are only available in the browser');
        }
        await this.loadScriptAsync();
        const authorization = (this.document.defaultView as GoogleIdentityWindow | null)?.google?.accounts?.oauth2;
        if (authorization === undefined) {
            throw new Error('Google authorization unavailable');
        }
        // Keep requestCode synchronous with the user's click. Each popup owns its callbacks.
        return async () =>
            new Promise<string | null>((resolve, reject) => {
                const fail = (): void => {
                    reject(new Error('Google authorization failed'));
                };
                authorization
                    .initCodeClient({
                        client_id: clientId,
                        scope: 'openid email profile',
                        ux_mode: 'popup',
                        select_account: true,
                        include_granted_scopes: false,
                        callback: response => {
                            if (response.error === 'access_denied') {
                                resolve(null);
                            } else if (response.error !== undefined || response.code === undefined || response.code.length === 0) {
                                fail();
                            } else {
                                resolve(response.code);
                            }
                        },
                        error_callback: error => {
                            if (error.type === 'popup_closed') {
                                resolve(null);
                            } else {
                                fail();
                            }
                        },
                    })
                    .requestCode();
            });
    }

    private async loadScriptAsync(): Promise<void> {
        if (this.scriptLoaded()) {
            return;
        }
        this.initializationPromise ??= new Promise<void>((resolve, reject) => {
            const script = this.document.createElement('script');
            this.renderer.setAttribute(script, 'src', this.scriptUrl);
            this.renderer.setProperty(script, 'async', true);
            this.renderer.setProperty(script, 'defer', true);
            script.onload = (): void => {
                this.scriptLoaded.set(true);
                resolve();
            };
            script.onerror = (): void => {
                script.remove();
                reject(new Error('Failed to load Google Identity script'));
            };
            this.renderer.appendChild(this.document.head, script);
        }).catch((error: unknown) => {
            this.initializationPromise = null;
            throw error;
        });
        return this.initializationPromise;
    }

    private getGoogleIdentityApi(): GoogleIdentityApi | undefined {
        const windowRef = this.document.defaultView as GoogleIdentityWindow | null;
        return windowRef?.google?.accounts?.id;
    }
}
