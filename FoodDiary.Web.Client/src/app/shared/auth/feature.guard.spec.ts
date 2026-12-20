import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../services/auth.service';
import { FeatureAccessService } from '../api/feature-access.service';
import { featureGuard } from './feature.guard';

describe('featureGuard', () => {
    it.each([true, false])('waits for session restoration and gates the route when access is %s', async allowed => {
        const restored = new Subject<void>();
        const check = vi.fn(() => of(allowed));
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                { provide: AuthService, useValue: { ensureSessionReadyAsync: async (): Promise<void> => firstValueFrom(restored) } },
                { provide: FeatureAccessService, useValue: { check } },
            ],
        });
        const router = TestBed.inject(Router);
        const guard = featureGuard('sample');
        const pending = TestBed.runInInjectionContext(async () => guard({ path: 'preview' }, [], router.routerState.snapshot.root));
        expect(check).not.toHaveBeenCalled();

        restored.next();
        const result = await pending;
        expect(check).toHaveBeenCalledExactlyOnceWith('sample');
        expect(result).toEqual(allowed ? true : router.parseUrl('/'));
    });
});
