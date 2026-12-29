import { Location, PlatformLocation } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, firstValueFrom } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { isRecord } from '../../../shared/lib/unknown-value.utils';
import { RecipeNavigationService } from './recipe-navigation.service';

@Component({
    template: '',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class NavigationDestinationComponent {}

const ENTRY_ID = '6078bb84-623a-4ab7-ad78-170531fea7a4';
const LIST = '/recipes?scope=favorites&layout=list';

type Destination = {
    url: string;
    openAsync: (navigation: RecipeNavigationService) => Promise<void>;
};

const destinations: readonly Destination[] = [
    { url: '/recipes', openAsync: async navigation => navigation.navigateToRecipeListAsync() },
    { url: '/recipes/add', openAsync: async navigation => navigation.navigateToRecipeAddAsync() },
    { url: `/recipes/${ENTRY_ID}/edit`, openAsync: async navigation => navigation.navigateToRecipeEditAsync(ENTRY_ID) },
    { url: `/recipes/${ENTRY_ID}/copy`, openAsync: async navigation => navigation.navigateToRecipeCopyAsync(ENTRY_ID) },
];

describe('navigation into recipe screens', () => {
    beforeEach(async () => {
        TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', component: NavigationDestinationComponent }])] });
        const router = TestBed.inject(Router);
        router.setUpLocationChangeListener();
        await RouterTestingHarness.create('/dashboard');
        await router.navigateByUrl(LIST);
    });

    it.each(destinations)('preserves the current collection and layout when navigating to $url', async ({ url, openAsync }) => {
        await openAsync(TestBed.inject(RecipeNavigationService));
        expect(TestBed.inject(Router).url).toBe(`${url}?scope=favorites&layout=list`);
    });

    it.each(destinations.slice(1))('returns from $url without another list or editor on Back', async ({ openAsync }) => {
        const router = TestBed.inject(Router);
        const location = TestBed.inject(Location);
        const state = location.getState();
        location.replaceState(LIST, '', { ...(isRecord(state) ? state : {}), recipeScroll: 425 });
        const navigation = TestBed.inject(RecipeNavigationService);
        await openAsync(navigation);
        await navigation.navigateToRecipeListAsync();
        expect(router.url).toBe(LIST);
        expect(location.getState()).toMatchObject({ recipeScroll: 425 });
        await expectBackToAsync('/dashboard');
    });

    it('replaces an editor reached by a direct URL instead of leaving the app or reopening it on Back', async () => {
        const router = TestBed.inject(Router);
        await router.navigateByUrl('/recipes/add?page=3', { replaceUrl: true });
        await TestBed.inject(RecipeNavigationService).navigateToRecipeListAsync();
        expect(router.url).toBe('/recipes?page=3');
        await expectBackToAsync('/dashboard');
    });

    it('does not wait for a dialog left in restored history after a reload', async () => {
        const router = TestBed.inject(Router);
        await router.navigateByUrl('/recipes/add', { replaceUrl: true, state: { __fdUiDialog: { id: 'old' } } });
        await TestBed.inject(RecipeNavigationService).navigateToRecipeListAsync();
        expect(router.url).toBe('/recipes');
    });
});

async function expectBackToAsync(url: string): Promise<void> {
    const router = TestBed.inject(Router);
    const back = firstValueFrom(router.events.pipe(filter(event => event instanceof NavigationEnd)));
    TestBed.inject(Location).back();
    const destination = await back;
    expect(destination.urlAfterRedirects).toBe(url);
}

describe('Dialog scroll handover', () => {
    beforeEach(async () => {
        TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', component: NavigationDestinationComponent }])] });
        await RouterTestingHarness.create(LIST);
    });
    function simulateDialog(): { release: () => void; off: ReturnType<typeof vi.fn> } {
        const location = TestBed.inject(Location);
        location.go(LIST, '', { recipeScroll: 310, __fdUiDialog: { id: 'open' } });
        const off = vi.fn();
        let release = (): void => {
            throw new Error('No popstate listener');
        };
        vi.spyOn(TestBed.inject(PlatformLocation), 'onPopState').mockImplementation(callback => {
            release = (): void => {
                callback({ type: 'popstate', state: null });
            };
            return off;
        });
        return {
            release: (): void => {
                release();
            },
            off,
        };
    }
    it.each([null, { retained: true }])('restores the list offset when the overlay releases to %j', async state => {
        const { release, off } = simulateDialog();
        const location = TestBed.inject(Location);
        const pending = TestBed.inject(RecipeNavigationService).navigateToRecipeAddAsync();
        location.replaceState(LIST, '', state);
        const replace = vi.spyOn(location, 'replaceState');
        release();
        await pending;
        expect(off).toHaveBeenCalledOnce();
        expect(replace).toHaveBeenCalledWith(LIST, '', { ...state, recipeScroll: 310 });
        expect(TestBed.inject(Router).url).toContain('/recipes/add');
    });
    it('does not open the editor over a newer navigation', async () => {
        const { release } = simulateDialog();
        const pending = TestBed.inject(RecipeNavigationService).navigateToRecipeAddAsync();
        const router = TestBed.inject(Router);
        await router.navigateByUrl('/dashboard');
        release();
        await pending;
        expect(router.url).toBe('/dashboard');
    });
    it('restores a saved offset from a direct editor URL', async () => {
        const router = TestBed.inject(Router);
        await router.navigateByUrl('/recipes/add', { state: { recipeScroll: 155 } });
        await TestBed.inject(RecipeNavigationService).navigateToRecipeListAsync();
        expect(TestBed.inject(Location).getState()).toMatchObject({ recipeScroll: 155 });
    });
});

it('does not register a direct editor entry as a return to the list', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', component: NavigationDestinationComponent }])] });
    await RouterTestingHarness.create('/dashboard');
    await TestBed.inject(RecipeNavigationService).navigateToRecipeAddAsync();
    expect(TestBed.inject(Router).url).toBe('/recipes/add');
    expect(TestBed.inject(Router).lastSuccessfulNavigation()?.extras.state?.['recipeListUrl']).toBeUndefined();
});
