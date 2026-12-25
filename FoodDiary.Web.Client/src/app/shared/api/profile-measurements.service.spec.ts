import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../environments/environment';
import { SKIP_GLOBAL_LOADING } from '../../constants/global-loading-context.tokens';
import { ProfileMeasurementsService } from './profile-measurements.service';

describe('Profile measurements generated transport', () => {
    let http: HttpTestingController;
    let service: ProfileMeasurementsService;

    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
        http = TestBed.inject(HttpTestingController);
        service = TestBed.inject(ProfileMeasurementsService);
    });

    afterEach(() => {
        http.verify();
    });

    it.each([
        { read: 'getLatestWeight', endpoint: environment.apiUrls.weights, value: { weightKg: 72.5 }, expected: 72.5 },
        { read: 'getLatestWaist', endpoint: environment.apiUrls.waists, value: { circumferenceCm: 83.5 }, expected: 83.5 },
    ] as const)('returns the measurement or null when $read has no value', async ({ read, endpoint, value, expected }) => {
        const latest = firstValueFrom(service[read]());
        const request = http.expectOne({ method: 'GET', url: `${endpoint}/latest` });
        expect(request.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
        request.flush(value);
        await expect(latest).resolves.toBe(expected);

        const missing = firstValueFrom(service[read]());
        http.expectOne(`${endpoint}/latest`).flush({});
        await expect(missing).resolves.toBeNull();
    });

    it('preserves an unavailable weight response so the profile can offer a retry', async () => {
        const latest = firstValueFrom(service.getLatestWeight());
        http.expectOne(`${environment.apiUrls.weights}/latest`).flush(null, {
            status: HttpStatusCode.ServiceUnavailable,
            statusText: 'Service Unavailable',
        });

        await expect(latest).rejects.toMatchObject({ status: HttpStatusCode.ServiceUnavailable });
    });
});
