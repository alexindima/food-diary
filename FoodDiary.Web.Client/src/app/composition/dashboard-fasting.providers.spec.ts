import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { FastingService } from '../features/fasting/api/fasting.service';
import { FASTING_CHECK_IN_ACTIONS } from '../features/fasting/contracts/fasting-check-in-actions';
import { entityId } from '../shared/models/semantics/entity-id';
import { DASHBOARD_FASTING_PROVIDERS } from './dashboard-fasting.providers';

describe('Lazy fasting actions', () => {
    it('appends a ratings-only check-in against the original session and count on subscription', async () => {
        const id = entityId<'fasting-session'>('current');
        const count = 2;
        const ratings = { hungerLevel: 5, energyLevel: 2, moodLevel: 4 };
        const updated = { id, ...ratings };
        const owner = { updateCheckIn: vi.fn(() => of(updated)) };
        TestBed.configureTestingModule({ providers: [...DASHBOARD_FASTING_PROVIDERS, { provide: FastingService, useValue: owner }] });

        const request = TestBed.inject(FASTING_CHECK_IN_ACTIONS).save(ratings, id, count);
        expect(owner.updateCheckIn).not.toHaveBeenCalled();
        expect(await firstValueFrom(request)).toBe(updated);
        expect(owner.updateCheckIn).toHaveBeenCalledExactlyOnceWith({ ...ratings, symptoms: [], checkInNotes: null }, id, count);
    });
});
