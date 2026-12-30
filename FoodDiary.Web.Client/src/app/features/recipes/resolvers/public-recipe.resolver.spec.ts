import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Component, RESPONSE_INIT, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../services/auth.service';
import { LocalizationService } from '../../../shared/i18n/localization.service';
import { PublicRecipeService } from '../api/public-recipe.service';
import { publicRecipeFixture } from '../lib/public-recipe.test-helper';
import { publicRecipeResolver } from './public-recipe.resolver';

@Component({ template: '' })
class RecipeRouteOutlet {}

describe('public recipe resolution', () => {
    const api = { getById: vi.fn() };
    const authenticated = signal(false);
    const applyInitialContentLanguageAsync = vi.fn<LocalizationService['applyInitialContentLanguageAsync']>();
    let response: ResponseInit;
    beforeEach(() => {
        response = {};
        authenticated.set(false);
        applyInitialContentLanguageAsync.mockReset().mockResolvedValue(undefined);
        TestBed.configureTestingModule({
            providers: [
                provideRouter([{ path: ':id', component: RecipeRouteOutlet, resolve: { recipe: publicRecipeResolver } }]),
                { provide: PublicRecipeService, useValue: api },
                { provide: AuthService, useValue: { isAuthenticated: authenticated } },
                { provide: LocalizationService, useValue: { applyInitialContentLanguageAsync } },
                { provide: RESPONSE_INIT, useValue: response },
            ],
        });
    });
    async function resolveAsync(): Promise<unknown> {
        await RouterTestingHarness.create('/recipe');
        return TestBed.inject(Router).routerState.snapshot.root.firstChild?.data['recipe'];
    }
    it.each([true, false])('handles a missing recipe segment without a request (SSR=%s)', async ssr => {
        if (!ssr) {
            TestBed.overrideProvider(RESPONSE_INIT, { useValue: null });
        }
        api.getById.mockClear();
        const router = TestBed.inject(Router);
        router.resetConfig([{ path: '', component: RecipeRouteOutlet, resolve: { recipe: publicRecipeResolver } }]);
        await RouterTestingHarness.create('/');
        expect(router.routerState.snapshot.root.firstChild?.data['recipe']).toMatchObject({
            recipe: null,
            error: 'not-found',
            noIndex: true,
        });
        expect(response.status).toBe(ssr ? HttpStatusCode.NotFound : undefined);
        expect(api.getById).not.toHaveBeenCalled();
    });
    it('returns content and metadata for SSR without caching', async () => {
        api.getById.mockReturnValue(of(publicRecipeFixture()));
        expect(await resolveAsync()).toMatchObject({ title: 'Soup', error: null, recipe: { name: 'Soup' } });
        expect(new Headers(response.headers).get('Cache-Control')).toBe('no-store');
        expect(applyInitialContentLanguageAsync).not.toHaveBeenCalled();
    });
    it.each(['ru', 'en'])('uses the recipe language on an initial guest visit (%s)', async language => {
        api.getById.mockReturnValue(of({ ...publicRecipeFixture(), language }));
        expect(await resolveAsync()).toMatchObject({ error: null, recipeStructuredData: { inLanguage: language } });
        expect(applyInitialContentLanguageAsync).toHaveBeenCalledExactlyOnceWith(language);
    });
    it('keeps the current UI language on subsequent navigation', async () => {
        api.getById.mockReturnValue(of({ ...publicRecipeFixture(), language: 'ru' }));
        const harness = await RouterTestingHarness.create('/first');
        applyInitialContentLanguageAsync.mockClear();
        api.getById.mockReturnValue(of({ ...publicRecipeFixture(), language: 'en' }));
        await harness.navigateByUrl('/second');
        expect(applyInitialContentLanguageAsync).not.toHaveBeenCalled();
    });
    it('preserves the account language when opening a recipe directly', async () => {
        authenticated.set(true);
        api.getById.mockReturnValue(of({ ...publicRecipeFixture(), language: 'ru' }));
        await resolveAsync();
        expect(applyInitialContentLanguageAsync).not.toHaveBeenCalled();
    });
    it('marks unavailable recipes as 404 and noindex', async () => {
        api.getById.mockReturnValue(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.NotFound })));
        expect(await resolveAsync()).toMatchObject({ recipe: null, error: 'not-found', noIndex: true });
        expect(response.status).toBe(HttpStatusCode.NotFound);
    });
    it.each([0, HttpStatusCode.BadRequest, HttpStatusCode.TooManyRequests, HttpStatusCode.ServiceUnavailable])(
        'keeps upstream failures retryable and out of caches (%i)',
        async status => {
            api.getById.mockReturnValue(throwError(() => new HttpErrorResponse({ status })));
            expect(await resolveAsync()).toMatchObject({ error: 'error', noIndex: true });
            expect(response.status).toBe(HttpStatusCode.ServiceUnavailable);
            expect(new Headers(response.headers).get('Cache-Control')).toBe('no-store');
        },
    );
});
