import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { CyclesService } from '../features/cycle-tracking/api/cycles.service';
import { CYCLE_CHECK_IN_ACTIONS } from '../features/cycle-tracking/contracts/cycle-check-in-actions';
import { CYCLE_SYMPTOM_CATEGORY_ENERGY, type UpsertCycleDayPayload } from '../shared/models/cycle.data';
import { calendarDate } from '../shared/models/semantics/date-value';
import { entityId } from '../shared/models/semantics/entity-id';
import { DASHBOARD_CYCLE_PROVIDERS } from './dashboard-cycle.providers';

describe('Lazy cycle actions', () => {
    it('confirms the selected start and submits a partial day independently on subscription', async () => {
        const profileId = entityId<'cycle-profile'>('current');
        const date = calendarDate('2026-12-31');
        const profile = { id: profileId };
        const payload: UpsertCycleDayPayload = {
            date: calendarDate('2027-01-01'),
            symptoms: [{ category: CYCLE_SYMPTOM_CATEGORY_ENERGY, intensity: 5, tags: [], clearNote: false }],
        };
        const day = { cycleProfileId: profileId, ...payload };
        const owner = { confirmPeriodStart: vi.fn(() => of(profile)), upsertDay: vi.fn(() => of(day)) };
        TestBed.configureTestingModule({ providers: [...DASHBOARD_CYCLE_PROVIDERS, { provide: CyclesService, useValue: owner }] });

        const actions = TestBed.inject(CYCLE_CHECK_IN_ACTIONS);
        const start = actions.confirmPeriodStart(profileId, date);
        const edit = actions.upsertDay(profileId, payload);
        expect(owner.confirmPeriodStart).not.toHaveBeenCalled();
        expect(await firstValueFrom(start)).toBe(profile);
        expect(owner.upsertDay).not.toHaveBeenCalled();
        expect(await firstValueFrom(edit)).toBe(day);
        expect(owner.confirmPeriodStart).toHaveBeenCalledExactlyOnceWith(profileId, date);
        expect(owner.upsertDay).toHaveBeenCalledExactlyOnceWith(profileId, payload);
    });
});
