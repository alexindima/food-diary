import { Location } from '@angular/common';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthMode } from '../shared/auth/auth.data';
import { LocalizationService } from '../shared/i18n/localization.service';
import { formatDateInputValue } from '../shared/lib/local-date.utils';
import { entityId } from '../shared/models/semantics/entity-id';
import { NavigationService } from './navigation.service';

type RouterMock = {
    currentNavigation: Router['currentNavigation'];
    lastSuccessfulNavigation: Router['lastSuccessfulNavigation'];
    navigate: ReturnType<typeof vi.fn<Router['navigate']>>;
    navigateByUrl: ReturnType<typeof vi.fn<Router['navigateByUrl']>>;
};

function createNavigationContext(): {
    service: NavigationService;
    routerSpy: RouterMock;
    currentLanguage: ReturnType<typeof vi.fn<LocalizationService['getCurrentLanguage']>>;
} {
    const routerSpy: RouterMock = {
        currentNavigation: signal(null),
        lastSuccessfulNavigation: signal(null),
        navigate: vi.fn(),
        navigateByUrl: vi.fn(),
    };
    routerSpy.navigate.mockResolvedValue(true);
    routerSpy.navigateByUrl.mockResolvedValue(true);
    const currentLanguage = vi.fn<LocalizationService['getCurrentLanguage']>().mockReturnValue('en');
    TestBed.configureTestingModule({
        providers: [
            NavigationService,
            { provide: Router, useValue: routerSpy },
            { provide: LocalizationService, useValue: { getCurrentLanguage: currentLanguage } },
        ],
    });
    return { service: TestBed.inject(NavigationService), routerSpy, currentLanguage };
}

describe('NavigationService meal diary', () => {
    let service: NavigationService;
    let routerSpy: RouterMock;

    beforeEach(() => {
        ({ service, routerSpy } = createNavigationContext());
    });

    it('opens the unfiltered meal diary when no day is supplied', async () => {
        await service.navigateToMealListAsync();

        expect(routerSpy.navigate).toHaveBeenCalledExactlyOnceWith(['/meals']);
    });

    it.each([
        ['2024-02-29T00:01:00', '2024-02-29'],
        ['2026-01-01T00:00:00', '2026-01-01'],
        ['2026-03-08T00:00:00', '2026-03-08'],
        ['2026-03-29T23:59:00', '2026-03-29'],
        ['2026-10-04T00:00:00', '2026-10-04'],
        ['2026-10-25T23:59:00', '2026-10-25'],
        ['2026-11-01T00:00:00', '2026-11-01'],
        ['2026-12-31T23:59:00', '2026-12-31'],
    ])('opens every meal on local %s without carrying unrelated filters', async (localTime, day) => {
        await service.navigateToMealListAsync(new Date(localTime));

        expect(routerSpy.navigate).toHaveBeenCalledExactlyOnceWith(['/meals'], {
            queryParams: { dateFrom: day, dateTo: day },
        });
    });
});

describe('NavigationService', () => {
    let service: NavigationService;
    let routerSpy: RouterMock;

    beforeEach(() => {
        ({ service, routerSpy } = createNavigationContext());
    });

    it('should navigate to home', async () => {
        await service.navigateToHomeAsync();
        expect(routerSpy.navigate).toHaveBeenCalledWith(['/dashboard']);
    });

    it('should navigate to landing', async () => {
        await service.navigateToLandingAsync();
        expect(routerSpy.navigate).toHaveBeenCalledWith(['/']);
    });

    it('should navigate to dashboard when returnUrl is empty', async () => {
        await service.navigateToReturnUrlAsync(null);
        expect(routerSpy.navigateByUrl).toHaveBeenCalledWith('/dashboard');
    });

    it('should navigate to auth with mode and returnUrl', async () => {
        const mode: AuthMode = 'login';
        const returnUrl = '/products';

        await service.navigateToAuthAsync(mode, returnUrl);
        expect(routerSpy.navigate).toHaveBeenCalledWith(['/'], {
            queryParams: { auth: 'login', returnUrl: '/products' },
        });
    });

    it('keeps the security destination intact when signing in to link an account', async () => {
        const returnUrl = '/profile?section=security';
        await service.navigateToAuthAsync('login', returnUrl);
        expect(routerSpy.navigate).toHaveBeenCalledWith(['/'], { queryParams: { auth: 'login', returnUrl } });
    });

    it('should navigate to auth without returnUrl', async () => {
        const mode: AuthMode = 'register';

        await service.navigateToAuthAsync(mode);
        expect(routerSpy.navigate).toHaveBeenCalledWith(['/'], { queryParams: { auth: 'register' } });
    });

    it('should navigate to email verification pending without auto resend', async () => {
        await service.navigateToEmailVerificationPendingAsync();
        expect(routerSpy.navigate).toHaveBeenCalledWith(['/verify-pending'], { queryParams: {} });
    });

    it('should navigate to email verification pending with auto resend', async () => {
        await service.navigateToEmailVerificationPendingAsync({ autoResend: true });
        expect(routerSpy.navigate).toHaveBeenCalledWith(['/verify-pending'], { queryParams: { autoResend: 'true' } });
    });

    it('should navigate to meal add with mealType', async () => {
        await service.navigateToMealAddAsync('breakfast');
        expect(routerSpy.navigate).toHaveBeenCalledWith(['/meals/add'], {
            state: { mealType: 'breakfast' },
            queryParams: { mealType: 'breakfast' },
        });
    });

    it('opens the manual picker directly for an explicit manual meal addition', async () => {
        await service.navigateToMealAddAsync('breakfast', { manual: true });
        expect(routerSpy.navigate).toHaveBeenCalledWith(['/meals/add'], {
            state: { mealType: 'breakfast' },
            queryParams: { mealType: 'breakfast', manual: 1 },
        });
    });

    it('should navigate to profile', async () => {
        await service.navigateToProfileAsync();
        expect(routerSpy.navigate).toHaveBeenCalledWith(['/profile']);
    });

    it('should navigate to profile with Google link result', async () => {
        await service.navigateToProfileAsync({ googleLink: 'success' });
        expect(routerSpy.navigate).toHaveBeenCalledWith(['/profile'], {
            queryParams: { googleLink: 'success' },
        });
    });
});

describe('Authentication return navigation', () => {
    configureReturnRouter();

    it('keeps query parameters and the fragment across both mandatory steps', async () => {
        const returnUrl = '/meals?mealTypes=LUNCH&mealTypes=DINNER#today';
        await RouterTestingHarness.create('/');
        const navigation = TestBed.inject(NavigationService);
        const router = TestBed.inject(Router);
        await navigation.navigateToRequiredPasswordChangeAsync(returnUrl);
        const passwordChange = router.parseUrl(router.url);
        expect(passwordChange.queryParams).toEqual({ returnUrl });
        await navigation.navigateToEmailVerificationPendingAsync({
            autoResend: true,
            returnUrl: passwordChange.queryParamMap.get('returnUrl'),
        });
        const verification = router.parseUrl(router.url);
        expect(verification.queryParams).toEqual({ returnUrl, autoResend: 'true' });
        await navigation.navigateToReturnUrlAsync(verification.queryParamMap.get('returnUrl'));
        expect(router.url).toBe(returnUrl);
    });

    it.each([
        '//example.invalid',
        'https://example.invalid',
        '/products/..//example.invalid',
        '/verify-pending',
        '/change-password-required;step=1',
        '/%61uth/telegram',
        '/reset-password?token=proof',
        '/%zz',
    ])('discards invalid, external or looping destinations across all steps: %s', async returnUrl => {
        const navigation = TestBed.inject(NavigationService);
        const router = TestBed.inject(Router);
        await RouterTestingHarness.create('/');
        await navigation.navigateToRequiredPasswordChangeAsync(returnUrl);
        expect(router.url).toBe('/change-password-required');
        await navigation.navigateToEmailVerificationPendingAsync({ returnUrl });
        expect(router.url).toBe('/verify-pending');
        await navigation.navigateToReturnUrlAsync(returnUrl);
        expect(router.url).toBe('/dashboard');
    });
});

function configureReturnRouter(): void {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                NavigationService,
                provideRouter([{ path: '**', children: [] }]),
                { provide: LocalizationService, useValue: { getCurrentLanguage: (): string => 'en' } },
            ],
        });
    });
}

describe('Leaving a diary task', () => {
    configureReturnRouter();

    it.each([
        ['navigateToGoalsAsync', '/goals'],
        ['navigateToCycleTrackingAsync', '/cycle-tracking'],
    ] as const)('opens %s without carrying a diary task into the destination', async (action, destination) => {
        await RouterTestingHarness.create('/meals/add?taskId=assigned-task');
        await TestBed.inject(NavigationService)[action]();
        expect(TestBed.inject(Router).url).toBe(destination);
    });
});

describe('Meal editor return navigation', () => {
    configureReturnRouter();

    it.each(['add', 'edit'])('retains only diary filters and pagination through %s', async action => {
        const query =
            'dateFrom=2026-12-21&dateTo=2026-12-22&mealTypes=LUNCH&mealTypes=DINNER&caloriesFrom=0&caloriesTo=750&hasImage=false&hasAiSession=true&page=3';
        await RouterTestingHarness.create(`/meals?${query}&manual=1&mealType=SNACK&other=ignored`);
        const navigation = TestBed.inject(NavigationService);
        const router = TestBed.inject(Router);
        if (action === 'add') {
            await navigation.navigateToMealAddAsync();
            expect(router.url).toBe(`/meals/add?${query}`);
        } else {
            await navigation.navigateToMealEditAsync('meal-1');
            expect(router.url).toBe(`/meals/meal-1/edit?${query}`);
        }

        await navigation.navigateToMealListAsync();

        expect(router.url).toBe(`/meals?${query}`);
        expect(router.lastSuccessfulNavigation()?.extras.replaceUrl).toBe(true);
    });

    it.each(['add', 'edit'])('restores the history filters, page and scroll after %s', async action => {
        const query = 'page=3&view=history&search=rice&dateFrom=2026-12-21&dateTo=2026-12-24&mealTypes=LUNCH&hasImage=false';
        await RouterTestingHarness.create(`/meals?${query}`);
        const navigation = TestBed.inject(NavigationService);
        const router = TestBed.inject(Router);
        const location = TestBed.inject(Location);
        const diaryScroll = 427;
        const diaryQuery = router.parseUrl(router.url).queryParams;
        location.replaceState(router.url, '', { diaryQuery, diaryScroll });
        if (action === 'add') {
            await navigation.navigateToMealAddAsync(undefined, {
                day: new Date('2026-12-22T00:00:00'),
                instant: new Date('2026-12-21T20:00Z'),
            });
            expect(router.parseUrl(router.url).queryParams['dateFrom']).toBe('2026-12-22');
        } else {
            await navigation.navigateToMealEditAsync('meal-1');
        }
        await navigation.navigateToMealListAsync();
        expect(router.parseUrl(router.url).queryParams).toEqual(diaryQuery);
        expect(location.getState()).toMatchObject({ diaryScroll, diaryQuery });
        expect(router.lastSuccessfulNavigation()?.extras.scroll).toBe('manual');
    });

    it.each(['add', 'edit'])('returns from %s to the opened day while keeping the earlier search available', async action => {
        const day = '2026-12-22';
        await RouterTestingHarness.create(`/meals?dateFrom=${day}&dateTo=${day}`);
        const location = TestBed.inject(Location);
        const router = TestBed.inject(Router);
        const navigation = TestBed.inject(NavigationService);
        const state = {
            diaryQuery: { view: 'history', search: 'rice', page: '2', mealTypes: 'LUNCH,SNACK', dateFrom: '2026-12-01' },
            diaryScroll: 329,
            diaryReturnToDay: true,
        };
        location.replaceState(router.url, '', state);
        if (action === 'add') {
            await navigation.navigateToMealAddAsync('LUNCH', { day: new Date(`${day}T00:00:00`) });
        } else {
            await navigation.navigateToMealEditAsync('meal-1');
        }
        await navigation.navigateToMealListAsync();
        expect(router.url).toBe(`/meals?dateFrom=${day}&dateTo=${day}`);
        expect(location.getState()).toMatchObject(state);
        expect(router.lastSuccessfulNavigation()?.extras.scroll).toBeUndefined();
    });

    it('opens the day actually saved and keeps a way back to the previous history results', async () => {
        await RouterTestingHarness.create('/meals/add?dateFrom=2026-12-21&dateTo=2026-12-21');
        const location = TestBed.inject(Location);
        const router = TestBed.inject(Router);
        const diaryQuery = { view: 'history', search: 'rice', page: '2' };
        location.replaceState(router.url, '', { diaryQuery });
        await TestBed.inject(NavigationService).navigateToMealListAsync(undefined, new Date('2026-12-22T00:00:00'));
        expect(router.url).toBe('/meals?dateFrom=2026-12-22&dateTo=2026-12-22');
        expect(location.getState()).toMatchObject({ diaryQuery });
    });
});

describe('Dashboard and direct meal editor navigation', () => {
    configureReturnRouter();

    it('retains the local day of a dashboard instant and drops the editor time when returning to the diary', async () => {
        await RouterTestingHarness.create('/dashboard?date=2026-01-11');
        const navigation = TestBed.inject(NavigationService);
        const router = TestBed.inject(Router);
        const instant = new Date('2026-01-10T22:30:00Z');
        const day = formatDateInputValue(instant);
        await navigation.navigateToMealAddAsync('LUNCH', { manual: true, instant });
        expect(router.parseUrl(router.url).queryParams).toEqual({
            dateFrom: day,
            dateTo: day,
            mealAt: instant.toISOString(),
            mealType: 'LUNCH',
            manual: '1',
        });
        await navigation.navigateToMealListAsync();
        expect(router.url).toBe(`/meals?dateFrom=${day}&dateTo=${day}`);
    });

    it('keeps the originating task in both meal editors and drops it on return to the diary', async () => {
        await RouterTestingHarness.create('/dashboard');
        const navigation = TestBed.inject(NavigationService);
        const router = TestBed.inject(Router);
        const day = new Date('2026-12-22T00:01:00');
        const taskId = entityId<'client-task'>('assigned-task');
        const dates = { dateFrom: '2026-12-22', dateTo: '2026-12-22' };
        await navigation.navigateToMealAddAsync('LUNCH', { day, taskId });
        expect(router.parseUrl(router.url).queryParams).toEqual({ ...dates, taskId, mealType: 'LUNCH' });
        await navigation.navigateToMealEditAsync('meal-1', day, taskId);
        expect(router.parseUrl(router.url).queryParams).toEqual({ ...dates, taskId });
        await navigation.navigateToMealListAsync();
        expect(router.parseUrl(router.url).queryParams).toEqual(dates);
    });

    it.each(['add', 'edit'])('uses the selected local dashboard day through %s', async action => {
        await RouterTestingHarness.create('/dashboard?date=2026-12-22&page=4&hasImage=true');
        const navigation = TestBed.inject(NavigationService);
        const router = TestBed.inject(Router);
        const day = new Date('2026-12-22T00:01:00');
        const query = 'dateFrom=2026-12-22&dateTo=2026-12-22';
        if (action === 'add') {
            await navigation.navigateToMealAddAsync('LUNCH', { manual: true, day });
            expect(router.url).toBe(`/meals/add?${query}&mealType=LUNCH&manual=1`);
        } else {
            await navigation.navigateToMealEditAsync('meal-1', day);
            expect(router.url).toBe(`/meals/meal-1/edit?${query}`);
        }
        await navigation.navigateToMealListAsync();
        expect(router.url).toBe(`/meals?${query}`);
    });

    it('recovers a partial date filter after a direct editor load without retaining the manual action', async () => {
        await RouterTestingHarness.create('/meals/add?dateFrom=2024-02-29&mealType=LUNCH&manual=1');
        await TestBed.inject(NavigationService).navigateToMealListAsync();
        expect(TestBed.inject(Router).url).toBe('/meals?dateFrom=2024-02-29');
    });
});

describe('Product catalog return navigation', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                NavigationService,
                provideRouter([{ path: '**', children: [] }]),
                { provide: LocalizationService, useValue: { getCurrentLanguage: (): string => 'en' } },
            ],
        });
    });

    it.each(['edit', 'add', 'copy'])('preserves the filtered page through %s', async action => {
        await RouterTestingHarness.create(
            '/products?search=сыр%20%26%20мёд&onlyMine=true&page=4&types=Dairy&types=Other&caloriesFrom=0&caloriesTo=550&hasImage=false',
        );
        const router = TestBed.inject(Router);
        const navigation = TestBed.inject(NavigationService);
        const list = router.url;
        if (action !== 'add') {
            await navigation.navigateToProductEditAsync('abc-123');
            expect(router.url).toBe(list.replace('/products?', '/products/abc-123/edit?'));
        }
        if (action !== 'edit') {
            const state = action === 'copy' ? { copyFrom: { id: 'abc-123' } } : { initialName: 'сыр & мёд' };
            await navigation.navigateToProductAddAsync({ state });
            expect(router.url).toBe(list.replace('/products?', '/products/add?'));
            expect(router.lastSuccessfulNavigation()?.extras.state).toEqual(state);
        }

        await navigation.navigateToProductListAsync();
        expect(router.url).toBe(list);
        expect(router.lastSuccessfulNavigation()?.extras.state).toBeUndefined();
    });

    it('replaces the old search before opening the editor and returns to the first page of favorites', async () => {
        await RouterTestingHarness.create('/products?favoritesOnly=true&search=old&page=3');
        const navigation = TestBed.inject(NavigationService);
        await navigation.navigateToProductAddAsync({
            state: { barcode: '0123456789012' },
            queryParams: { search: '0123456789012', page: null },
        });
        await navigation.navigateToProductListAsync();
        expect(TestBed.inject(Router).url).toBe('/products?favoritesOnly=true&search=0123456789012');
    });
});

describe('NavigationService localized public entry', () => {
    let context: ReturnType<typeof createNavigationContext>;

    beforeEach(() => {
        context = createNavigationContext();
    });

    it.each<AuthMode>(['login', 'register'])('preserves Russian locale and the return URL for %s entry', async mode => {
        context.currentLanguage.mockReturnValue('ru');
        const returnUrl = '/meals?dateFrom=2026-10-18&dateTo=2026-10-18';

        await context.service.navigateToAuthAsync(mode, returnUrl);

        expect(context.routerSpy.navigate).toHaveBeenCalledWith(['/ru'], { queryParams: { auth: mode, returnUrl } });
    });

    it('returns to the Russian public landing after leaving the application', async () => {
        context.currentLanguage.mockReturnValue('ru');

        await context.service.navigateToLandingAsync();

        expect(context.routerSpy.navigate).toHaveBeenCalledWith(['/ru']);
    });

    it('uses the current language when the preference changes after service creation', async () => {
        await context.service.navigateToAuthAsync('login');
        context.currentLanguage.mockReturnValue('ru');

        await context.service.navigateToAuthAsync('register');

        expect(context.routerSpy.navigate).toHaveBeenLastCalledWith(['/ru'], { queryParams: { auth: 'register' } });
    });

    it('keeps unsupported locale values within the configured public roots', async () => {
        context.currentLanguage.mockReturnValue('https://outside.audit-r5.test');

        await context.service.navigateToAuthAsync('login');

        expect(context.routerSpy.navigate).toHaveBeenCalledWith(['/'], { queryParams: { auth: 'login' } });
    });
});
