import { ChangeDetectionStrategy, Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { type FdUiToastInstance, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { FdUiToastHostComponent } from 'fd-ui-kit/toast/fd-ui-toast-host';
import { firstValueFrom, type Observable, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { AuthService } from '../../../services/auth.service';
import { NavigationService } from '../../../services/navigation.service';
import { AuthRecoveryStateService } from '../../../shared/auth/auth-recovery-state.service';
import { AuthRecoveryNoticeDirective } from './auth-recovery-notice.directive';

@Component({
    imports: [AuthRecoveryNoticeDirective, FdUiToastHostComponent],
    template: '<fd-ui-toast-host fdAuthRecoveryNotice />',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class RecoveryHost {}

let fixture: ComponentFixture<RecoveryHost>;
let recovery: AuthRecoveryStateService;
let auth: {
    refreshSession: Mock<() => Observable<boolean>>;
    retryPendingLogoutAsync: Mock<() => Promise<void>>;
    isAuthenticated: Mock<() => boolean>;
};
let navigation: { navigateToReturnUrlAsync: ReturnType<typeof vi.fn>; navigateToAuthAsync: ReturnType<typeof vi.fn> };

beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    auth = {
        refreshSession: vi.fn().mockReturnValue(of(false)),
        retryPendingLogoutAsync: vi.fn().mockResolvedValue(undefined),
        isAuthenticated: vi.fn().mockReturnValue(false),
    };
    navigation = {
        navigateToReturnUrlAsync: vi.fn().mockResolvedValue(undefined),
        navigateToAuthAsync: vi.fn().mockResolvedValue(undefined),
    };
    await TestBed.configureTestingModule({
        imports: [RecoveryHost],
        providers: [
            provideTranslateTesting(),
            { provide: AuthService, useValue: auth },
            { provide: NavigationService, useValue: navigation },
        ],
    }).compileComponents();
    recovery = TestBed.inject(AuthRecoveryStateService);
    fixture = TestBed.createComponent(RecoveryHost);
});

afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
});

function root(): HTMLElement {
    const element: unknown = fixture.nativeElement;
    if (!(element instanceof HTMLElement)) {
        throw new Error('Expected a rendered recovery notice');
    }
    return element;
}

function retryButton(): HTMLButtonElement {
    const button = root().querySelector<HTMLButtonElement>('fd-ui-toast-item:not(.is-leaving) .fd-ui-toast-host__action');
    if (button === null) {
        throw new Error('Expected an explicit retry action');
    }
    return button;
}

describe('authentication recovery notice', () => {
    it('does not render a warning for a known authentication state', () => {
        fixture.detectChanges();
        expect(root().querySelector('fd-ui-toast-item:not(.is-leaving)')).toBeNull();
    });

    it('explains temporary restoration failure and returns to the intended route after a successful explicit retry', async () => {
        recovery.restorationFailed(null);
        recovery.returnUrl = '/products';
        auth.refreshSession.mockImplementation(() => {
            recovery.restorationSucceeded();
            return of(true);
        });
        fixture.detectChanges();
        expect(TestBed.inject(FdUiToastService).toasts()).toMatchObject([
            { appearance: 'warning', duration: 0, message: 'SESSION_RECOVERY.TITLE', detail: 'SESSION_RECOVERY.RESTORE_UNAVAILABLE' },
        ]);
        retryButton().click();
        await fixture.whenStable();
        expect(auth.refreshSession).toHaveBeenCalledOnce();
        expect(navigation.navigateToReturnUrlAsync).toHaveBeenCalledWith('/products');
        fixture.detectChanges();
        expect(root().querySelector('fd-ui-toast-item:not(.is-leaving)')).toBeNull();
    });

    it('ignores the old retry action when a logout supersedes restoration before the toast is redrawn', () => {
        recovery.restorationFailed(null);
        fixture.detectChanges();
        const retry = retryButton();
        recovery.beginLogout({ sessionId: 'next', contextId: null, telegram: false });
        retry.click();
        expect(auth.retryPendingLogoutAsync).not.toHaveBeenCalled();
        expect(auth.refreshSession).not.toHaveBeenCalled();
    });

    it('retries pending sign-out rather than restoring authenticated access', async () => {
        recovery.beginLogout({ sessionId: 'public-session', contextId: null, telegram: false });
        fixture.detectChanges();
        expect(root().textContent).toContain('SESSION_RECOVERY.LOGOUT_PENDING');
        retryButton().click();
        await fixture.whenStable();
        expect(auth.retryPendingLogoutAsync).toHaveBeenCalledOnce();
        expect(auth.refreshSession).not.toHaveBeenCalled();
    });

    it('does not submit another request while recovery is busy', () => {
        recovery.restorationFailed(null);
        recovery.busy.set(true);
        fixture.detectChanges();
        expect(root().querySelector('button')).toBeNull();
        recovery.busy.set(false);
        fixture.detectChanges();
        expect(retryButton().disabled).toBe(false);
        expect(auth.refreshSession).not.toHaveBeenCalled();
    });

    it.each(['/meals', null])('returns to sign-in after logout confirmation with return path %s', async returnUrl => {
        const pending = { sessionId: 'previous-session', contextId: null, telegram: false };
        recovery.beginLogout(pending);
        recovery.returnUrl = returnUrl;
        fixture.detectChanges();
        retryButton().click();
        recovery.confirmLogout(pending);
        await fixture.whenStable();
        expect(navigation.navigateToAuthAsync, 'Confirmed logout retry must reach sign-in').toHaveBeenCalledWith(
            'login',
            returnUrl ?? undefined,
        );
        expect(auth.refreshSession).not.toHaveBeenCalled();
    });

    it('does not navigate over a fresh login completed while logout retry was pending', async () => {
        const pending = { sessionId: 'previous-session', contextId: null, telegram: false };
        recovery.beginLogout(pending);
        fixture.detectChanges();
        retryButton().click();
        recovery.confirmLogout(pending);
        auth.isAuthenticated.mockReturnValue(true);
        await fixture.whenStable();
        expect(navigation.navigateToAuthAsync).not.toHaveBeenCalled();
    });
});

describe('recovery toast lifecycle', () => {
    it('keeps manual dismissal local to the current issue and preserves the requested route', async () => {
        recovery.restorationFailed(null);
        recovery.returnUrl = '/products';
        fixture.detectChanges();
        const close = root().querySelector<HTMLButtonElement>('.fd-ui-toast-host__close');
        expect(close).toBeInstanceOf(HTMLButtonElement);
        close?.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(root().querySelector('fd-ui-toast-item')).toBeNull();
        });
        expect(recovery.issue()).toBe('restore');
        expect(recovery.returnUrl).toBe('/products');
        expect(auth.refreshSession).not.toHaveBeenCalled();
        recovery.beginLogout({ sessionId: 'previous', contextId: null, telegram: false });
        fixture.detectChanges();
        expect(root().textContent).toContain('SESSION_RECOVERY.LOGOUT_TITLE');
        expect(root().textContent).not.toContain('SESSION_RECOVERY.RESTORE_UNAVAILABLE');
    });

    it('updates the open warning on a language change and removes only its own toast on recovery', async () => {
        const translate = TestBed.inject(TranslateService);
        const service = TestBed.inject(FdUiToastService);
        const active = (): FdUiToastInstance[] => service.toasts().filter(toast => !toast.leaving);
        service.info('Other message');
        recovery.restorationFailed(null);
        fixture.detectChanges();
        translate.setTranslation('ru', { SESSION_RECOVERY: { TITLE: 'Нужно подключение', RETRY: 'Повторить' } });
        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();
        expect(active()).toMatchObject([{ message: 'Other message' }, { message: 'Нужно подключение', action: 'Повторить' }]);
        recovery.restorationSucceeded();
        fixture.detectChanges();
        expect(active()).toMatchObject([{ message: 'Other message' }]);
    });

    it('keeps details open when another page adds unrelated translations', async () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { SESSION_RECOVERY: { TITLE: 'Connection needed' } });
        await firstValueFrom(translate.use('en'));
        recovery.restorationFailed(null);
        fixture.detectChanges();
        const toggle = root().querySelector<HTMLButtonElement>('button[aria-expanded]');
        expect(toggle).toBeInstanceOf(HTMLButtonElement);
        toggle?.click();
        fixture.detectChanges();
        expect(toggle?.getAttribute('aria-expanded')).toBe('true');

        translate.setTranslation('en', { PAGE: { TITLE: 'Another page' } }, true);
        fixture.detectChanges();
        expect(root().querySelector('fd-ui-toast-item:not(.is-leaving) button[aria-expanded]')).toBe(toggle);
    });
});

describe('recovery after a failed session restore', () => {
    it('keeps the warning and ignores an early retry during Retry-After', async () => {
        const initialTime = 1000;
        const afterRetry = 4000;
        const now = vi.spyOn(Date, 'now').mockReturnValue(initialTime);
        try {
            recovery.restorationFailed('3');
            fixture.detectChanges();
            retryButton().click();
            await fixture.whenStable();

            expect(auth.refreshSession).not.toHaveBeenCalled();
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(retryButton().disabled).toBe(false);
            });

            now.mockReturnValue(afterRetry);
            retryButton().click();
            await fixture.whenStable();
            fixture.detectChanges();

            expect(auth.refreshSession).toHaveBeenCalledOnce();
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(root().querySelectorAll('fd-ui-toast-item:not(.is-leaving)')).toHaveLength(1);
                expect(retryButton().disabled).toBe(false);
            });
            expect(navigation.navigateToAuthAsync).not.toHaveBeenCalled();
            expect(navigation.navigateToReturnUrlAsync).not.toHaveBeenCalled();
        } finally {
            now.mockRestore();
        }
    });

    it.each(['/dashboard?date=2026-02-14', null])(
        'continues to sign-in with return path %s after a definitive anonymous response',
        async returnUrl => {
            recovery.restorationFailed(null);
            recovery.returnUrl = returnUrl;
            auth.refreshSession.mockImplementation(() => {
                recovery.restorationSucceeded();
                return of(false);
            });
            fixture.detectChanges();

            retryButton().click();
            await fixture.whenStable();
            fixture.detectChanges();

            expect(auth.refreshSession).toHaveBeenCalledOnce();
            expect(navigation.navigateToAuthAsync).toHaveBeenCalledExactlyOnceWith('login', returnUrl ?? undefined);
            expect(navigation.navigateToReturnUrlAsync).not.toHaveBeenCalled();
            expect(root().querySelector('fd-ui-toast-item:not(.is-leaving)')).toBeNull();
        },
    );
});
