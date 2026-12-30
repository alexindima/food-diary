import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PublicAuthDialogService } from './public-auth-dialog.service';
import { PublicAuthNavigationService } from './public-auth-navigation.service';

function setup(path: string): {
    service: PublicAuthNavigationService;
    router: { url: string; navigate: ReturnType<typeof vi.fn> };
    close: Subject<void>;
    openAsync: ReturnType<typeof vi.fn>;
} {
    const router = { url: path, navigate: vi.fn().mockResolvedValue(true) };
    const close = new Subject<void>();
    const openAsync = vi.fn().mockResolvedValue({ afterClosed: () => close });
    TestBed.configureTestingModule({
        providers: [
            { provide: Router, useValue: router },
            { provide: PublicAuthDialogService, useValue: { openAsync } },
        ],
    });
    return { service: TestBed.inject(PublicAuthNavigationService), router, close, openAsync };
}

describe('PublicAuthNavigationService', () => {
    it.each(['/', '/ru'])('replaces the home dialog history entry at %s', async url => {
        const { router, service } = setup(url);
        await expect(service.navigateAsync('register')).resolves.toBe(true);
        expect(router.navigate).toHaveBeenCalledWith(
            [url],
            expect.objectContaining({ queryParams: { auth: 'register' }, replaceUrl: true }),
        );
    });

    it.each([
        ['/ru/meal-planner', '/meal-plans'],
        ['/intermittent-fasting', '/fasting'],
        ['/ru/calorie-counter?ref=sample', '/meals'],
        ['/weight-tracker', '/weight-history'],
        ['/ru/dietologist-collaboration', '/profile'],
        ['/shopping-list-for-meal-planning', '/shopping-lists'],
        ['/nutrition-tracker', '/statistics'],
        ['/ru/pricing', '/premium'],
        ['/ru/explore?category=soups&page=2', '/ru/explore?category=soups&page=2'],
        ['/explore/recipe-id#recipe-steps', '/explore/recipe-id#recipe-steps'],
    ])('opens in place and returns to the intended feature for %s', async (url, returnUrl) => {
        const { service, router, openAsync, close } = setup(url);
        const first = service.navigateAsync('register');
        await expect(service.navigateAsync('register')).resolves.toBe(false);
        expect(openAsync).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ mode: 'register', returnUrl }));
        close.next();
        await expect(first).resolves.toBe(true);
        openAsync.mockResolvedValueOnce({ afterClosed: () => of(null) });
        await expect(service.navigateAsync('login')).resolves.toBe(true);
        expect(router.navigate).not.toHaveBeenCalled();
    });
});

it('rejects a delayed dialog after leaving the source page', async () => {
    const { service, router, openAsync } = setup('/pricing');
    openAsync.mockImplementationOnce(({ canOpen }: { canOpen: () => boolean }) => {
        expect(canOpen()).toBe(true);
        router.url = '/explore';
        expect(canOpen()).toBe(false);
        return null;
    });
    await expect(service.navigateAsync('login')).resolves.toBe(false);
    expect(openAsync).toHaveBeenCalledOnce();
});
