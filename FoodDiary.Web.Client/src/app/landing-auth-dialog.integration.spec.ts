import { type HttpInterceptorFn, HttpResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { getDebugNode, signal } from '@angular/core';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { environment } from '../environments/environment';
import { stubScrollIntoView } from '../testing/dom-testing';
import { provideTranslateTesting } from '../testing/translate-testing.module';
import { TelegramAuthService } from './features/auth/api/telegram-auth.service';
import { AuthComponent } from './features/auth/components/auth/auth';
import { AuthGoogleManager } from './features/auth/components/auth/auth-lib/auth-google.manager';
import { PublicAuthDialogService } from './features/public/lib/public-auth-dialog.service';
import { MainComponent } from './features/public/pages/landing/main';
import { AuthService } from './services/auth.service';
import { publicSiteLocaleGuard } from './shared/i18n/public-site-locale.guard';

const publicTranslationAssets: HttpInterceptorFn = (request, next) =>
    request.method === 'GET' && request.url.startsWith('./assets/i18n/') ? of(new HttpResponse({ body: {} })) : next(request);

describe('Public landing account dialog ownership', () => {
    it('leaves the old sign-in draft behind when navigation mounts another locale', async () => {
        const harness = await renderLandingAsync();
        const router = TestBed.inject(Router);
        clickLogin(landing(harness));
        const login = await openedDialogAsync(harness, '#auth-login-email');
        expect(document.activeElement).toBe(login.closest('[role="dialog"]'));
        const email = login.querySelector<HTMLInputElement>('#auth-login-email');
        if (email === null) {
            throw new Error('Expected the sign-in email field');
        }
        email.value = 'old-dialog@example.test';
        email.dispatchEvent(new Event('input', { bubbles: true }));
        expect(router.url).toBe('/?auth=login');

        await harness.navigateByUrl('/ru', MainComponent);
        harness.detectChanges();
        expect(router.url).toBe('/ru');
        expect(TestBed.inject(TranslateService).getCurrentLang()).toBe('ru');
        expect(login.isConnected).toBe(false);
        expect(document.body.querySelector('fd-auth-dialog')).toBeNull();

        click(landing(harness), '.hero__cta--primary button');
        const registration = await openedDialogAsync(harness, '#auth-login-email');
        expect(document.activeElement).toBe(registration.closest('[role="dialog"]'));
        expect(registration).not.toBe(login);
        expect(registration.querySelector<HTMLInputElement>('#auth-login-email')?.value).toBe('');
        expect(registration.querySelector('input[type="checkbox"], [role="tab"], #current-password')).toBeNull();
        expect(registration.querySelector('fd-auth-legal-links')?.textContent).toContain('AUTH.ENTRY.ACCEPT');
        expect(registration.querySelector('a[href="/ru/terms-of-service"]')).toBeInstanceOf(HTMLAnchorElement);
        expect(registration.querySelector('a[href="/ru/privacy-policy"]')).toBeInstanceOf(HTMLAnchorElement);
        expect(router.url).toBe('/ru?auth=register');
        click(registration, 'button[aria-label="COMMON.CLOSE"]');
        await vi.waitFor(() => {
            expect(router.url).toBe('/ru');
            expect(document.body.querySelector('fd-auth-dialog')).toBeNull();
        });
        TestBed.inject(HttpTestingController).verify();
    });
});

describe('Public landing account dialog while loading', () => {
    it('opens the latest native auth choice once while the initial dialog load is pending', async () => {
        const harness = await renderLandingAsync();
        const router = TestBed.inject(Router);
        const pending = holdFirstAuthOpen();

        clickLogin(landing(harness));
        await pending.entered;
        expect(router.url).toBe('/?auth=login');
        click(landing(harness), '.hero__cta--primary button');
        await vi.waitFor(() => {
            expect(router.url).toBe('/?auth=register');
        });
        expect(document.body.querySelector('fd-auth-dialog')).toBeNull();

        pending.release();
        const dialog = await openedDialogAsync(harness, '#auth-login-email');
        const host = dialog.querySelector('fd-auth');
        if (!(host instanceof HTMLElement)) {
            throw new Error('Expected the unified authentication form');
        }
        expect(getDebugNode(host)?.injector.get(AuthComponent).initialMode()).toBe('register');
        expect(host.querySelector('[data-testid="email-code-entry"] button')).toBeInstanceOf(HTMLButtonElement);
        expect(host.querySelector('[data-testid="password-entry"] button')).toBeInstanceOf(HTMLButtonElement);
        expect(document.body.querySelectorAll('fd-auth-dialog')).toHaveLength(1);
        expect(router.url).toBe('/?auth=register');

        click(dialog, 'button[aria-label="COMMON.CLOSE"]');
        await vi.waitFor(() => {
            expect(router.url).toBe('/');
            expect(document.body.querySelector('fd-auth-dialog')).toBeNull();
        });
        TestBed.inject(HttpTestingController).verify();
    });

    it('abandons a pending dialog when the auth query is cleared and accepts a later choice', async () => {
        const harness = await renderLandingAsync();
        const pending = holdFirstAuthOpen();
        const page = landing(harness);

        clickLogin(page);
        await pending.entered;
        await harness.navigateByUrl('/', MainComponent);
        expect(landing(harness)).toBe(page);
        pending.release();
        await pending.settled;
        harness.detectChanges();
        expect(document.body.querySelector('fd-auth-dialog'), 'Clearing auth intent must prevent the pending overlay').toBeNull();

        clickLogin(page);
        const dialog = await openedDialogAsync(harness, '#auth-login-email');
        click(dialog, 'button[aria-label="COMMON.CLOSE"]');
        await vi.waitFor(() => {
            expect(TestBed.inject(Router).url).toBe('/');
        });
        TestBed.inject(HttpTestingController).verify();
    });
});

function holdFirstAuthOpen(): { entered: Promise<void>; release: () => void; settled: Promise<void> } {
    const service = TestBed.inject(PublicAuthDialogService);
    const openAsync = service.openAsync.bind(service);
    const entered = createGate();
    const ready = createGate();
    const settled = createGate();
    const spy = vi.spyOn(service, 'openAsync').mockImplementationOnce(async options => {
        entered.release();
        await ready.wait;
        try {
            return await openAsync(options);
        } finally {
            settled.release();
        }
    });
    onTestFinished(() => {
        ready.release();
        spy.mockRestore();
    });
    return { entered: entered.wait, release: ready.release, settled: settled.wait };
}

function createGate(): { wait: Promise<void>; release: () => void } {
    let release = (): void => undefined;
    const wait = new Promise<void>(resolve => {
        release = resolve;
    });
    return { wait, release };
}

async function renderLandingAsync(): Promise<RouterTestingHarness> {
    stubScrollIntoView();
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
    // The Router test owns its location. Keep the overlay's separate native history entry out of jsdom.
    const pushHistory = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
    onTestFinished(() => {
        pushHistory.mockRestore();
        vi.unstubAllGlobals();
    });
    TestBed.configureTestingModule({
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            provideRouter(
                [
                    { path: '', pathMatch: 'full', component: MainComponent, canActivate: [publicSiteLocaleGuard] },
                    { path: 'ru', component: MainComponent, canActivate: [publicSiteLocaleGuard] },
                ],
                withComponentInputBinding(),
            ),
            provideHttpClient(withInterceptors([publicTranslationAssets])),
            provideHttpClientTesting(),
            provideTranslateTesting(),
            { provide: AuthService, useValue: { isAuthenticated: signal(false), isAuthReady: signal(true) } },
            {
                provide: TelegramAuthService,
                useValue: {
                    configuration: vi
                        .fn<TelegramAuthService['configuration']>()
                        .mockReturnValue(of({ loginEnabled: false, registrationEnabled: false, oidcEnabled: false })),
                },
            },
        ],
    }).overrideComponent(AuthComponent, {
        remove: { providers: [AuthGoogleManager] },
        add: {
            providers: [
                {
                    provide: AuthGoogleManager,
                    useValue: {
                        ready: signal(false),
                        busy: signal(false),
                        usesAuthorizationCode: signal(false),
                        initializeAsync: vi.fn().mockResolvedValue(undefined),
                        start: vi.fn(),
                    },
                },
            ],
        },
    });
    return RouterTestingHarness.create('/');
}

function landing(harness: RouterTestingHarness): HTMLElement {
    const host = harness.routeNativeElement;
    if (!(host instanceof HTMLElement)) {
        throw new Error('Expected the rendered public landing page');
    }
    return host;
}

async function openedDialogAsync(harness: RouterTestingHarness, selector: string): Promise<HTMLElement> {
    const opened = await vi.waitFor(() => {
        harness.detectChanges();
        const dialog = document.body.querySelector<HTMLElement>('fd-auth-dialog');
        if (dialog === null) {
            throw new Error(`Expected the account dialog with ${selector}`);
        }
        expect(dialog.querySelector(selector)).not.toBeNull();
        return dialog;
    });
    TestBed.inject(HttpTestingController)
        .expectOne({ method: 'GET', url: `${environment.apiUrls.auth}/facebook/configuration` })
        .flush({ enabled: true });
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(opened.querySelector('[data-testid="facebook-login"] button')).toBeInstanceOf(HTMLButtonElement);
    });
    return opened;
}

function clickLogin(page: HTMLElement): void {
    const login = Array.from(page.querySelectorAll<HTMLButtonElement>('fd-landing-steps button')).find(
        button => button.textContent.trim() === 'LANDING_CTA.LOGIN',
    );
    if (login === undefined) {
        throw new Error('Expected the landing page sign-in button');
    }
    login.click();
}

function click(root: HTMLElement, selector: string): void {
    const button = root.querySelector<HTMLButtonElement>(selector);
    if (button === null) {
        throw new Error(`Expected a rendered button for ${selector}`);
    }
    button.click();
}
