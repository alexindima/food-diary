import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { environment } from '../../environments/environment';
import { routes } from '../app.routes';
import { ASSISTANT_AVAILABLE, ASSISTANT_FEATURE } from '../features/nutrition-assistant/contracts/assistant-availability';
import { AuthService } from '../services/auth.service';
import { FeatureAccessService } from '../shared/api/feature-access.service';
import { FEATURE_ACTION_PROVIDERS } from './feature-action.providers';

describe('Nutrition assistant rollout', () => {
    it('uses the current feature list for both menus and the report link without loading the chat', async () => {
        const owner = signal('first');
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                provideHttpClient(),
                provideHttpClientTesting(),
                ...FEATURE_ACTION_PROVIDERS,
                { provide: AuthService, useValue: { getUserId: owner, getSessionKey: signal('session') } },
            ],
        });
        const visible = TestBed.inject(ASSISTANT_AVAILABLE);
        const http = TestBed.inject(HttpTestingController);
        const app = TestBed.inject(ApplicationRef);
        const api = environment.apiUrls.features;
        TestBed.tick();
        expect(visible()).toBe(false);
        http.expectOne(api).flush({ enabledFeatures: ['nutrition-assistant'] });
        await app.whenStable();
        expect(visible()).toBe(true);
        owner.set('other');
        expect(visible()).toBe(false);
        TestBed.tick();
        http.expectOne(api).flush({ enabledFeatures: ['another-feature'] });
        await app.whenStable();
        expect(visible()).toBe(false);
        http.verify();
    });

    it('loads a private assistant page for the feature path', async () => {
        const entry = routes.find(item => item.path === ASSISTANT_FEATURE);
        const children = await entry?.loadChildren?.();
        expect(children).toMatchObject({ default: [{ path: '', data: { seo: { noIndex: true } } }] });
    });
    it('checks the rollout before loading the assistant route from a direct link', async () => {
        const route = routes.find(item => item.path === ASSISTANT_FEATURE);
        if (route === undefined) {
            throw new Error('Missing assistant route');
        }
        const loadChildren = vi.fn(() => []);
        const check = vi.fn(() => of(false));
        TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    { ...route, loadChildren },
                    { path: '', children: [] },
                ]),
                { provide: AuthService, useValue: { ensureSessionReadyAsync: vi.fn().mockResolvedValue(undefined) } },
                { provide: FeatureAccessService, useValue: { check } },
            ],
        });
        const router = TestBed.inject(Router);
        await router.navigateByUrl('/nutrition-assistant?report=first');
        expect(check).toHaveBeenCalledExactlyOnceWith('nutrition-assistant');
        expect(loadChildren).not.toHaveBeenCalled();
        expect(router.url).toBe('/');
    });
});
