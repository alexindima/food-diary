import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID, Service } from '@angular/core';
import { ActivatedRoute, type ParamMap } from '@angular/router';
import { catchError, defer, distinctUntilChanged, firstValueFrom, map, type Observable, of, switchMap, tap } from 'rxjs';

import { AuthService } from '../../services/auth.service';
import { FacebookAuthService } from '../api/facebook-auth.service';
import { LocalizationService } from '../i18n/localization.service';
import { isRecord } from '../lib/unknown-value.utils';
import { BrowserStorageService } from '../platform/browser-storage.service';
import { BrowserWindowService } from '../platform/browser-window.service';
import { isMobileShellWindow } from '../platform/mobile-shell-runtime';
import { PwaInstallService } from '../service-worker/pwa-install.service';
import { AuthCookieSessionService } from './auth-cookie-session.service';
import { BrowserSessionStateService } from './browser-session-state.service';
import { FacebookCallbackService } from './facebook-callback.service';

const pendingKey = 'fooddiary.facebook.pending';
type Login = { rememberMe: boolean; returnUrl: string | null };
type Pending = Login & { state: string; owner: string | null };
type Outcome = { kind: 'linked' | 'cancelled' | 'failed' | 'invalid' } | { kind: 'login'; returnUrl: string | null };

@Service()
export class FacebookAuthorizationService {
    private readonly view = isPlatformBrowser(inject(PLATFORM_ID)) ? inject(DOCUMENT).defaultView : null;
    private readonly api = inject(FacebookAuthService);
    private readonly auth = inject(AuthService);
    private readonly browser = inject(BrowserWindowService);
    private readonly route = inject(ActivatedRoute);
    private readonly session = inject(BrowserSessionStateService);
    private readonly storage = inject(BrowserStorageService);
    private readonly callback = inject(FacebookCallbackService);
    private readonly cookies = inject(AuthCookieSessionService);
    private readonly localization = inject(LocalizationService);
    private readonly pwa = inject(PwaInstallService);

    public enabled(): Observable<boolean> {
        return this.inPreview(() => this.api.enabled(), false);
    }

    public status(): Observable<boolean | null> {
        return this.inPreview(() => this.api.status(), null);
    }

    // Temporary UI preview. The OAuth callback always has its own clean URL.
    private inPreview<T>(request: () => Observable<T>, hidden: T): Observable<T> {
        if (!this.supported()) {
            return of(hidden);
        }
        return this.route.queryParamMap.pipe(
            map(isFacebookPreview),
            distinctUntilChanged(),
            switchMap(preview => (preview ? request().pipe(catchError(() => of(hidden))) : of(hidden))),
        );
    }

    public start(intent: Login | 'link'): Observable<void> {
        return defer(() => {
            const owner = this.auth.getUserId();
            const link = intent === 'link';
            if (!this.supported() || !isFacebookPreview(this.route.snapshot.queryParamMap) || link !== (owner !== null)) {
                throw new Error('Facebook sign-in unavailable');
            }
            const returnUrl = link ? null : intent.returnUrl;
            const rememberMe = !link && (intent.rememberMe || this.pwa.shouldRememberSession());
            return this.api.start(link).pipe(
                map(value => {
                    const url = new URL(value);
                    const state = singleParameter(url.searchParams, 'state');
                    if (
                        state === null ||
                        url.protocol !== 'https:' ||
                        url.origin !== 'https://www.facebook.com' ||
                        url.username !== '' ||
                        url.password !== '' ||
                        !isFacebookPreview(this.route.snapshot.queryParamMap) ||
                        owner !== this.auth.getUserId()
                    ) {
                        throw new Error('Invalid Facebook authorization');
                    }
                    const pending: Pending = { state, owner, rememberMe, returnUrl };
                    this.storage.setJson('session', pendingKey, pending);
                    if (this.storage.getItem('session', pendingKey) !== JSON.stringify(pending)) {
                        throw new Error('Session storage unavailable');
                    }
                    this.browser.navigateCurrentTab(url.href);
                }),
            );
        });
    }

    private takePending(response: URLSearchParams | null): Pending | null {
        const pending = this.storage.getJson('session', pendingKey);
        this.storage.removeItem('session', pendingKey);
        if (
            response === null ||
            !this.supported() ||
            !isPending(pending) ||
            this.storage.getItem('session', pendingKey) !== null ||
            pending.state !== singleParameter(response, 'state') ||
            pending.owner !== this.auth.getUserId()
        ) {
            return null;
        }
        return pending;
    }

    public async completeAsync(): Promise<Outcome> {
        const response = this.callback.take();
        const pending = this.takePending(response);
        if (response === null || pending === null) {
            return { kind: 'invalid' };
        }
        if (response.has('error')) {
            return providerFailure(response);
        }
        const code = singleParameter(response, 'code');
        if (code === null) {
            return { kind: 'invalid' };
        }
        if (pending.owner !== null) {
            const userId = await firstValueFrom(this.api.link(code, pending.state));
            return { kind: userId === pending.owner && userId === this.auth.getUserId() ? 'linked' : 'invalid' };
        }
        const startedAt = Date.now();
        const session = await firstValueFrom(
            this.cookies.run(() =>
                this.api.login(code, pending.state, pending.rememberMe).pipe(
                    tap(result => {
                        this.auth.acceptExternalAuthentication(result, pending.rememberMe, startedAt);
                    }),
                ),
            ),
        );
        await this.localization.applyLanguagePreferenceAsync(session.user.language);
        await this.localization.loadApplicationTranslationsAsync();
        return { kind: 'login', returnUrl: localDestination(pending.returnUrl) };
    }

    private supported(): boolean {
        return this.view !== null && !isMobileShellWindow(this.view) && !this.session.telegram && this.session.contextId() === null;
    }
}

function isFacebookPreview(params: ParamMap): boolean {
    const values = params.getAll('preview');
    return values.length === 1 && values[0] === 'facebook';
}

function providerFailure(response: URLSearchParams): Outcome {
    const error = singleParameter(response, 'error');
    if (error === 'access_denied') {
        return { kind: 'cancelled' };
    }
    return { kind: error !== null && !response.has('code') ? 'failed' : 'invalid' };
}

function localDestination(path: string | null): string | null {
    return path?.startsWith('/') === true && !path.startsWith('//') && !path.includes('\\') ? path : null;
}

function singleParameter(query: URLSearchParams, name: string): string | null {
    const values = query.getAll(name);
    const [value] = values;
    return value !== undefined && values.length === 1 && value.trim().length > 0 ? value : null;
}

function isPending(value: unknown): value is Pending {
    return (
        isRecord(value) &&
        typeof value['state'] === 'string' &&
        (value['owner'] === null || typeof value['owner'] === 'string') &&
        typeof value['rememberMe'] === 'boolean' &&
        (value['returnUrl'] === null || typeof value['returnUrl'] === 'string')
    );
}
