import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { UserService } from '../../../../shared/api/user.service';
import {
    CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
    CYCLE_TRACKING_MODE_PERIOD_TRACKING,
    type CycleFactor,
    type CycleResponse,
} from '../../../../shared/models/cycle.data';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { CyclesService } from '../../api/cycles.service';
import { CycleFactorFacade } from '../../lib/cycle-factor.facade';
import { CycleTrackingStateFacade } from '../../lib/cycle-tracking-state.facade';
import { buildCycleFactorItems } from '../cycle-tracking-page-lib/cycle-tracking-page.mapper';
import { CycleFactorsDialogComponent } from './cycle-factor-dialog';

const TODAY = '2026-05-15';
const ACTIVE: CycleFactor = {
    id: entityId<'cycle-factor'>('active'),
    cycleProfileId: entityId<'cycle-profile'>('profile'),
    type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
    startDate: calendarDate('2026-04-01'),
    endDate: null,
    notes: 'Previous note',
};

function click(host: HTMLElement, selector: string): void {
    const button = host.querySelector(selector);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Missing factor action ${selector}`);
    }
    button.click();
}

function render(factors: CycleFactor[]): {
    host: HTMLElement;
    facade: CycleFactorFacade;
    profile: CycleResponse;
    upsertFactor: Mock<CyclesService['upsertFactor']>;
    refresh: () => void;
} {
    const upsertFactor = vi.fn<CyclesService['upsertFactor']>();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            CycleTrackingStateFacade,
            CycleFactorFacade,
            { provide: CurrentLocalDayService, useValue: { today: signal(new Date(`${TODAY}T00:00:00`)) } },
            { provide: UserService, useValue: { user: signal(null) } },
            { provide: CyclesService, useValue: { upsertFactor } },
        ],
    });
    const profile: CycleResponse = {
        id: ACTIVE.cycleProfileId,
        userId: entityId<'user'>('user'),
        mode: CYCLE_TRACKING_MODE_PERIOD_TRACKING,
        goal: 0,
        reproductiveState: 0,
        hideFromDashboard: false,
        confidence: 1,
        trackingStartDate: calendarDate('2026-04-01'),
        averageCycleLength: 28,
        averagePeriodLength: 5,
        lutealLength: 14,
        isRegular: true,
        isOnboardingComplete: true,
        showFertilityEstimates: false,
        discreetNotifications: true,
        bleedingEntries: [],
        symptoms: [],
        factors,
        fertilitySignals: [],
    };
    const state = TestBed.inject(CycleTrackingStateFacade);
    state.publishProfileSnapshot(profile);
    const fixture = TestBed.createComponent(CycleFactorsDialogComponent);
    const facade = TestBed.inject(CycleFactorFacade);
    fixture.componentRef.setInput('profileId', profile.id);
    fixture.componentRef.setInput('options', [{ value: ACTIVE.type, label: 'Factor' }]);
    function refresh(): void {
        fixture.componentRef.setInput('items', buildCycleFactorItems(state.factors(), 'en-US', TODAY));
        fixture.detectChanges();
    }
    refresh();
    const host = fixture.nativeElement as HTMLElement;
    return { host, facade, profile, upsertFactor, refresh };
}

describe('CycleFactorsDialogComponent', () => {
    it('ignores all buttons from a rendered list once the profile has been replaced', () => {
        const { host, profile, facade, upsertFactor } = render([ACTIVE]);
        const id = entityId<'cycle-profile'>('replacement');
        const state = TestBed.inject(CycleTrackingStateFacade);
        // Keep the same factor ID to prove that the binding also checks the profile.
        state.publishProfileSnapshot({ ...profile, id, factors: [{ ...ACTIVE, cycleProfileId: id }] });
        click(host, 'button[aria-label="CYCLE_TRACKING.EDIT_FACTOR"]');
        click(host, 'button[aria-label="CYCLE_TRACKING.END_FACTOR"]');
        click(host, 'footer button');
        expect(state.editingFactorId()).toBeNull();
        expect(facade.isFactorEditorVisible()).toBe(false);
        expect(upsertFactor).not.toHaveBeenCalled();
    });

    it('opens the form immediately for a first factor and keeps a failed draft until the save succeeds', async () => {
        const { host, facade, profile, upsertFactor, refresh } = render([]);
        expect(host.querySelector('textarea')).not.toBeNull();
        expect(host.querySelector('fd-cycle-factor-list')).toBeNull();
        facade.factorForm.notes().value.set('New note');
        upsertFactor
            .mockReturnValueOnce(throwError(() => new Error('offline')))
            .mockReturnValueOnce(of({ ...profile, factors: [{ ...ACTIVE, startDate: calendarDate(TODAY), notes: 'New note' }] }));
        await facade.submitFactorAsync();
        refresh();
        expect(host.querySelector('textarea')?.value).toBe('New note');
        expect(facade.hasUnsavedFactorChanges()).toBe(true);
        await facade.submitFactorAsync();
        refresh();
        expect(facade.hasUnsavedFactorChanges()).toBe(false);
        expect(host.querySelector('textarea')).toBeNull();
        expect(host.querySelector('li')?.textContent).toContain('CYCLE_TRACKING.FACTOR_ACTIVE');
    });

    it('puts active factors ahead of newer archived ones and separates an edit from a new draft', () => {
        const ended = {
            ...ACTIVE,
            id: entityId<'cycle-factor'>('ended'),
            startDate: calendarDate('2026-05-01'),
            endDate: calendarDate('2026-05-07'),
            notes: 'Other note',
        };
        const { host, facade, refresh } = render([ended, ACTIVE]);
        expect(host.querySelector('li')?.textContent).toContain('CYCLE_TRACKING.FACTOR_ACTIVE');
        click(host, 'button[aria-label="CYCLE_TRACKING.EDIT_FACTOR"]');
        refresh();
        expect(host.querySelector('textarea')?.value).toBe(ACTIVE.notes);
        expect(host.querySelector('fd-cycle-factor-list')).toBeNull();
        facade.factorForm.notes().value.set(null);
        expect(facade.hasUnsavedFactorChanges()).toBe(true);
        facade.factorForm.notes().value.set(' Previous note ');
        expect(facade.hasUnsavedFactorChanges()).toBe(false);
        facade.cancelFactorEdit();
        refresh();
        click(host, 'footer button');
        refresh();
        expect(host.querySelector('textarea')?.value).toBe('');
        facade.factorForm.endDate().value.set(TODAY);
        expect(facade.hasUnsavedFactorChanges()).toBe(true);
        facade.cancelFactorEdit();
        refresh();
        expect(host.querySelector('textarea')).toBeNull();
        expect(facade.hasUnsavedFactorChanges()).toBe(false);
    });
});
