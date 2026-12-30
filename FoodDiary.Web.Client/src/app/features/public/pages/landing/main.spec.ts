import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { type ComponentFixture, DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { PublicAuthDialogService } from '../../lib/public-auth-dialog.service';
import { MainComponent } from './main';

const DEFER_TEST_TIMEOUT_MS = 15_000;

let fixture: ComponentFixture<MainComponent>;
let authDialogServiceMock: { openAsync: ReturnType<typeof vi.fn> };
let authServiceMock: {
    isAuthenticated: ReturnType<typeof signal<boolean>>;
    isAuthReady: ReturnType<typeof signal<boolean>>;
};
let navigationServiceMock: { navigateToHomeAsync: ReturnType<typeof vi.fn> };
let routerMock: { navigate: ReturnType<typeof vi.fn> };
let routeStub: object;

beforeEach(() => {
    TestBed.resetTestingModule();
    authDialogServiceMock = {
        openAsync: vi.fn().mockResolvedValue({ afterClosed: () => of(void 0) }),
    };
    authServiceMock = {
        isAuthenticated: signal(false),
        isAuthReady: signal(true),
    };
    navigationServiceMock = {
        navigateToHomeAsync: vi.fn().mockResolvedValue(void 0),
    };
    routerMock = { navigate: vi.fn().mockResolvedValue(true) };
});

afterEach(() => {
    fixture.destroy();
    vi.clearAllMocks();
});

async function createComponentAsync(queryParams: Record<string, string | string[]> = {}): Promise<void> {
    await createRenderedComponentAsync();
    setAuthInputs(queryParams);
}

function setAuthInputs(queryParams: Record<string, string | string[]>): void {
    for (const name of ['auth', 'returnUrl', 'adminReturnUrl']) {
        fixture.componentRef.setInput(name, queryParams[name]);
    }
}

async function createRenderedComponentAsync(): Promise<void> {
    TestBed.overrideComponent(MainComponent, {
        set: {
            imports: [],
            schemas: [CUSTOM_ELEMENTS_SCHEMA],
        },
    });

    routeStub = {};

    await TestBed.configureTestingModule({
        deferBlockBehavior: DeferBlockBehavior.Manual,
        imports: [MainComponent],
        providers: [
            { provide: PublicAuthDialogService, useValue: authDialogServiceMock },
            { provide: AuthService, useValue: authServiceMock },
            { provide: NavigationService, useValue: navigationServiceMock },
            { provide: Router, useValue: routerMock },
            { provide: ActivatedRoute, useValue: routeStub },
        ],
        schemas: [CUSTOM_ELEMENTS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(MainComponent);
}

describe('MainComponent deferred preview', () => {
    it(
        'keeps auth actions eager while presentation sections wait for hydration',
        async () => {
            await createRenderedComponentAsync();
            fixture.detectChanges();

            const sections = ['fd-features', 'fd-landing-faq'];
            for (const section of ['fd-hero', 'fd-landing-day', 'fd-dietologist-promo', 'fd-landing-steps']) {
                expect(fixture.debugElement.query(By.css(section)), `${section} section should be ready immediately`).not.toBeNull();
            }
            for (const section of sections) {
                expect(fixture.debugElement.query(By.css(section)), `${section} should wait for hydration`).toBeNull();
            }

            const deferBlocks = await fixture.getDeferBlocks();
            expect(deferBlocks).toHaveLength(sections.length + 1);
            for (const [index, section] of sections.entries()) {
                // The full diary loads only after the reader opens the summary.
                await deferBlocks[index + 1]?.render(DeferBlockState.Complete);
                expect(fixture.debugElement.query(By.css(section))).not.toBeNull();
            }
        },
        DEFER_TEST_TIMEOUT_MS,
    );

    it(
        'renders a stable fallback when the deferred preview fails to load',
        async () => {
            await createRenderedComponentAsync();
            fixture.detectChanges();

            const deferBlocks = await fixture.getDeferBlocks();

            expect(deferBlocks.length).toBeGreaterThan(0);
            await deferBlocks[0]?.render(DeferBlockState.Error);
            expect(fixture.debugElement.query(By.css('[data-testid="landing-preview-error"]'))).not.toBeNull();
        },
        DEFER_TEST_TIMEOUT_MS,
    );
});

describe('MainComponent', () => {
    it('opens auth dialog from auth query param with return query params', async () => {
        await createComponentAsync({ auth: ['login', 'register'], returnUrl: '/dashboard', adminReturnUrl: '/users' });

        fixture.detectChanges();
        await vi.waitFor(() => {
            expect(authDialogServiceMock.openAsync).toHaveBeenCalledTimes(1);
        });
        expect(authDialogServiceMock.openAsync).toHaveBeenCalledWith(
            expect.objectContaining({
                mode: 'login',
                returnUrl: '/dashboard',
                adminReturnUrl: '/users',
            }),
        );
    });
});
describe('Replacing an access request', () => {
    it('rejects a stale lazy dialog and opens the latest request exactly once', async () => {
        let canOpen = (): boolean => false;
        authDialogServiceMock.openAsync.mockImplementationOnce((request: { canOpen: () => boolean }) => {
            canOpen = request.canOpen;
            return null;
        });
        await createComponentAsync({ auth: 'login' });
        fixture.detectChanges();
        expect(canOpen()).toBe(true);
        setAuthInputs({ auth: 'register' });
        fixture.detectChanges();
        expect(canOpen()).toBe(false);
        expect(authDialogServiceMock.openAsync).toHaveBeenCalledOnce();
        await vi.waitFor(() => {
            expect(authDialogServiceMock.openAsync).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'register' }));
        });
        const twoRequests = 2;
        expect(authDialogServiceMock.openAsync).toHaveBeenCalledTimes(twoRequests);
    });
});
describe('Landing dialog routes', () => {
    it('opens register dialog from auth query param', async () => {
        await createComponentAsync({ auth: 'register' });

        fixture.detectChanges();
        await vi.waitFor(() => {
            expect(authDialogServiceMock.openAsync).toHaveBeenCalledTimes(1);
        });
        expect(authDialogServiceMock.openAsync).toHaveBeenCalledWith(
            expect.objectContaining({
                mode: 'register',
                returnUrl: null,
                adminReturnUrl: null,
            }),
        );
    });

    it('does not reopen auth dialog when a different query value resolves to the same login request', async () => {
        const authParams = { auth: 'login', returnUrl: '/dashboard' };
        await createComponentAsync(authParams);

        fixture.detectChanges();
        await vi.waitFor(() => {
            expect(authDialogServiceMock.openAsync).toHaveBeenCalledTimes(1);
        });

        setAuthInputs({ ...authParams, auth: 'sign-in' });
        fixture.detectChanges();

        expect(authDialogServiceMock.openAsync).toHaveBeenCalledTimes(1);
    });

    it('does not open auth dialog without auth query param', async () => {
        await createComponentAsync();

        fixture.detectChanges();

        expect(authDialogServiceMock.openAsync).not.toHaveBeenCalled();
    });

    it('redirects to dashboard if landing is mounted while authenticated', async () => {
        authServiceMock.isAuthenticated.set(true);
        await createComponentAsync();

        fixture.detectChanges();

        expect(navigationServiceMock.navigateToHomeAsync).toHaveBeenCalled();
    });

    it('clears auth query params when dialog closes', async () => {
        await createComponentAsync({ auth: 'login', returnUrl: '/dashboard' });

        fixture.detectChanges();
        await vi.waitFor(() => {
            expect(routerMock.navigate).toHaveBeenCalledTimes(1);
        });
        expect(routerMock.navigate).toHaveBeenCalledWith([], {
            relativeTo: routeStub,
            queryParams: { auth: null, returnUrl: null, adminReturnUrl: null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
        });
    });

    it('does not clear auth query params after successful authentication redirects away', async () => {
        authServiceMock.isAuthenticated.set(true);
        await createComponentAsync({ auth: 'login', returnUrl: '/dashboard' });

        fixture.detectChanges();
        await vi.waitFor(() => {
            expect(authDialogServiceMock.openAsync).toHaveBeenCalledTimes(1);
        });

        expect(routerMock.navigate).not.toHaveBeenCalled();
        expect(navigationServiceMock.navigateToHomeAsync).not.toHaveBeenCalled();
    });
});

describe('MainComponent auth dialog cancellation', () => {
    it('allows a later auth dialog when lazy dialog loading is cancelled', async () => {
        authDialogServiceMock.openAsync.mockResolvedValueOnce(null).mockResolvedValueOnce({ afterClosed: () => of(void 0) });
        await createComponentAsync({ auth: 'login' });

        fixture.detectChanges();
        await vi.waitFor(() => {
            expect(authDialogServiceMock.openAsync).toHaveBeenCalledTimes(1);
        });

        setAuthInputs({ auth: 'register' });
        fixture.detectChanges();

        await vi.waitFor(() => {
            expect(authDialogServiceMock.openAsync).toHaveBeenCalledTimes(2);
        });
        expect(authDialogServiceMock.openAsync).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'register' }));
    });
});
