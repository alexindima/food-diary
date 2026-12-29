import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { UserService } from '../../../shared/api/user.service';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { DashboardLayoutSettings } from '../../../shared/models/user.data';
import type { WeightEntry } from '../../../shared/models/weight-entry.data';
import { WEIGHT_MEASUREMENT_ACTIONS, type WeightMeasurementActions } from '../../weight-history/contracts/weight-measurement-actions';
import { type DashboardSetupDraft, GOALS_STEP } from '../models/dashboard-setup';
import { DashboardSetupFacade } from './dashboard-setup.facade';

describe('DashboardSetupFacade', () => {
    it('saves dismissal in account preferences while retaining desktop and mobile layouts', async () => {
        const { facade, userService, error } = setup();
        await facade.dismissAsync();
        expect(userService.updateDashboardLayout).toHaveBeenCalledWith({
            web: ['summary', 'hydration'],
            mobile: ['summary', 'meals'],
            setupHintDismissed: true,
        });
        expect(error).not.toHaveBeenCalled();
        expect(facade.isSaving()).toBe(false);
    });

    it.each([of(null), throwError(() => new Error('offline'))])('allows retry when dismissal could not be saved', async failure => {
        const { facade, userService, error } = setup();
        userService.updateDashboardLayout.mockReturnValueOnce(failure);
        await facade.dismissAsync();
        expect(error).toHaveBeenCalledExactlyOnceWith('DASHBOARD.INITIAL_SETUP.SAVE_ERROR');
        error.mockClear();
        expect(facade.isSaving()).toBe(false);
        await facade.dismissAsync();
        expect(error).not.toHaveBeenCalled();
        expect(userService.updateDashboardLayout).toHaveBeenCalledTimes(2);
    });

    it('ignores repeated close clicks until the pending save completes', async () => {
        const { facade, userService, error } = setup();
        const pending = new Subject<{ dashboardLayout: { setupHintDismissed: boolean } }>();
        userService.updateDashboardLayout.mockReturnValueOnce(pending);
        const saving = facade.dismissAsync();
        await facade.dismissAsync();
        expect(facade.isSaving()).toBe(true);
        expect(userService.updateDashboardLayout).toHaveBeenCalledOnce();
        pending.next({ dashboardLayout: { setupHintDismissed: true } });
        pending.complete();
        await saving;
        expect(facade.isSaving()).toBe(false);
        expect(error).not.toHaveBeenCalled();
    });
});

const DAY = '2026-12-28';
const OWNER = { id: entityId<'user'>('current-owner') };
const MEASUREMENT: WeightEntry = {
    id: entityId<'weight-entry'>('entry'),
    userId: OWNER.id,
    date: calendarDate('2026-12-28T00:00:00.000Z'),
    weightKg: 70,
    revision: 'latest-revision',
};

class SetupSession {
    public readonly user = signal<typeof OWNER | null>(OWNER);
    public readonly recent = vi.fn<WeightMeasurementActions['recent']>().mockReturnValue(of([MEASUREMENT]));
    public readonly error = vi.fn();
    private readonly result = new Subject<boolean>();
    public readonly close = vi.fn();
    public readonly open = vi.fn((_component: unknown, { data }: { data: DashboardSetupDraft }) => {
        this.draft = data;
        return { afterClosed: (): Observable<boolean> => this.result, close: this.close };
    });
    public readonly facade: DashboardSetupFacade;
    public draft?: DashboardSetupDraft;

    public constructor() {
        TestBed.configureTestingModule({
            providers: [
                DashboardSetupFacade,
                { provide: UserService, useValue: { user: this.user } },
                { provide: FdUiDialogService, useValue: { open: this.open } },
                { provide: WEIGHT_MEASUREMENT_ACTIONS, useValue: { recent: this.recent } },
                { provide: FdUiToastService, useValue: { error: this.error } },
                { provide: TranslateService, useValue: { instant: (key: string): string => key } },
            ],
        });
        this.facade = TestBed.inject(DashboardSetupFacade);
    }

    public finish(completed: boolean): void {
        this.result.next(completed);
    }

    public async waitForDraftAsync(): Promise<DashboardSetupDraft> {
        await vi.waitFor(() => {
            expect(this.open).toHaveBeenCalledOnce();
        });
        if (this.draft === undefined) {
            throw new Error('The setup dialog did not receive a draft.');
        }
        this.open.mockClear();
        return this.draft;
    }
}

describe('Dashboard setup draft ownership', () => {
    it('loads today’s exact measurement once and keeps the draft until the user confirms it', async () => {
        const session = new SetupSession();
        const { facade, recent } = session;
        expect(facade.resumeStep()).toBeNull();
        const opening = facade.openAsync(GOALS_STEP, DAY, MEASUREMENT);
        await facade.openAsync(2, DAY, MEASUREMENT);
        const draft = await session.waitForDraftAsync();
        expect(draft.step()).toBe(1);
        expect(draft.todayEntry).toBe(MEASUREMENT);
        expect(recent).toHaveBeenCalledExactlyOnceWith(MEASUREMENT.date, 1);
        draft.step.set(2);
        session.finish(false);
        await opening;
        expect(facade.resumeStep()).toBe(2);

        const reopening = facade.openAsync(1, DAY, MEASUREMENT);
        expect(await session.waitForDraftAsync()).toBe(draft);
        expect(recent).toHaveBeenCalledOnce();
        session.finish(true);
        await reopening;
        expect(facade.resumeStep()).toBeNull();
    });

    it('starts over after midnight and hides a previous account’s draft', async () => {
        const session = new SetupSession();
        const { facade, recent, user } = session;
        const first = facade.openAsync(2, DAY, null);
        const draft = await session.waitForDraftAsync();
        session.finish(false);
        await first;
        const next = facade.openAsync(1, '2026-12-29', MEASUREMENT);
        const replacement = await session.waitForDraftAsync();
        expect(replacement).not.toBe(draft);
        expect(replacement.step()).toBe(1);
        expect(replacement.todayEntry).toBeNull();
        expect(recent).not.toHaveBeenCalled();
        session.finish(false);
        await next;
        user.set({ id: entityId<'user'>('other') });
        expect(facade.resumeStep()).toBeNull();
    });

    it.each([{ entries: [] }, { entries: [{ ...MEASUREMENT, date: calendarDate('2026-12-27') }] }])(
        'does not use an absent or older row for a same-day replacement (case %#)',
        async ({ entries }) => {
            const session = new SetupSession();
            session.recent.mockReturnValueOnce(of(entries));
            const opening = session.facade.openAsync(2, DAY, MEASUREMENT);
            const draft = await session.waitForDraftAsync();
            expect(draft.todayEntry).toBeNull();
            expect(draft.values().weightKg).toBe(MEASUREMENT.weightKg);
            session.finish(false);
            await opening;
        },
    );
});

describe('Dashboard setup opening and cancellation', () => {
    it('ignores opening during dismissal and after sign-out', async () => {
        const { user, facade, recent, open } = new SetupSession();
        facade.isSaving.set(true);
        await facade.openAsync(1, DAY, MEASUREMENT);
        facade.isSaving.set(false);
        user.set(null);
        await facade.openAsync(1, DAY, MEASUREMENT);
        expect(open).not.toHaveBeenCalled();
        expect(recent).not.toHaveBeenCalled();
    });

    it('rejects invalid dates before reading weight and allows a retry', async () => {
        const session = new SetupSession();
        const invalidDay = '2026-02-30';
        await session.facade.openAsync(2, invalidDay, { date: invalidDay, weightKg: MEASUREMENT.weightKg });
        expect(session.recent).not.toHaveBeenCalled();
        expect(session.error).toHaveBeenCalledExactlyOnceWith('DASHBOARD.GUIDE.OPEN_ERROR');
        const retry = session.facade.openAsync(2, DAY, null);
        await session.waitForDraftAsync();
        session.finish(true);
        await retry;
    });

    it('does not publish an old draft when the account changes during lazy loading', async () => {
        const { user, facade, open, error } = new SetupSession();
        const opening = facade.openAsync(1, DAY, null);
        user.set(null);
        await opening;
        expect(open).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });

    it('discards a pending dialog import when leaving the dashboard', async () => {
        const { facade, open, error } = new SetupSession();
        const opening = facade.openAsync(1, DAY, null);
        TestBed.resetTestingModule();
        await opening;
        expect(open).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });

    it('closes the visible dialog when leaving the dashboard', async () => {
        const session = new SetupSession();
        const opening = session.facade.openAsync(1, DAY, null);
        await session.waitForDraftAsync();
        TestBed.resetTestingModule();
        await opening;
        expect(session.close).toHaveBeenCalledOnce();
        expect(session.error).not.toHaveBeenCalled();
    });

    it('cancels the pending weight lookup without notifying a destroyed view', async () => {
        const { facade, recent, open, error } = new SetupSession();
        const pending = new Subject<WeightEntry[]>();
        recent.mockReturnValueOnce(pending);
        const opening = facade.openAsync(2, DAY, MEASUREMENT);
        await vi.waitFor(() => {
            expect(pending.observed).toBe(true);
        });
        TestBed.resetTestingModule();
        await opening;
        expect(pending.observed).toBe(false);
        expect(open).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });

    it('does not report a cancelled dismissal as a failed save after teardown', async () => {
        const { facade, userService, error } = setup();
        userService.updateDashboardLayout.mockReturnValueOnce(new Subject());
        const dismissing = facade.dismissAsync();
        TestBed.resetTestingModule();
        await dismissing;
        expect(error).not.toHaveBeenCalled();
    });
});

function setup(): {
    error: ReturnType<typeof vi.fn>;
    facade: DashboardSetupFacade;
    userService: { user: WritableSignal<{ dashboardLayout: DashboardLayoutSettings }>; updateDashboardLayout: ReturnType<typeof vi.fn> };
} {
    TestBed.resetTestingModule();
    const userService = {
        user: signal<{ dashboardLayout: DashboardLayoutSettings }>({
            dashboardLayout: { web: ['summary', 'hydration'], mobile: ['summary', 'meals'] },
        }),
        updateDashboardLayout: vi.fn().mockReturnValue(of({ dashboardLayout: { setupHintDismissed: true } })),
    };
    const error = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            DashboardSetupFacade,
            { provide: UserService, useValue: userService },
            { provide: FdUiToastService, useValue: { error } },
            { provide: FdUiDialogService, useValue: { open: vi.fn() } },
            { provide: TranslateService, useValue: { instant: (key: string): string => key } },
        ],
    });
    return { facade: TestBed.inject(DashboardSetupFacade), userService, error };
}
