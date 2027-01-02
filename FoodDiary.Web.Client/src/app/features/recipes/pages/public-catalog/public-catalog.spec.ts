import { HttpStatusCode } from '@angular/common/http';
import { computed, RESPONSE_INIT, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router, RouterLink, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiSelectComponent } from 'fd-ui-kit';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { MS_PER_HOUR, MS_PER_SECOND } from '../../../../shared/lib/time.constants';
import type { PageOf } from '../../../../shared/models/page-of.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { CatalogDiaryFacade } from '../../lib/catalog-diary.facade';
import { CATALOG_SEARCH_LIMIT } from '../../lib/catalog-filters';
import { CatalogGoalsFacade } from '../../lib/catalog-goals.facade';
import { PublicCatalogFavoritesFacade } from '../../lib/public-catalog-favorites.facade';
import { publicRecipeFixture } from '../../lib/public-recipe.test-helper';
import { PublicRecipesFacade } from '../../lib/public-recipes.facade';
import type { PublicRecipe } from '../../models/public-recipe.data';
import { CatalogResultsComponent } from './catalog-results';
import { PublicRecipeCatalogComponent } from './public-catalog';

const facade = { query: vi.fn<PublicRecipesFacade['query']>(), getCategories: vi.fn().mockReturnValue(of([])) };
const signedIn = signal(false);
const profileZone = signal<string | null>(null);
const loadingGoals = signal(false);
const diaryBusy = signal(false);
const daily = signal<{ calories: number; protein: number; fat: number; carbs: number; calorieGoal?: number } | null>(null);
const chooseAsync = vi.fn<CatalogDiaryFacade['chooseAsync']>();
const CATALOG_PAGES = 3;
const CATALOG_ITEMS = 41;
const CATALOG_FILTER_WAIT_MS = 400;
beforeEach(() => {
    signedIn.set(false);
    profileZone.set(null);
    loadingGoals.set(false);
    diaryBusy.set(false);
    daily.set(null);
    chooseAsync.mockReset().mockResolvedValue(false);
    facade.query
        .mockReset()
        .mockImplementation(filters => of({ data: [publicRecipeFixture()], page: filters.page, limit: 20, totalPages: 3, totalItems: 41 }));
    TestBed.configureTestingModule({
        providers: [
            provideRouter(
                [
                    { path: 'explore', component: PublicRecipeCatalogComponent },
                    { path: 'ru/explore', component: PublicRecipeCatalogComponent },
                ],
                withComponentInputBinding(),
            ),
            provideTranslateTesting(),
            { provide: AuthService, useValue: { isAuthenticated: signedIn, getUserId: (): string => 'owner' } },
        ],
    });
    TestBed.overrideComponent(PublicRecipeCatalogComponent, {
        set: {
            providers: [
                { provide: PublicRecipesFacade, useValue: facade },
                {
                    provide: CatalogGoalsFacade,
                    useValue: {
                        remaining: daily,
                        displayed: computed(() => (loadingGoals() && daily() === null ? undefined : daily())),
                        incompleteDay: signal(false),
                        loading: loadingGoals,
                        failed: signal(false),
                        refresh: vi.fn(),
                        day: signal(new Date()),
                        zone: profileZone,
                    },
                },
                { provide: CatalogDiaryFacade, useValue: { busy: diaryBusy, chooseAsync } },
                {
                    provide: PublicCatalogFavoritesFacade,
                    useValue: {
                        savedIds: signal(new Set()),
                        busyIds: signal(new Set()),
                        message: signal(null),
                        toggleAsync: vi.fn(),
                        showRecipes: vi.fn(),
                    },
                },
            ],
        },
    });
});
it.each(['/explore', '/ru/explore'])('renders crawlable relative links for %s and retains the selected page', async path => {
    TestBed.inject(TranslateService).use(path === '/explore' ? 'en' : 'ru');
    const harness = await openCatalogAsync(path);
    const pager = 'fd-catalog-pager a';
    const root = harness.routeNativeElement;
    if (root === null) {
        throw new Error('Missing recipe catalog');
    }
    const links = root.querySelectorAll<HTMLAnchorElement>(pager);
    expect(links[1]?.getAttribute('href')).toBe(`${path}?page=2`);
    links[1]?.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(TestBed.inject(Router).url).toBe(`${path}?page=2`);
    expect(root.querySelector(`${pager}[aria-current="page"]`)?.textContent).toBe('2');
    expect(root.querySelector(pager)?.getAttribute('href')).toBe(path);
});
it('keeps search and language filters in guest pagination', async () => {
    const harness = await openCatalogAsync('/explore?search=Soup&language=all');
    const href = harness.routeNativeElement?.querySelectorAll('fd-catalog-pager a')[1]?.getAttribute('href');
    expect(href).toContain('language=all');
    expect(href).toContain('search=Soup');
    expect(href).toContain('page=2');
});
it('loads bookmarked filters and page without resetting to the first page', async () => {
    const harness = await openCatalogAsync('/explore?page=2&search=Soup&category=soups&maxTotalTime=30');
    expect(harness.routeNativeElement?.querySelectorAll('h1')).toHaveLength(1);
    expect(harness.routeNativeElement?.querySelectorAll('.catalog-search input')).toHaveLength(1);
    expect(harness.routeNativeElement?.querySelector('.catalog-intro input')).toBeInstanceOf(HTMLInputElement);
    expect(facade.query).toHaveBeenLastCalledWith({
        page: 2,
        search: 'Soup',
        category: 'soups',
        maxTotalTime: 30,
        sortBy: 'newest',
        language: 'en',
    });
    expect(harness.routeNativeElement?.querySelector('a[href="/explore/recipe"]')).toBeInstanceOf(HTMLAnchorElement);
    const link = (): RouterLink => harness.fixture.debugElement.query(By.css('.catalog-card-link')).injector.get(RouterLink);
    expect(link().state).toEqual({
        catalogLocale: 'en',
        catalogQuery: { page: '2', search: 'Soup', category: 'soups', maxTotalTime: '30' },
    });
    await harness.navigateByUrl('/explore?page=3&search=Soup&category=soups&maxTotalTime=30');
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(link().state).toEqual({
        catalogLocale: 'en',
        catalogQuery: { page: '3', search: 'Soup', category: 'soups', maxTotalTime: '30' },
    });
    expect(facade.query).toHaveBeenLastCalledWith({
        page: 3,
        search: 'Soup',
        category: 'soups',
        maxTotalTime: 30,
        sortBy: 'newest',
        language: 'en',
    });
});
it('preserves signed-in catalog query parameters when following the recipe link', async () => {
    signedIn.set(true);
    const harness = await openCatalogAsync('/explore?page=2&meal=DINNER');
    expect(harness.routeNativeElement?.querySelector('.catalog-card-link')?.getAttribute('href')).toBe(
        '/explore/recipe?page=2&meal=DINNER',
    );
});
it('uses the first repeated query value, skips unrelated changes, and resets removed filters', async () => {
    const bookmark = '/explore?page=2&page=3&search=Soup&search=Salad&category=soups&maxTotalTime=30&sortBy=name&language=ru';
    const harness = await openCatalogAsync(bookmark);
    expect(facade.query).toHaveBeenCalledExactlyOnceWith({
        page: 2,
        search: 'Soup',
        category: 'soups',
        maxTotalTime: 30,
        sortBy: 'name',
        language: 'ru',
    });

    await harness.navigateByUrl(`${bookmark}&utm_source=newsletter`);
    await harness.fixture.whenStable();
    expect(facade.query).toHaveBeenCalledOnce();

    await harness.navigateByUrl('/explore?utm_source=newsletter');
    await harness.fixture.whenStable();
    expect(facade.query).toHaveBeenCalledTimes(2);
    expect(facade.query).toHaveBeenLastCalledWith({
        page: 1,
        search: '',
        category: '',
        maxTotalTime: undefined,
        sortBy: 'newest',
        language: 'en',
    });
    expect(harness.routeNativeElement?.querySelector<HTMLInputElement>('.catalog-filters input')?.value).toBe('');
});
it('recovers a stale bookmarked page without claiming a nonempty catalog is empty', async () => {
    facade.query.mockImplementation(filters =>
        of({
            data: filters.page > CATALOG_PAGES ? [] : [publicRecipeFixture()],
            page: filters.page,
            limit: 20,
            totalPages: 3,
            totalItems: 41,
        }),
    );
    const harness = await RouterTestingHarness.create('/explore?page=4&sortBy=name&maxTotalTime=60');
    await harness.fixture.whenStable();
    expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ page: 3, sortBy: 'name', maxTotalTime: 60 }));
    expect(TestBed.inject(Router).url).toContain('page=3');
    expect(harness.routeNativeElement?.querySelector('.catalog-state h2')).toBeNull();
});
it('returns to page one exactly once when a bookmarked page has no results', async () => {
    facade.query.mockImplementation(filters => of({ data: [], page: filters.page, limit: 20, totalPages: 0, totalItems: 0 }));
    const stalePage = CATALOG_PAGES + 1;
    const harness = await openCatalogAsync(`/explore?page=${stalePage}`);
    expect(facade.query.mock.calls.map(([filters]) => filters.page)).toEqual([stalePage, 1]);
    const router = TestBed.inject(Router);
    expect(router.parseUrl(router.url).queryParamMap.has('page')).toBe(false);
    expect(harness.routeNativeElement?.querySelector('.catalog-state')).toBeInstanceOf(HTMLElement);
});
it('normalizes unsupported pages before the request and stops on a genuine empty result', async () => {
    facade.query.mockImplementation(filters => of({ data: [], page: filters.page, limit: 20, totalPages: 0, totalItems: 0 }));
    const harness = await RouterTestingHarness.create('/explore?page=999999&sortBy=name');
    await harness.fixture.whenStable();
    expect(facade.query).toHaveBeenCalled();
    expect(facade.query.mock.calls.every(([filters]) => filters.page === 1)).toBe(true);
    expect(facade.query.mock.calls.length).toBeLessThanOrEqual(2);
    expect(TestBed.inject(Router).url).not.toContain('page=');
    expect(TestBed.inject(Router).url).toContain('sortBy=name');
    expect(harness.routeNativeElement?.querySelector('.catalog-state')).toBeInstanceOf(Element);
});
it('does not let a pending stale page or error overwrite a new filter draft', async () => {
    const pending = new Subject<PageOf<PublicRecipe>>();
    facade.query.mockReturnValueOnce(pending);
    const harness = await RouterTestingHarness.create('/explore?page=4');
    expect(pending.observed).toBe(true);
    const input = harness.routeNativeElement?.querySelector<HTMLInputElement>('input');
    if (input === null || input === undefined) {
        throw new Error('Catalog search input was not rendered');
    }
    input.value = 'new draft';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    pending.next({ data: [], page: 4, limit: 20, totalPages: 3, totalItems: 41 });
    pending.error(new Error('old request'));
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(TestBed.inject(Router).url).toContain('page=4');
    expect(harness.routeNativeElement?.querySelector('[role="alert"]')).toBeNull();
    expect(input.value).toBe('new draft');
});

it('renders a pending result when the search draft changes only in trailing whitespace', async () => {
    const pending = new Subject<PageOf<PublicRecipe>>();
    facade.query.mockReturnValueOnce(pending);
    const url = '/explore?search=Soup&language=en';
    const harness = await RouterTestingHarness.create(url);
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    const input = harness.routeNativeElement?.querySelector<HTMLInputElement>('.catalog-filters input');
    if (input === null || input === undefined) {
        throw new Error('Catalog search input was not rendered');
    }

    vi.useFakeTimers();
    try {
        input.value = 'Soup ';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        harness.detectChanges();
        pending.next({ data: [publicRecipeFixture()], page: 1, limit: 20, totalPages: CATALOG_PAGES, totalItems: CATALOG_ITEMS });
        pending.complete();
        await vi.advanceTimersByTimeAsync(CATALOG_FILTER_WAIT_MS);
        harness.detectChanges();

        expect(router.url).toBe(url);
        expect(facade.query).toHaveBeenCalledOnce();
        expect(harness.routeNativeElement?.querySelector('.catalog-grid')?.textContent).toContain('Soup');
        expect(navigate).not.toHaveBeenCalled();
    } finally {
        vi.useRealTimers();
    }
});

it('cancels a pending bookmarked page when another URL is applied', async () => {
    const pending = new Subject<PageOf<PublicRecipe>>();
    facade.query.mockReturnValueOnce(pending);
    const harness = await RouterTestingHarness.create('/explore?page=4');
    expect(pending.observed).toBe(true);

    await harness.navigateByUrl('/explore?page=2&search=Soup');
    expect(pending.observed).toBe(false);
    pending.next({ data: [], page: 4, limit: 20, totalPages: CATALOG_PAGES, totalItems: CATALOG_ITEMS });
    await harness.fixture.whenStable();

    const router = TestBed.inject(Router);
    expect(router.parseUrl(router.url).queryParams).toEqual({ page: '2', search: 'Soup' });
    expect(harness.routeNativeElement?.querySelector('.catalog-grid')?.textContent).toContain('Soup');
});
it('shows total results without a reset action in the filter bar', async () => {
    const harness = await openCatalogAsync('/explore');
    expect(harness.routeNativeElement?.querySelector('.catalog-summary')?.textContent).toContain('PUBLIC_RECIPES.COUNT_OTHER');
    expect(harness.routeNativeElement?.querySelector('.catalog-filters fd-ui-button')).toBeNull();
    await harness.navigateByUrl('/explore?maxTotalTime=37');
    expect(harness.routeNativeElement?.querySelector('.catalog-filters fd-ui-button')).toBeNull();
    expect(facade.query).toHaveBeenLastCalledWith({
        page: 1,
        search: '',
        category: '',
        maxTotalTime: 37,
        sortBy: 'newest',
        language: 'en',
    });
});
it('reuses the preset times when unrelated filters change and never duplicates a bookmarked preset', async () => {
    const harness = await openCatalogAsync('/explore?maxTotalTime=30');
    const select = catalogTimeSelect(harness);
    const presets = select.options();
    expect(presets.map(option => option.value)).toEqual(['', '15', '30', '60']);
    expect(select.value()).toBe('30');

    await harness.navigateByUrl('/explore?search=Soup&maxTotalTime=30');
    await harness.fixture.whenStable();
    expect(select.options()).toBe(presets);
});

it.each(['030', '30.0'])('matches the bookmarked value %s to the standard 30-minute option', async value => {
    const harness = await openCatalogAsync(`/explore?maxTotalTime=${value}`);
    const select = catalogTimeSelect(harness);
    expect(select.value()).toBe('30');
    expect(select.options().map(option => option.value)).toEqual(['', '15', '30', '60']);
    expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ maxTotalTime: 30 }));
});

it('translates custom and preset times on language change while keeping the bookmarked time selected', async () => {
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { PUBLIC_RECIPES: { ANY_TIME: 'Any time', TIME_UP_TO: 'Up to {{minutes}} min' } });
    translate.setTranslation('ru', { PUBLIC_RECIPES: { ANY_TIME: 'Любое время', TIME_UP_TO: 'До {{minutes}} мин' } });
    await firstValueFrom(translate.use('en'));
    const harness = await openCatalogAsync('/explore?maxTotalTime=37');
    const select = catalogTimeSelect(harness);
    expect(select.options().map(option => option.label)).toEqual([
        'Any time',
        'Up to 15 min',
        'Up to 30 min',
        'Up to 60 min',
        'Up to 37 min',
    ]);

    await firstValueFrom(translate.use('ru'));
    await harness.fixture.whenStable();
    expect(select.options().map(option => option.label)).toEqual(['Любое время', 'До 15 мин', 'До 30 мин', 'До 60 мин', 'До 37 мин']);
    expect(select.value()).toBe('37');

    await harness.navigateByUrl('/explore?maxTotalTime=60');
    await harness.fixture.whenStable();
    expect(select.options().map(option => option.value)).toEqual(['', '15', '30', '60']);
    expect(select.value()).toBe('60');
});

it('filters by explicit language and supports all languages', async () => {
    const harness = await RouterTestingHarness.create('/explore?language=ru&page=2');
    expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ language: 'ru', page: 2 }));
    await harness.navigateByUrl('/explore?language=all');
    expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ language: undefined }));
    await harness.navigateByUrl('/explore?language=invalid');
    expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ language: 'en' }));
});
it('applies the selected category and returns to the first page with the other filters intact', async () => {
    const harness = await RouterTestingHarness.create('/explore?page=2&search=Soup&maxTotalTime=30&language=ru');
    selectCatalogOption(harness, 'fd-public-category-filter button', 'RECIPE_CATEGORIES.desserts');

    await vi.waitFor(() => {
        expect(facade.query).toHaveBeenLastCalledWith({
            page: 1,
            search: 'Soup',
            category: 'desserts',
            maxTotalTime: 30,
            sortBy: 'newest',
            language: 'ru',
        });
    });
    const router = TestBed.inject(Router);
    const params = router.parseUrl(router.url).queryParamMap;
    expect(params.get('category')).toBe('desserts');
    expect(params.has('page')).toBe(false);
});
it('writes the all-languages selection to the URL and drops the language constraint from the request', async () => {
    const harness = await RouterTestingHarness.create('/explore?page=2&language=ru&sortBy=name');
    selectCatalogOption(harness, 'button[aria-label="RECIPE_LANGUAGE.LABEL"]', 'RECIPE_LANGUAGE.ALL');

    await vi.waitFor(() => {
        expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, sortBy: 'name', language: undefined }));
    });
    const router = TestBed.inject(Router);
    expect(router.parseUrl(router.url).queryParamMap.get('language')).toBe('all');
});
it('resets active filters from the empty catalog including the chosen sort order', async () => {
    facade.query.mockImplementation(filters => {
        const hasSearch = filters.search.length > 0;
        return of({
            data: hasSearch ? [] : [publicRecipeFixture()],
            page: filters.page,
            limit: 20,
            totalPages: hasSearch ? 0 : CATALOG_PAGES,
            totalItems: hasSearch ? 0 : CATALOG_ITEMS,
        });
    });
    const harness = await openCatalogAsync('/explore?search=Unavailable&category=desserts&language=all&sortBy=name&maxTotalTime=30');
    catalogButton(harness, '.catalog-state button').click();
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(facade.query).toHaveBeenLastCalledWith({
        page: 1,
        search: '',
        category: '',
        maxTotalTime: undefined,
        sortBy: 'newest',
        language: 'en',
    });
    expect(harness.routeNativeElement?.querySelector('.catalog-grid')?.textContent).toContain('Soup');
    const router = TestBed.inject(Router);
    expect(router.parseUrl(router.url).queryParams).toEqual({ language: 'en' });
});
it('preserves server sorting on bookmarked pages and normalizes unknown orders', async () => {
    const harness = await RouterTestingHarness.create('/explore?page=2&sortBy=fastest');
    expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, sortBy: 'fastest' }));
    await harness.navigateByUrl('/explore?page=3&sortBy=name');
    expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ page: 3, sortBy: 'name' }));
    for (const sortBy of ['oldest', 'slowest', 'name_desc']) {
        await harness.navigateByUrl(`/explore?page=2&sortBy=${sortBy}`);
        expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, sortBy }));
    }
    await harness.navigateByUrl('/explore?sortBy=unknown');
    expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, sortBy: 'newest' }));
});
it('uses the current language plural rule for the total count', async () => {
    const harness = await openCatalogAsync('/explore');
    const translate = TestBed.inject(TranslateService);
    translate.use('ru');
    harness.detectChanges();
    await harness.fixture.whenStable();
    expect(harness.routeNativeElement?.querySelector('.catalog-summary')?.textContent).toContain('PUBLIC_RECIPES.COUNT_ONE');
    translate.use('en');
    harness.detectChanges();
    await harness.fixture.whenStable();
    expect(harness.routeNativeElement?.querySelector('.catalog-summary')?.textContent).toContain('PUBLIC_RECIPES.COUNT_OTHER');
});
it('preserves a successful SSR response when catalog data is available', async () => {
    const response: ResponseInit = { status: HttpStatusCode.Ok };
    TestBed.overrideProvider(RESPONSE_INIT, { useValue: response });
    await openCatalogAsync('/explore');
    expect(response.status).toBe(HttpStatusCode.Ok);
});

it.each(['/explore', '/ru/explore'])('returns a temporary SSR failure for an unavailable catalog at %s', async path => {
    const response: ResponseInit = {};
    TestBed.overrideProvider(RESPONSE_INIT, { useValue: response });
    facade.query.mockReturnValueOnce(throwError(() => new Error('offline')));
    await openCatalogAsync(path);
    expect(response.status).toBe(HttpStatusCode.ServiceUnavailable);
});
it('shows a retryable failure rather than an empty catalog', async () => {
    facade.query.mockReturnValueOnce(throwError(() => new Error('offline')));
    const harness = await openCatalogAsync('/explore');
    expect(harness.routeNativeElement?.textContent).toContain('PUBLIC_RECIPES.ERROR');
    expect(harness.routeNativeElement?.querySelector('.catalog-state p')?.textContent).toContain('PUBLIC_RECIPES.CATALOG_UI.ERROR_HINT');
    catalogButton(harness, '[role="alert"] button').click();
    await harness.fixture.whenStable();
    expect(harness.routeNativeElement?.textContent).toContain('Soup');
    expect(facade.query).toHaveBeenCalledTimes(2);
});

it('limits invalid catalog links before querying and replaces them with a valid URL', async () => {
    const term = 'a'.repeat(CATALOG_SEARCH_LIMIT);
    await openCatalogAsync(`/explore?category=unknown&search=${term}b`);
    expect(facade.query.mock.calls.length).toBeGreaterThan(0);
    for (const [query] of facade.query.mock.calls) {
        expect(query).toEqual(expect.objectContaining({ search: term, category: '' }));
    }
    const router = TestBed.inject(Router);
    const params = router.parseUrl(router.url).queryParamMap;
    expect(params.has('category')).toBe(false);
    expect(params.get('search')).toBe(term);
});
it('keeps a response received between typing and clearing a transient search draft', async () => {
    const pending = new Subject<PageOf<PublicRecipe>>();
    facade.query.mockReturnValueOnce(pending);
    const harness = await RouterTestingHarness.create('/explore');
    const field = harness.routeNativeElement?.querySelector<HTMLInputElement>('.catalog-filters input');
    if (!(field instanceof HTMLInputElement)) {
        throw new Error('Search field missing');
    }
    field.value = 'X';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    harness.detectChanges();
    pending.next({ data: [publicRecipeFixture()], page: 1, limit: 20, totalPages: 1, totalItems: 1 });
    pending.complete();
    harness.detectChanges();
    field.value = '';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(facade.query).toHaveBeenCalledOnce();
    expect(harness.routeNativeElement?.querySelector('.catalog-grid')?.textContent).toContain('Soup');
    expect(harness.routeNativeElement?.querySelector('.catalog-content [aria-busy="true"]')).toBeNull();
});
it.each([true, false])('reserves the summary and only the signed-in footer while loading without matching (signed in %s)', async owner => {
    signedIn.set(owner);
    const pending = new Subject<PageOf<PublicRecipe>>();
    facade.query.mockReturnValueOnce(pending);
    const harness = await RouterTestingHarness.create('/explore?match=0');
    harness.detectChanges();
    const root = harness.routeNativeElement;
    assert.instanceOf(root, HTMLElement);
    expect(root.querySelector('.catalog-summary--loading')).toBeInstanceOf(HTMLElement);
    expect(root.querySelector('fd-public-recipe-card-skeleton .catalog-card.fd-ui-card-surface')).toBeInstanceOf(HTMLDivElement);
    const footer = root.querySelector('fd-public-recipe-card-skeleton .catalog-result');
    expect(footer).toBeInstanceOf(HTMLElement);
    expect(footer?.hasAttribute('hidden')).toBe(!owner);

    const recipe = { ...publicRecipeFixture(), missingIngredientCount: 0 };
    pending.next({ data: [recipe], page: 1, limit: 20, totalPages: 1, totalItems: 1 });
    pending.complete();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(root.querySelector('.catalog-summary--loading')).toBeNull();
    expect(root.querySelector('fd-public-recipe-card article.catalog-card.fd-ui-card-surface')).toBeInstanceOf(HTMLElement);
    const result = root.querySelector('fd-public-recipe-card .catalog-result');
    expect(result).toBeInstanceOf(HTMLElement);
    expect(result?.hasAttribute('hidden')).toBe(!owner);
    if (owner) {
        diaryBusy.set(true);
        harness.detectChanges();
        expect(result?.hasAttribute('hidden')).toBe(false);
        expect(root.querySelector('.catalog-add button:disabled')).toBeInstanceOf(HTMLButtonElement);
    }
});
it('waits for the budget and refreshes stale portions without retrying the diary write', async () => {
    signedIn.set(true);
    loadingGoals.set(true);
    const harness = await openCatalogAsync('/explore?meal=DINNER');
    expect(harness.routeNativeElement?.querySelector('fd-public-catalog-intro')).toBeNull();
    expect(facade.query).not.toHaveBeenCalled();
    const base = { ...publicRecipeFixture(), missingIngredientCount: 0, servings: 1, totalCalories: 400, portionGroup: 'balanced' };
    const first = { ...base, recommendedPortions: 0.75, servingRevision: 'original' };
    const updated = { ...base, recommendedPortions: 0.5, totalCalories: 600, servingRevision: 'changed' };
    const page = { page: 1, limit: 20, totalItems: 1, totalPages: 1 };
    facade.query.mockReturnValueOnce(of({ ...page, data: [first] })).mockReturnValueOnce(of({ ...page, data: [updated] }));
    daily.set({ calorieGoal: 2000, calories: 300, protein: 30, fat: 15, carbs: 56 });
    loadingGoals.set(false);
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
    chooseAsync.mockResolvedValueOnce(true);
    catalogButton(harness, '.catalog-add button').click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(chooseAsync).toHaveBeenCalledExactlyOnceWith(first, daily(), first.recommendedPortions, 'DINNER');
    expect(facade.query).toHaveBeenCalledTimes(2);
    expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ remainingCalories: 300, smartPortions: true }));
    expect(harness.routeNativeElement?.querySelector('.catalog-portion')?.textContent).toContain('PUBLIC_RECIPES.CARD.PORTION');
    catalogButton(harness, '.catalog-add button').click();
    await harness.fixture.whenStable();
    expect(chooseAsync).toHaveBeenLastCalledWith(updated, daily(), updated.recommendedPortions, 'DINNER');
});

it('displays mixed serving sizes in a single request and sends the chosen row to the diary', async () => {
    signedIn.set(true);
    daily.set({ calorieGoal: 2000, calories: 480, protein: 30, fat: 15, carbs: 56 });
    const base = { ...publicRecipeFixture(), missingIngredientCount: 0, servings: 1, portionGroup: 'protein' };
    const chicken = { ...base, totalCalories: 560, totalProteins: 40, totalFats: 16, totalCarbs: 64, recommendedPortions: 0.75 };
    const soup = {
        ...base,
        id: entityId<'recipe'>('soup'),
        totalCalories: 320,
        totalProteins: 24,
        totalFats: 8,
        totalCarbs: 38,
        recommendedPortions: 1.25,
    };
    facade.query.mockReturnValueOnce(of({ data: [chicken, soup], page: 1, limit: 20, totalPages: 1, totalItems: 2 }));
    const harness = await openCatalogAsync('/explore?saved=1&meal=DINNER');
    expect(facade.query).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            remainingCalories: 480,
            remainingProtein: 30,
            favoritesOnly: true,
            smartPortions: true,
            snack: false,
            snackCalories: 200,
        }),
    );
    const cards = harness.routeNativeElement?.querySelectorAll('fd-public-recipe-card');
    expect(cards).toHaveLength(2);
    expect(cards?.[0]?.querySelector('.catalog-calories')?.textContent).toContain('420');
    expect(cards?.[1]?.querySelector('.catalog-calories')?.textContent).toContain('400');
    catalogButton(harness, 'fd-public-recipe-card:last-child .catalog-add button').click();
    await harness.fixture.whenStable();
    expect(chooseAsync).toHaveBeenCalledExactlyOnceWith(soup, daily(), soup.recommendedPortions, 'DINNER');
    await harness.navigateByUrl('/explore?match=0');
    await harness.fixture.whenStable();
    expect(facade.query).toHaveBeenLastCalledWith({
        category: '',
        language: 'en',
        maxTotalTime: undefined,
        page: 1,
        search: '',
        sortBy: 'newest',
    });
});

it('changes the meal before paging, restores it from the URL and never puts nutrition targets in the URL', async () => {
    signedIn.set(true);
    daily.set({ calorieGoal: 1800, calories: 90, protein: 10, fat: 2, carbs: 15 });
    const harness = await openCatalogAsync('/explore?meal=LUNCH&saved=1&page=2&sortBy=name');
    expect(facade.query).toHaveBeenCalledWith(expect.objectContaining({ page: 2, snack: false }));
    selectCatalogOption(harness, '.meal-picker button', 'PUBLIC_RECIPES.CATALOG_UI.SNACK_LIMIT');
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(facade.query).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, snack: true, snackCalories: 180, remainingCalories: 90, favoritesOnly: true, sortBy: 'name' }),
    );
    const router = TestBed.inject(Router);
    const params = router.parseUrl(router.url).queryParams;
    expect(params).toMatchObject({ meal: 'SNACK', saved: '1', sortBy: 'name' });
    expect(params).not.toHaveProperty('page');
    expect(router.url).not.toMatch(/remaining|snackCalories|calorieGoal/iu);
    await harness.navigateByUrl('/explore?meal=DINNER');
    await harness.fixture.whenStable();
    expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ snack: false }));
});

describe('Automatic catalog meal time', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        signedIn.set(true);
        profileZone.set('Asia/Kathmandu');
        daily.set({ calorieGoal: 1800, calories: 500, protein: 30, fat: 20, carbs: 45 });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it.each([
        ['2026-12-28T23:14:59Z', 'MEAL_TYPES.BREAKFAST', true, false],
        ['2026-12-29T05:14:59Z', 'MEAL_TYPES.LUNCH', false, false],
        ['2026-12-29T11:14:59Z', 'MEAL_TYPES.DINNER', false, false],
        ['2026-12-29T16:14:59Z', 'PUBLIC_RECIPES.CATALOG_UI.SNACK_LIMIT', false, true],
    ] as const)(
        'updates from %s to %s on the profile hour and only refetches across the snack boundary',
        async (start, label, from, to) => {
            vi.setSystemTime(new Date(start));
            vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
            const schedule = vi.spyOn(TestBed.inject(BrowserWindowService), 'setTimeout').mockReturnValue(null);
            const harness = await openCatalogAsync('/explore');
            expect(facade.query).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ snack: from }));
            const boundary = schedule.mock.calls.find(([, delay]) => delay === MS_PER_SECOND);
            if (boundary === undefined) {
                throw new Error('Missing timer for the next profile hour');
            }
            vi.setSystemTime(new Date(Date.parse(start) + MS_PER_SECOND));
            boundary[0]();
            await harness.fixture.whenStable();
            harness.detectChanges();
            expect(catalogButton(harness, '.meal-picker button').textContent).toContain(label);
            expect(facade.query).toHaveBeenCalledTimes(from === to ? 1 : 2);
            expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ snack: to }));
            expect(schedule).toHaveBeenCalledWith(expect.any(Function), MS_PER_HOUR);
        },
    );

    it('catches up once on resume and passes the new meal to the diary', async () => {
        vi.setSystemTime(new Date('2026-12-29T14:00:00Z'));
        const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        const recipe = { ...publicRecipeFixture(), missingIngredientCount: 0, recommendedPortions: 0.5 };
        facade.query.mockReturnValue(of({ data: [recipe], page: 1, limit: 20, totalPages: 1, totalItems: 1 }));
        const harness = await openCatalogAsync('/explore');
        vi.setSystemTime(new Date('2026-12-29T17:00:00Z'));
        document.dispatchEvent(new Event('visibilitychange'));
        await harness.fixture.whenStable();
        expect(facade.query).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ snack: false }));
        visibility.mockReturnValue('visible');
        document.dispatchEvent(new Event('visibilitychange'));
        await harness.fixture.whenStable();
        expect(facade.query).toHaveBeenLastCalledWith(expect.objectContaining({ snack: true }));
        window.dispatchEvent(new Event('focus'));
        await harness.fixture.whenStable();
        harness.detectChanges();
        expect(facade.query).toHaveBeenCalledTimes(2);
        catalogButton(harness, '.catalog-add button').click();
        await harness.fixture.whenStable();
        expect(chooseAsync).toHaveBeenCalledExactlyOnceWith(recipe, daily(), recipe.recommendedPortions, 'SNACK');
    });

    it('honours the bookmarked meal until it is removed and then resumes at the current time', async () => {
        vi.setSystemTime(new Date('2026-12-29T03:00:00Z'));
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
        const harness = await openCatalogAsync('/explore');
        await harness.navigateByUrl('/explore?meal=LUNCH');
        await harness.fixture.whenStable();
        facade.query.mockClear();
        vi.setSystemTime(new Date('2026-12-29T17:00:00Z'));
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('focus'));
        await harness.fixture.whenStable();
        expect(catalogButton(harness, '.meal-picker button').textContent).toContain('MEAL_TYPES.LUNCH');
        expect(facade.query).not.toHaveBeenCalled();
        await harness.navigateByUrl('/explore');
        await harness.fixture.whenStable();
        expect(facade.query).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ snack: true }));
    });
});

it('removes one collapsed filter at a time and keeps the other bookmarked filters and favorites', async () => {
    signedIn.set(true);
    const harness = await openCatalogAsync('/explore?saved=1&maxTotalTime=30&maxCalories=400&minProtein=25&sortBy=name&page=2');
    const selector = 'fd-active-filters .active-filters__chip button';
    const activeCount = 4;
    expect(harness.routeNativeElement?.querySelectorAll(selector)).toHaveLength(activeCount);
    catalogButton(harness, selector).click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelectorAll(selector)).toHaveLength(activeCount - 1);
    expect(facade.query).toHaveBeenLastCalledWith(
        expect.objectContaining({
            favoritesOnly: true,
            page: 1,
            sortBy: 'name',
            maxTotalTime: undefined,
            maxCaloriesPerServing: 400,
            minProteinPerServing: 25,
        }),
    );
    catalogButton(harness, 'fd-active-filters .active-filters__reset button').click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelectorAll(selector)).toHaveLength(0);
    expect(facade.query).toHaveBeenLastCalledWith({
        favoritesOnly: true,
        page: 1,
        sortBy: 'newest',
        language: 'en',
        maxTotalTime: undefined,
        category: '',
        search: '',
    });
});

it('offers to clear a search with no results without turning off matching or leaving favorites', async () => {
    signedIn.set(true);
    daily.set({ calories: 510, protein: 23, fat: 35, carbs: 42 });
    facade.query.mockImplementation(filters =>
        of({
            data: filters.search.length > 0 ? [] : [{ ...publicRecipeFixture(), missingIngredientCount: 0 }],
            page: 1,
            limit: 20,
            totalPages: filters.search.length > 0 ? 0 : 1,
            totalItems: filters.search.length > 0 ? 0 : 1,
        }),
    );
    const harness = await openCatalogAsync('/explore?saved=1&search=Nothing&sortBy=name');
    expect(harness.routeNativeElement?.querySelector('.catalog-state h2')?.textContent).toContain('CATALOG_UI.NO_RESULTS');
    catalogButton(harness, '.catalog-state button').click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(facade.query).toHaveBeenLastCalledWith(
        expect.objectContaining({ remainingCalories: 510, favoritesOnly: true, sortBy: 'newest', search: '' }),
    );
    expect(harness.routeNativeElement?.querySelector('.catalog-grid')?.textContent).toContain('Soup');
});

it('shows the saved-list explanation when there are no favorites even without matching', async () => {
    signedIn.set(true);
    daily.set({ calories: 100, protein: 8, fat: 1, carbs: 0 });
    facade.query.mockReturnValue(of({ data: [], page: 1, limit: 20, totalPages: 0, totalItems: 0 }));
    const harness = await openCatalogAsync('/explore?saved=1');
    expect(harness.routeNativeElement?.querySelector('.catalog-state h2')?.textContent).toContain('CATALOG_UI.EMPTY_SAVED');
    catalogButton(harness, '.catalog-state button').click();
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).not.toContain('saved=1');
});

const exceededGoal = -100;
const smallBudget = 15;
it.each([
    [exceededGoal, 'GOAL_REACHED'],
    [0, 'GOAL_REACHED'],
    [smallBudget, 'NO_MATCH'],
] as const)('offers to disable goals for %i kcal only if that will return recipes', async (calories, key) => {
    signedIn.set(true);
    daily.set({ calories, protein: 20, fat: -10, carbs: 11 });
    facade.query.mockImplementation(filters => {
        const show = filters.remainingCalories === undefined;
        return of({ data: show ? [publicRecipeFixture()] : [], page: 1, limit: 20, totalPages: show ? 1 : 0, totalItems: show ? 1 : 0 });
    });
    const harness = await openCatalogAsync('/explore?saved=1&search=Soup');
    expect(harness.routeNativeElement?.querySelector('.catalog-state h2')?.textContent).toContain(`CATALOG_UI.${key}`);
    expect(facade.query).toHaveBeenNthCalledWith(1, expect.objectContaining({ remainingCalories: Math.max(0, calories), remainingFat: 0 }));
    catalogButton(harness, '.catalog-state button').click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    const router = TestBed.inject(Router);
    expect(router.parseUrl(router.url).queryParams).toMatchObject({ saved: '1', match: '0', search: 'Soup' });
    expect(harness.routeNativeElement?.querySelector('.catalog-grid')?.textContent).toContain('Soup');
});

async function openCatalogAsync(url: string): Promise<RouterTestingHarness> {
    const harness = await RouterTestingHarness.create(url);
    await harness.fixture.whenStable();
    return harness;
}

function catalogTimeSelect(harness: RouterTestingHarness): FdUiSelectComponent<string> {
    return harness.fixture.debugElement.query(By.css('.catalog-filters > fd-ui-select')).injector.get(FdUiSelectComponent<string>);
}

function selectCatalogOption(harness: RouterTestingHarness, control: string, optionLabel: string): void {
    catalogButton(harness, control).click();
    harness.detectChanges();
    const option = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(
        item => item.textContent.trim() === optionLabel,
    );
    if (option === undefined) {
        throw new Error(`Catalog option ${optionLabel} was not rendered`);
    }
    option.click();
    harness.detectChanges();
}

function catalogButton(harness: RouterTestingHarness, selector: string): HTMLButtonElement {
    const button = harness.routeNativeElement?.querySelector<HTMLButtonElement>(selector);
    if (button === null || button === undefined) {
        throw new Error(`Catalog button ${selector} was not rendered`);
    }
    return button;
}

describe('Catalog updates', () => {
    it('shows the save error and refreshes the saved page only after a confirmed removal', async () => {
        signedIn.set(true);
        const harness = await openCatalogAsync('/explore?saved=1');
        const injector = harness.fixture.debugElement.query(By.directive(PublicRecipeCatalogComponent)).injector;
        const component = injector.get(PublicRecipeCatalogComponent);
        const favorites = injector.get(PublicCatalogFavoritesFacade);
        favorites.message.set('PUBLIC_RECIPES.ACTION_ERROR');
        harness.detectChanges();
        const count = facade.query.mock.calls.length;
        await component['toggleFavoriteAsync'](publicRecipeFixture());
        expect(facade.query).toHaveBeenCalledTimes(count);
        favorites.message.set('PUBLIC_RECIPES.REMOVED');
        harness.detectChanges();
        await component['toggleFavoriteAsync'](publicRecipeFixture());
        harness.detectChanges();
        await harness.fixture.whenStable();
        expect(facade.query).toHaveBeenCalledTimes(count + 1);
    });
    it('clears a nullable search and opens the normal diary picker without meal constraints', async () => {
        vi.spyOn(TestBed.inject(BrowserWindowService), 'isAvailable').mockReturnValue(false);
        const harness = await openCatalogAsync('/explore?match=0');
        const component = harness.fixture.debugElement
            .query(By.directive(PublicRecipeCatalogComponent))
            .injector.get(PublicRecipeCatalogComponent);
        component['removeFilter']('missing-filter');
        component['updateSearch'](null);
        const recipe = publicRecipeFixture();
        await component['addAsync'](recipe, 1);
        expect(chooseAsync).toHaveBeenCalledWith(recipe, null, 1, undefined);
    });
    it('has no sections before a response and handles exhausted goals without nutrient totals', () => {
        TestBed.configureTestingModule({
            providers: [{ provide: PublicCatalogFavoritesFacade, useValue: { savedIds: signal(new Set()), busyIds: signal(new Set()) } }],
        });
        const fixture = TestBed.createComponent(CatalogResultsComponent);
        fixture.componentRef.setInput('results', null);
        expect(fixture.componentInstance['sections']()).toEqual([]);
        fixture.componentRef.setInput('results', { limitedByGoals: true, remaining: null });
        expect(fixture.componentInstance['empty']().title).toBe('GOAL_REACHED');
    });
});

it('keeps the current cards mounted during a retry of the same catalogue page', async () => {
    const harness = await openCatalogAsync('/explore');
    const component = harness.fixture.debugElement
        .query(By.directive(PublicRecipeCatalogComponent))
        .injector.get(PublicRecipeCatalogComponent);
    const host = harness.routeNativeElement;
    const card = host?.querySelector('fd-public-recipe-card');
    expect(card).toBeInstanceOf(HTMLElement);
    const pending = new Subject<PageOf<PublicRecipe>>();
    facade.query.mockReturnValueOnce(pending);
    component['retry']();
    harness.detectChanges();
    await vi.waitFor(() => {
        expect(pending.observed).toBe(true);
    });
    harness.detectChanges();
    expect(host?.querySelector('fd-public-recipe-card')).toBe(card);
    expect(host?.querySelector('.catalog-content fd-page-skeleton')).toBeNull();
    expect(host?.querySelectorAll('.catalog-content fd-ui-card > fd-ui-loader')).toHaveLength(1);
    pending.next({ data: [], page: 1, limit: 20, totalPages: 0, totalItems: 0 });
    pending.complete();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(host?.querySelector('.catalog-content fd-ui-loader')).toBeNull();
});

it('hides the previous page while a different page loads, even for the same visitor', async () => {
    const harness = await openCatalogAsync('/explore');
    const component = harness.fixture.debugElement
        .query(By.directive(PublicRecipeCatalogComponent))
        .injector.get(PublicRecipeCatalogComponent);
    const previous = component['results']();
    expect(previous?.page.totalItems).toBe(CATALOG_ITEMS);
    const pending = new Subject<PageOf<PublicRecipe>>();
    facade.query.mockReturnValueOnce(pending);
    await harness.navigateByUrl('/explore?page=2');
    harness.detectChanges();
    expect(component['results']()).toBeNull();
    expect(harness.routeNativeElement?.querySelector('.catalog-content fd-page-skeleton')).toBeInstanceOf(HTMLElement);
    expect(harness.routeNativeElement?.querySelector('fd-public-recipe-card')).toBeNull();
    pending.error(new Error('unavailable'));
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(component['results']()).toBeNull();
});
