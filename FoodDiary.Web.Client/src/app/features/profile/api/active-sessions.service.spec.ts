import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { ActiveSessionsService } from './active-sessions.service';

describe('Active sessions generated transport', () => {
    let service: ActiveSessionsService;
    let http: HttpTestingController;
    const base = `${environment.apiUrls.auth}/sessions`;
    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
        service = TestBed.inject(ActiveSessionsService);
        http = TestBed.inject(HttpTestingController);
    });
    afterEach(() => {
        http.verify();
    });

    it('keeps each session identity and normalizes missing and unknown kinds without guessing from the browser', async () => {
        const row = {
            id: 'session',
            isCurrent: true,
            authProvider: null,
            browser: null,
            operatingSystem: null,
            deviceType: null,
            createdAtUtc: '2026-10-06T10:00:00Z',
            lastActiveAtUtc: '2026-10-06T11:00:00Z',
        };
        const pending = firstValueFrom(service.getAll());
        const request = http.expectOne(`${base}?page=1&limit=100`);
        expect(request.request.withCredentials).toBe(true);
        const kinds = ['browser', 'admin', 'telegram-mini-app', 'other'].map(sessionKind => ({
            ...row,
            id: sessionKind,
            sessionKind,
            isCurrent: false,
            browser: 'Chrome',
            operatingSystem: 'Android',
            deviceType: 'Mobile',
        }));
        request.flush([row, ...kinds, { ...row, id: 'unrecognized', isCurrent: false, sessionKind: 'future' }]);
        await expect(pending).resolves.toEqual([
            { ...row, sessionKind: 'other' },
            ...kinds,
            { ...row, id: 'unrecognized', isCurrent: false, sessionKind: 'other' },
        ]);
    });

    it('keeps separate owner-scoped revocation routes and no-content completion', () => {
        let completed = false;
        service.revoke(entityId<'refresh-token-session'>('session')).subscribe(() => {
            completed = true;
        });
        const request = http.expectOne(`${base}/session`);
        expect(request.request.method).toBe('DELETE');
        request.flush(null, { status: 204, statusText: 'No Content' });
        expect(completed).toBe(true);
        service.revokeOthers().subscribe();
        const others = http.expectOne(base);
        expect(others.request.method).toBe('DELETE');
        others.flush(null, { status: 204, statusText: 'No Content' });
    });
});
