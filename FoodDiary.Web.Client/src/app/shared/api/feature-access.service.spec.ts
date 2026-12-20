import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationStart, Router } from '@angular/router';
import { firstValueFrom, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../environments/environment';
import { AuthService } from '../../services/auth.service';
import { FeatureAccessService } from './feature-access.service';

const endpoint = environment.apiUrls.features;
const user = signal<string | null>(null);
const session = signal('first');
let service: FeatureAccessService;
let http: HttpTestingController;
let navigation: Subject<NavigationStart>;

beforeEach(() => {
    user.set(null);
    session.set('first');
    navigation = new Subject<NavigationStart>();
    TestBed.configureTestingModule({
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: Router, useValue: { events: navigation } },
            { provide: AuthService, useValue: { getUserId: user, getSessionKey: session } },
        ],
    });
    service = TestBed.inject(FeatureAccessService);
    http = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    http.verify();
});

describe('feature visibility', () => {
    it('starts closed, fetches on sign-in and honors revocation on the next navigation', async () => {
        const visible = service.enabled('sample');
        TestBed.tick();
        expect(visible()).toBe(false);
        expect(await firstValueFrom(service.check('sample'))).toBe(false);
        http.expectNone(endpoint);
        user.set('one');
        const allowed = firstValueFrom(service.check('sample'));
        TestBed.tick();
        expect(visible()).toBe(false);
        http.expectOne({ method: 'GET', url: endpoint }).flush({ enabledFeatures: ['sample'] });
        await TestBed.inject(ApplicationRef).whenStable();
        expect(await allowed).toBe(true);
        expect(visible()).toBe(true);
        expect(service.enabled('unknown')()).toBe(false);

        navigation.next(new NavigationStart(1, '/next'));
        expect(visible()).toBe(false);
        const denied = firstValueFrom(service.check('sample'));
        TestBed.tick();
        http.expectOne(endpoint).flush({ enabledFeatures: [] });
        await TestBed.inject(ApplicationRef).whenStable();
        expect(await denied).toBe(false);
        expect(visible()).toBe(false);
    });

    it('cancels pending reads and never carries keys across accounts, sessions or logout', async () => {
        const visible = service.enabled('sample');
        user.set('one');
        TestBed.tick();
        const pending = http.expectOne(endpoint);
        const checking = firstValueFrom(service.check('sample'));
        user.set('two');
        TestBed.tick();
        expect(pending.cancelled).toBe(true);
        expect(await checking).toBe(false);
        http.expectOne(endpoint).flush({ enabledFeatures: ['sample'] });
        await TestBed.inject(ApplicationRef).whenStable();
        expect(visible()).toBe(true);
        session.set('second');
        expect(visible()).toBe(false);
        TestBed.tick();
        const replacement = http.expectOne(endpoint);
        user.set(null);
        TestBed.tick();
        expect(replacement.cancelled).toBe(true);
        expect(visible()).toBe(false);
    });

    it('fails closed on errors and malformed responses and allows retry', async () => {
        user.set('one');
        const visible = service.enabled('sample');
        TestBed.tick();
        http.expectOne(endpoint).flush({ enabledFeatures: 'sample' });
        await TestBed.inject(ApplicationRef).whenStable();
        expect(visible()).toBe(false);
        service.refresh();
        TestBed.tick();
        http.expectOne(endpoint).flush({}, { status: 503, statusText: 'Unavailable' });
        await TestBed.inject(ApplicationRef).whenStable();
        expect(visible()).toBe(false);
        service.refresh();
        TestBed.tick();
        http.expectOne(endpoint).flush({ enabledFeatures: ['sample'] });
        await TestBed.inject(ApplicationRef).whenStable();
        expect(visible()).toBe(true);
    });
});
