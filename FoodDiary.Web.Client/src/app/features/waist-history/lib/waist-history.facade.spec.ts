import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { submit } from '@angular/forms/signals';
import { TranslateService } from '@ngx-translate/core';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { UserService } from '../../../shared/api/user.service';
import { MS_PER_DAY } from '../../../shared/lib/time.constants';
import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import { calendarDate, optionalCalendarDate, utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { WaistGoalHistoryItem } from '../../../shared/models/user.data';
import type { WaistHistoryPageSummary } from '../../../shared/models/waist-entry.data';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { WaistEntriesService } from '../api/waist-entries.service';
import { WaistHistoryFacade } from './waist-history.facade';

const FIXTURE_LOCALIZED_DECIMAL = 75.5;
const FIXTURE_YEAR = 2026;
const FIXTURE_RANGE_END_DAY = 7;

const TARGET_WAIST = 78;
const UPDATED_TARGET_WAIST = 77;
const EXPECTED_WHTR = 0.46;

const today = signal(new Date());
const profile = signal<{ timeZoneId: string } | null>(null);
let facade: WaistHistoryFacade;
let measurements: MeasurementSystemService;
let waistEntriesService: {
    create: ReturnType<typeof vi.fn>;
    getEntries: ReturnType<typeof vi.fn>;
    getHistoryPage: ReturnType<typeof vi.fn>;
    getLatest: ReturnType<typeof vi.fn>;
    getPageSummary: ReturnType<typeof vi.fn>;
    getSummary: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
};
let userService: {
    user: typeof profile;
    getWaistGoal: ReturnType<typeof vi.fn>;
    getWaistGoalHistoryPage: ReturnType<typeof vi.fn>;
    getWaistGoalHistory: ReturnType<typeof vi.fn>;
    getInfo: ReturnType<typeof vi.fn>;
    updateWaistGoal: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
    today.set(new Date());
    profile.set(null);
    waistEntriesService = createWaistEntriesServiceMock();
    userService = {
        user: profile,
        getWaistGoal: vi.fn().mockReturnValue(of({ desiredWaistCm: TARGET_WAIST, startWaistCm: 84, startedAtUtc: '2026-03-01T00:00:00Z' })),
        getWaistGoalHistoryPage: vi.fn().mockReturnValue(of({ items: [], nextCursor: null })),
        getWaistGoalHistory: vi.fn().mockReturnValue(of([])),
        getInfo: vi.fn().mockReturnValue(of({ heightCm: 180 })),
        updateWaistGoal: vi
            .fn()
            .mockReturnValue(of({ desiredWaistCm: UPDATED_TARGET_WAIST, startWaistCm: 82, startedAtUtc: '2026-04-01T00:00:00Z' })),
    };

    TestBed.configureTestingModule({
        providers: [
            { provide: CurrentLocalDayService, useValue: { today } },
            WaistHistoryFacade,
            { provide: WaistEntriesService, useValue: waistEntriesService },
            { provide: UserService, useValue: userService },
            {
                provide: TranslateService,
                useValue: {
                    instant: vi.fn((key: string) => key),
                    getCurrentLang: vi.fn(() => 'en'),
                },
            },
        ],
    });

    facade = TestBed.inject(WaistHistoryFacade);
    measurements = TestBed.inject(MeasurementSystemService);
    measurements.setSystem('metric');
});

describe('WaistHistoryFacade entry draft', () => {
    it('marks the supplied value as edited and preserves the selected date when clearing it', () => {
        const date = '2026-04-02';
        facade.fillEntryDraft(date, '75.5');
        expect(facade.formModel()).toEqual({ date, circumference: '75.5' });
        expect(facade.form().dirty()).toBe(true);

        facade.clearEntryDraft();
        expect(facade.formModel()).toEqual({ date, circumference: '' });
        expect(facade.form().dirty()).toBe(false);
    });
});

describe('WaistHistoryFacade calendar rollover', () => {
    it('updates only the selected week after midnight', () => {
        today.set(new Date('2026-12-13T23:59:59'));
        facade.initialize();
        TestBed.tick();
        facade.changeRange('week');
        TestBed.tick();
        waistEntriesService.getSummary.mockClear();
        today.set(new Date('2026-12-14T00:00:00'));
        TestBed.tick();
        expect(waistEntriesService.getSummary).toHaveBeenCalledExactlyOnceWith({
            dateFrom: '2026-12-08T00:00:00.000Z',
            dateTo: '2026-12-14T23:59:59.999Z',
            quantizationDays: 1,
        });
    });
});
describe('WaistHistoryFacade edit precision', () => {
    it.each(['metric', 'imperial'] as const)('preserves stored circumference in an unchanged %s edit', system => {
        const preciseWaist = 82.55;
        measurements.setSystem(system);
        const entry = {
            revision: 'original-revision',
            id: entityId<'waist-entry'>('precise'),
            userId: entityId<'user'>('u'),
            date: calendarDate('2026-04-02'),
            circumferenceCm: preciseWaist,
        };
        facade.startEdit(entry);
        expect(Number(facade.formModel().circumference)).toBe(
            system === 'metric' ? preciseWaist : measurements.displayLength(preciseWaist, 2),
        );
        facade.submit();
        expect(waistEntriesService.update).toHaveBeenCalledWith(
            'precise',
            expect.objectContaining({ circumferenceCm: preciseWaist }),
            'original-revision',
        );
    });
});

describe('WaistHistoryFacade entry history pagination', () => {
    it.each([undefined, '2026-03-29'])('loads entry history only on demand with date cursor %s', dateTo => {
        facade.initialize();
        TestBed.tick();
        expect(waistEntriesService.getHistoryPage).not.toHaveBeenCalled();
        const recentEntries = facade.entries();
        const historyEntries = [
            {
                revision: 'original-revision',
                id: entityId<'waist-entry'>('older-entry'),
                userId: entityId<'user'>('user-1'),
                date: calendarDate('2026-03-01T00:00:00Z'),
                circumferenceCm: 80,
            },
        ];
        waistEntriesService.getHistoryPage.mockReturnValueOnce(of(historyEntries));
        const next = vi.fn();

        facade.getEntryHistoryPage(optionalCalendarDate(dateTo)).subscribe(next);

        expect(waistEntriesService.getHistoryPage).toHaveBeenCalledExactlyOnceWith(dateTo);
        expect(next).toHaveBeenCalledExactlyOnceWith(historyEntries);
        expect(facade.entries()).toEqual(recentEntries);
    });

    it('propagates history loading errors so the dialog can offer a retry', () => {
        const failure = new Error('History request failed');
        waistEntriesService.getHistoryPage.mockReturnValueOnce(throwError(() => failure));
        const next = vi.fn();
        const error = vi.fn();

        facade.getEntryHistoryPage(calendarDate('2026-03-29')).subscribe({ next, error });

        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledExactlyOnceWith(failure);
    });
});

describe('WaistHistoryFacade delete failure', () => {
    it('retains the entry, suppresses pending duplicates and allows retry', () => {
        const entry = {
            revision: 'original-revision',
            id: entityId<'waist-entry'>('delete-test'),
            userId: entityId<'user'>('u'),
            date: calendarDate('2026-04-02'),
            circumferenceCm: 82,
        };
        facade.entries.set([entry]);
        const request = new Subject<void>();
        waistEntriesService.remove.mockReturnValue(request);
        facade.deleteEntry(entry);
        facade.deleteEntry(entry);
        expect(waistEntriesService.remove).toHaveBeenCalledTimes(1);
        request.error(new Error('Unavailable'));
        expect(facade.deleteError()).toBe('WAIST_HISTORY.ERROR_DELETE_ENTRY');
        expect(facade.entries()).toEqual([entry]);
        expect(facade.isSaving()).toBe(false);
        waistEntriesService.remove.mockReturnValue(of(undefined));
        facade.deleteEntry(entry);
        expect(waistEntriesService.remove).toHaveBeenCalledTimes(2);
        expect(facade.deleteError()).toBeNull();
    });
});

describe('WaistHistoryFacade goal failures', () => {
    it('preserves a goal draft on failed save and reports failed cancellation', () => {
        const original = facade.waistGoal();
        facade.desiredWaistModel.set({ circumference: '80.25' });
        userService.updateWaistGoal.mockReturnValue(throwError(() => new Error('Unavailable')));
        facade.saveDesiredWaist();
        expect(facade.goalActionError()).toBe('WAIST_HISTORY.ERROR_SAVE_GOAL');
        expect(facade.desiredWaistModel().circumference).toBe('80.25');
        expect(facade.waistGoal()).toEqual(original);
        expect(facade.isDesiredWaistSaving()).toBe(false);
        facade.cancelWaistGoal();
        expect(facade.goalActionError()).toBe('WAIST_HISTORY.ERROR_CANCEL_GOAL');
        expect(facade.waistGoal()).toEqual(original);
        expect(facade.desiredWaistSaveVersion()).toBe(0);
    });
});

describe('WaistHistoryFacade loading', () => {
    it('loads the requested dashboard month on the first read without opening an editor', () => {
        today.set(new Date('2026-06-21T12:00:00'));
        facade.initialize('2024-02-29');
        TestBed.tick();

        expect(facade.calendarMonth()).toBe('2024-02-01');
        expect(waistEntriesService.getPageSummary).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ dateFrom: '2024-02-01T00:00:00.000Z', dateTo: '2024-02-29T23:59:59.999Z' }),
        );
        expect(waistEntriesService.getSummary).not.toHaveBeenCalled();
        expect(facade.isEditing()).toBe(false);
    });

    it('loads entries, summary, desired waist, and profile on initialize', () => {
        facade.initialize();
        TestBed.tick();

        expect(waistEntriesService.getPageSummary).toHaveBeenCalledTimes(1);
        expect(waistEntriesService.getPageSummary).toHaveBeenCalledWith(expect.objectContaining({ entriesLimit: 32, quantizationDays: 1 }));
        expect(waistEntriesService.getEntries).not.toHaveBeenCalled();
        expect(waistEntriesService.getLatest).not.toHaveBeenCalled();
        expect(waistEntriesService.getSummary).not.toHaveBeenCalled();
        expect(userService.getWaistGoal).not.toHaveBeenCalled();
        expect(userService.getWaistGoalHistory).not.toHaveBeenCalled();
        expect(userService.getInfo).not.toHaveBeenCalled();
        expect(facade.entries()).toHaveLength(2);
        expect(facade.summaryPoints()).toHaveLength(1);
        expect(facade.desiredWaistCm()).toBe(TARGET_WAIST);
        expect(facade.formModel().circumference).toBe('82');
        expect(facade.whtViewModel()?.value).toBe(EXPECTED_WHTR);
    });
});

describe('WaistHistoryFacade entries', () => {
    it('converts imperial form input to the canonical API value', () => {
        measurements.setSystem('imperial');
        facade.formModel.set({ date: '2026-04-02', circumference: '32.2' });

        facade.submit();

        expect(waistEntriesService.create).toHaveBeenCalledWith({
            date: calendarDate('2026-04-02T00:00:00.000Z'),
            circumferenceCm: 81.79,
        });
    });

    it('submits a new entry and reloads the list', async () => {
        facade.initialize();
        TestBed.tick();
        waistEntriesService.getPageSummary.mockClear();
        waistEntriesService.getSummary.mockClear();

        facade.formModel.set({
            date: '2026-04-02',
            circumference: '81.7',
        });

        facade.submit();

        expect(waistEntriesService.create).toHaveBeenCalledWith({
            date: calendarDate('2026-04-02T00:00:00.000Z'),
            circumferenceCm: 81.7,
        });
        await vi.waitFor(() => {
            expect(waistEntriesService.getPageSummary).toHaveBeenCalledTimes(1);
        });
    });

    it('does not submit invalid form', () => {
        facade.formModel.set({
            date: '',
            circumference: '',
        });

        facade.submit();

        expect(waistEntriesService.create).not.toHaveBeenCalled();
        expect(waistEntriesService.update).not.toHaveBeenCalled();
        expect(facade.form().touched()).toBe(true);
    });

    it('shows duplicate date error when entry already exists', async () => {
        waistEntriesService.create.mockReturnValueOnce(throwError(() => ({ error: { error: 'WaistEntry.AlreadyExists' } })));
        facade.formModel.set({
            date: '2026-04-02',
            circumference: '81.7',
        });

        facade.submit();

        await vi.waitFor(() => {
            expect(facade.entryError()).toBe('WAIST_HISTORY.ERROR_DUPLICATE_DATE');
        });
        expect(waistEntriesService.getEntries).not.toHaveBeenCalled();
        expect(waistEntriesService.getSummary).not.toHaveBeenCalled();
    });
});

describe('WaistHistoryFacade entry editing', () => {
    it('switches to edit mode and updates the existing entry', async () => {
        const entry = {
            revision: 'original-revision',
            id: entityId<'waist-entry'>('entry-1'),
            userId: entityId<'user'>('user-1'),
            date: calendarDate('2026-04-01T00:00:00Z'),
            circumferenceCm: 82,
        };

        facade.startEdit(entry);
        facade.submit();

        await vi.waitFor(() => {
            expect(facade.isEditing()).toBe(false);
        });
        expect(waistEntriesService.update).toHaveBeenCalledWith(
            'entry-1',
            {
                date: calendarDate('2026-04-01T00:00:00.000Z'),
                circumferenceCm: 82,
            },
            'original-revision',
        );
    });

    it('cancels editing and restores latest circumference in the form', () => {
        const entry = {
            revision: 'original-revision',
            id: entityId<'waist-entry'>('entry-1'),
            userId: entityId<'user'>('user-1'),
            date: calendarDate('2026-04-01T00:00:00Z'),
            circumferenceCm: 82,
        };
        facade.entries.set([
            entry,
            {
                revision: 'original-revision',
                id: entityId<'waist-entry'>('entry-2'),
                userId: entityId<'user'>('user-1'),
                date: calendarDate('2026-05-01T00:00:00Z'),
                circumferenceCm: 80.5,
            },
        ]);

        facade.latestEntry.set(requiredItem(facade.entries(), 1));
        facade.startEdit(entry);
        facade.cancelEdit();

        expect(facade.isEditing()).toBe(false);
        expect(facade.formModel().circumference).toBe('80.5');
    });

    it('deletes entry and exits edit mode when edited entry is removed', () => {
        const entry = {
            revision: 'original-revision',
            id: entityId<'waist-entry'>('entry-1'),
            userId: entityId<'user'>('user-1'),
            date: calendarDate('2026-04-01T00:00:00Z'),
            circumferenceCm: 82,
        };
        facade.startEdit(entry);

        facade.deleteEntry(entry);

        expect(waistEntriesService.remove).toHaveBeenCalledWith('entry-1', 'original-revision');
        expect(facade.isEditing()).toBe(false);
        TestBed.tick();
        expect(waistEntriesService.getPageSummary).toHaveBeenCalledTimes(1);
    });
});

describe('WaistHistoryFacade ranges', () => {
    it('keeps recent entries independent from the selected chart range', () => {
        facade.initialize();
        TestBed.tick();
        const recentEntries = facade.entries();
        waistEntriesService.getPageSummary.mockClear();

        facade.changeRange('quarter');
        TestBed.tick();

        expect(waistEntriesService.getPageSummary).not.toHaveBeenCalled();
        expect(waistEntriesService.getSummary).toHaveBeenCalledTimes(1);
        expect(facade.entries()).toEqual(recentEntries);
    });

    it('ignores unsupported range values', () => {
        facade.changeRange('unsupported');

        expect(facade.selectedRange()).toBe('month');
    });

    it('initializes default custom range when custom range is selected', () => {
        facade.changeRange('custom');

        expect(facade.selectedRange()).toBe('custom');
        expect(facade.customRangeModel().range?.start).toBeInstanceOf(Date);
        expect(facade.customRangeModel().range?.end).toBeInstanceOf(Date);
    });
});

describe('WaistHistoryFacade desired waist', () => {
    it('keeps cancellation tied to the edited target after a background refresh', () => {
        facade.initialize();
        TestBed.tick();
        facade.desiredWaistForm.circumference().value.set('74,5');
        facade.desiredWaistForm.circumference().markAsDirty();
        const page = createWaistPageSummary();
        waistEntriesService.getPageSummary.mockReturnValueOnce(
            of({ ...page, goal: { ...page.goal, desiredWaistCm: UPDATED_TARGET_WAIST, revision: 'replacement' } }),
        );
        facade.retryPageLoad();
        TestBed.tick();
        expect(facade.waistGoal().revision).toBe('replacement');

        userService.updateWaistGoal.mockReturnValueOnce(throwError(() => new Error('Conflict')));
        facade.cancelWaistGoal();

        expect(userService.updateWaistGoal).toHaveBeenCalledExactlyOnceWith(null, 'original-goal');
        expect(facade.desiredWaistForm.circumference().value()).toBe('74,5');
    });

    it('saves desired waist after validation', () => {
        facade.initialize();
        TestBed.tick();
        waistEntriesService.getPageSummary.mockReturnValue(
            of({
                ...createWaistPageSummary(),
                goal: { desiredWaistCm: UPDATED_TARGET_WAIST, startWaistCm: 75, startedAtUtc: '2026-01-01T00:00:00Z' },
            }),
        );
        facade.desiredWaistModel.set({ circumference: `${UPDATED_TARGET_WAIST}` });

        facade.saveDesiredWaist();

        expect(userService.updateWaistGoal).toHaveBeenCalledWith(UPDATED_TARGET_WAIST, 'original-goal');
        expect(facade.desiredWaistCm()).toBe(UPDATED_TARGET_WAIST);
        expect(facade.desiredWaistModel().circumference).toBe(`${UPDATED_TARGET_WAIST}`);
    });
});

function createWaistEntriesServiceMock(): typeof waistEntriesService {
    return {
        getPageSummary: vi.fn().mockReturnValue(of(createWaistPageSummary())),
        getHistoryPage: vi.fn().mockReturnValue(of([])),
        getEntries: vi.fn().mockReturnValue(
            of([
                {
                    revision: 'original-revision',
                    id: entityId<'waist-entry'>('entry-1'),
                    userId: entityId<'user'>('user-1'),
                    date: calendarDate('2026-04-01T00:00:00Z'),
                    circumferenceCm: 82,
                },
                {
                    revision: 'original-revision',
                    id: entityId<'waist-entry'>('entry-2'),
                    userId: entityId<'user'>('user-1'),
                    date: calendarDate('2026-03-30T00:00:00Z'),
                    circumferenceCm: 83.5,
                },
            ]),
        ),
        getSummary: vi.fn().mockReturnValue(
            of([
                {
                    startDate: calendarDate('2026-04-01T00:00:00Z'),
                    endDate: calendarDate('2026-04-01T23:59:59Z'),
                    averageCircumferenceCm: 82,
                },
            ]),
        ),
        getLatest: vi.fn().mockReturnValue(
            of({
                revision: 'original-revision',
                id: entityId<'waist-entry'>('entry-1'),
                userId: entityId<'user'>('user-1'),
                date: calendarDate('2026-04-01T00:00:00Z'),
                circumferenceCm: 82,
            }),
        ),
        create: vi.fn().mockReturnValue(
            of({
                revision: 'original-revision',
                id: entityId<'waist-entry'>('entry-3'),
                userId: entityId<'user'>('user-1'),
                date: calendarDate('2026-04-02T00:00:00Z'),
                circumferenceCm: 81.7,
            }),
        ),
        update: vi.fn().mockReturnValue(
            of({
                revision: 'original-revision',
                id: entityId<'waist-entry'>('entry-1'),
                userId: entityId<'user'>('user-1'),
                date: calendarDate('2026-04-01T00:00:00Z'),
                circumferenceCm: 82,
            }),
        ),
        remove: vi.fn().mockReturnValue(of(void 0)),
    };
}

function createWaistPageSummary(): WaistHistoryPageSummary {
    const latest = {
        revision: 'original-revision',
        id: entityId<'waist-entry'>('entry-1'),
        userId: entityId<'user'>('user-1'),
        date: calendarDate('2026-04-01T00:00:00Z'),
        circumferenceCm: 82,
    };
    return {
        latest,
        entries: [
            latest,
            {
                revision: 'original-revision',
                id: entityId<'waist-entry'>('entry-2'),
                userId: entityId<'user'>('user-1'),
                date: calendarDate('2026-03-30T00:00:00Z'),
                circumferenceCm: 83.5,
            },
        ],
        summary: [
            { startDate: calendarDate('2026-04-01T00:00:00Z'), endDate: calendarDate('2026-04-01T23:59:59Z'), averageCircumferenceCm: 82 },
        ],
        heightCm: 180,
        goal: {
            revision: 'original-goal',
            desiredWaistCm: TARGET_WAIST,
            startWaistCm: 84,
            startedAtUtc: utcInstant('2026-03-01T00:00:00Z'),
        },
        goalHistory: [],
    };
}

describe('Measurement revisions and current values', () => {
    it('keeps the current measurement independent of future history rows', () => {
        const page = createWaistPageSummary();
        waistEntriesService.getPageSummary.mockReturnValue(of({ ...page, latest: null }));
        facade.initialize();
        TestBed.tick();
        expect(facade.entries()).toEqual(page.entries);
        expect(facade.latestWaist()).toBeNull();
    });

    it('reloads the latest entry after a stale deletion without deleting the replacement', () => {
        const page = createWaistPageSummary();
        const original = requiredItem(page.entries, 0);
        const updated = { ...original, revision: 'new-revision' };
        waistEntriesService.getPageSummary.mockReturnValue(of({ ...page, latest: updated, entries: [updated] }));
        waistEntriesService.remove.mockReturnValueOnce(throwError(() => ({ status: 409, error: { error: 'WaistEntry.Changed' } })));

        facade.deleteEntry(original);
        TestBed.tick();

        expect(waistEntriesService.remove).toHaveBeenCalledExactlyOnceWith(original.id, original.revision);
        expect(facade.deleteError()).toBe('WAIST_HISTORY.ERROR_ENTRY_CHANGED');
        expect(facade.entries()).toEqual([updated]);
        expect(facade.isSaving()).toBe(false);
    });

    it('reloads after a conflicting edit and keeps the draft tied to its original revision', async () => {
        const page = createWaistPageSummary();
        const original = requiredItem(page.entries, 0);
        const updated = { ...original, revision: 'new-revision' };
        waistEntriesService.getPageSummary.mockReturnValue(of({ ...page, latest: updated, entries: [updated] }));
        waistEntriesService.update.mockReturnValue(throwError(() => ({ status: 409, error: { error: 'WaistEntry.Changed' } })));
        facade.startEdit(original);
        facade.submit();
        await vi.waitFor(() => {
            expect(facade.entryError()).toBe('WAIST_HISTORY.ERROR_ENTRY_CHANGED');
        });
        TestBed.tick();
        expect(facade.isEditing()).toBe(true);
        expect(facade.latestEntry()?.revision).toBe('new-revision');
        facade.submit();
        await vi.waitFor(() => {
            expect(waistEntriesService.update).toHaveBeenCalledTimes(2);
        });
        expect(waistEntriesService.update).toHaveBeenLastCalledWith(original.id, expect.anything(), original.revision);
    });
});

describe('Facade boundary regressions', () => {
    it('sends localized decimal as finite canonical number', async () => {
        facade.formModel.set({ date: '2026-04-02', circumference: '75,5' });
        facade.submit();
        await vi.waitFor(() => {
            expect(waistEntriesService.create).toHaveBeenCalledWith({
                date: calendarDate('2026-04-02T00:00:00.000Z'),
                circumferenceCm: 75.5,
            });
        });
    });
    it.each(['not-a-date', '2026-02-30', '2026-13-01'])('rejects invalid calendar date %s', date => {
        facade.formModel.set({ date, circumference: '75' });
        facade.submit();
        expect(waistEntriesService.create).not.toHaveBeenCalled();
        expect(facade.isSaving()).toBe(false);
    });
    it.each(['abc', '-1', '0', '100000'])('rejects out-of-range entry %s', value => {
        facade.formModel.set({ date: '2026-04-02', circumference: value });
        facade.submit();
        expect(waistEntriesService.create).not.toHaveBeenCalled();
        expect(facade.form().touched()).toBe(true);
    });
    it('initializes once and handles an empty page', () => {
        waistEntriesService.getPageSummary.mockReturnValue(
            of({
                ...createWaistPageSummary(),
                entries: [],
                latest: null,
                summary: [],
                heightCm: null,
                goal: { desiredWaistCm: null, startWaistCm: null, startedAtUtc: null },
            }),
        );
        facade.initialize();
        facade.initialize();
        TestBed.tick();
        expect(waistEntriesService.getPageSummary).toHaveBeenCalledTimes(1);
        expect(facade.latestWaist()).toBeNull();
        expect(facade.latestWaistDate()).toBeNull();
        expect(facade.formModel().circumference).toBe('');
        expect(facade.whtViewModel()).toBeNull();
        expect(facade.chartPoints()).toEqual([]);
        expect(facade.hasCompletedWaistGoals()).toBe(false);
    });
});

describe('Facade save and refresh', () => {
    it('keeps pending save open and preserves edit input on failure', async () => {
        const pending = new Subject<unknown>();
        waistEntriesService.update.mockReturnValue(pending);
        facade.startEdit({
            revision: 'original-revision',
            id: entityId<'waist-entry'>('editing'),
            userId: entityId<'user'>('u'),
            date: calendarDate('2026-04-02'),
            circumferenceCm: 75,
        });
        facade.submit();
        expect(facade.isSaving()).toBe(true);
        expect(facade.entrySaveVersion()).toBe(0);
        pending.error(new Error('offline'));
        await vi.waitFor(() => {
            expect(facade.entryError()).toBe('WAIST_HISTORY.ERROR_SAVE_ENTRY');
        });
        expect(facade.isSaving()).toBe(false);
        expect(facade.isEditing()).toBe(true);
        expect(facade.formModel()).toEqual({ date: '2026-04-02', circumference: '75' });
        expect(facade.entrySaveVersion()).toBe(0);
    });
    it('refreshes only the displayed range after a non-month mutation', async () => {
        facade.initialize();
        TestBed.tick();
        facade.changeRange('year');
        TestBed.tick();
        waistEntriesService.getSummary.mockClear();
        facade.formModel.set({ date: '2026-04-02', circumference: '75' });
        facade.submit();
        await vi.waitFor(() => {
            expect(facade.entrySaveVersion()).toBe(1);
        });
        expect(waistEntriesService.getPageSummary).toHaveBeenCalledTimes(2);
        expect(waistEntriesService.getSummary).not.toHaveBeenCalled();
    });
});
describe('Facade editing and goal boundaries', () => {
    it('preserves edited value when background page refresh completes', () => {
        const pending = new Subject<ReturnType<typeof createWaistPageSummary>>();
        waistEntriesService.getPageSummary.mockReturnValue(pending);
        facade.initialize();
        facade.startEdit({
            revision: 'original-revision',
            id: entityId<'waist-entry'>('editing'),
            userId: entityId<'user'>('u'),
            date: calendarDate('2026-04-02'),
            circumferenceCm: 80,
        });
        pending.next(createWaistPageSummary());
        pending.complete();
        TestBed.tick();
        expect(facade.formModel().circumference).toBe('80');
        expect(facade.isLoading()).toBe(false);
        expect(facade.isSummaryLoading()).toBe(false);
    });
    it('converts edited canonical data and goal when units change', () => {
        facade.initialize();
        TestBed.tick();
        const entry = {
            revision: 'original-revision',
            id: entityId<'waist-entry'>('old-outside-preview'),
            userId: entityId<'user'>('u'),
            date: calendarDate('2020-01-01'),
            circumferenceCm: 90,
        };
        facade.startEdit(entry);
        measurements.setSystem('imperial');
        TestBed.tick();
        expect(Number(facade.formModel().circumference)).toBe(measurements.displayLength(entry.circumferenceCm, 2));
        expect(Number(facade.desiredWaistModel().circumference)).toBe(measurements.displayLength(facade.desiredWaistCm() ?? 0, 2));
        measurements.setSystem('metric');
        TestBed.tick();
        expect(Number(facade.formModel().circumference)).toBe(entry.circumferenceCm);
    });
    it.each(['abc', '-1', '100000'])('does not save invalid goal %s', value => {
        facade.desiredWaistModel.set({ circumference: value });
        facade.saveDesiredWaist();
        expect(userService.updateWaistGoal).not.toHaveBeenCalled();
        expect(facade.isDesiredWaistSaving()).toBe(false);
    });
    it('treats blank goal as cancellation and converts comma decimals', () => {
        facade.desiredWaistModel.set({ circumference: '  ' });
        facade.saveDesiredWaist();
        expect(userService.updateWaistGoal).toHaveBeenLastCalledWith(null, undefined);
        facade.desiredWaistModel.set({ circumference: '75,5' });
        facade.saveDesiredWaist();
        expect(userService.updateWaistGoal).toHaveBeenLastCalledWith(FIXTURE_LOCALIZED_DECIMAL, undefined);
        expect(facade.desiredWaistSaveVersion()).toBe(2);
    });
    it('preserves a complete custom range and clears it when leaving custom mode', () => {
        const range = { start: new Date(FIXTURE_YEAR, 0, 2), end: new Date(FIXTURE_YEAR, 0, FIXTURE_RANGE_END_DAY) };
        facade.customRangeModel.set({ range });
        facade.changeRange('custom');
        expect(facade.customRangeModel().range).toEqual(range);
        facade.changeRange('week');
        expect(facade.customRangeModel().range).toBeNull();
        expect(facade.currentRange().start).toBeInstanceOf(Date);
    });
    it('releases a pending read on facade destruction', () => {
        const pending = new Subject<ReturnType<typeof createWaistPageSummary>>();
        waistEntriesService.getPageSummary.mockReturnValue(pending);
        facade.initialize();
        expect(facade.isLoading()).toBe(true);
        TestBed.resetTestingModule();
        expect(pending.observed).toBe(false);
        expect(facade.isLoading()).toBe(false);
    });
});

describe('Form actions, period readiness and goal lifecycle', () => {
    it('saves through the configured Signal Forms action', async () => {
        facade.formModel.set({ date: '2026-04-02', circumference: '75,5' });
        await submit(facade.form);
        expect(waistEntriesService.create).toHaveBeenCalledWith({
            date: calendarDate('2026-04-02T00:00:00.000Z'),
            circumferenceCm: FIXTURE_LOCALIZED_DECIMAL,
        });
        expect(facade.entrySaveVersion()).toBe(1);
    });
    it('waits for both custom dates and avoids duplicate requests for the same range', () => {
        facade.initialize();
        TestBed.tick();
        waistEntriesService.getSummary.mockClear();
        facade.selectedRange.set('custom');
        facade.customRangeModel.set({ range: { start: new Date('2026-01-01T12:00:00'), end: null } });
        TestBed.tick();
        expect(waistEntriesService.getSummary).not.toHaveBeenCalled();
        facade.customRangeModel.set({ range: { start: new Date('2026-01-01T12:00:00'), end: new Date('2026-01-07T12:00:00') } });
        TestBed.tick();
        expect(waistEntriesService.getSummary).toHaveBeenCalledOnce();
        facade.customRangeModel.set({ ...facade.customRangeModel() });
        TestBed.tick();
        expect(waistEntriesService.getSummary).toHaveBeenCalledOnce();
    });
});

describe('Goal lifecycle', () => {
    it('keeps cancellation pending until the server acknowledges it', () => {
        facade.initialize();
        TestBed.tick();
        const pending = new Subject<{ desiredWaistCm: null; startWaistCm: null; startedAtUtc: null }>();
        userService.updateWaistGoal.mockReturnValue(pending);
        waistEntriesService.getPageSummary.mockReturnValue(
            of({ ...createWaistPageSummary(), goal: { desiredWaistCm: null, startWaistCm: null, startedAtUtc: null } }),
        );
        facade.cancelWaistGoal();
        expect(facade.isDesiredWaistSaving()).toBe(true);
        expect(facade.desiredWaistSaveVersion()).toBe(0);
        pending.next({ desiredWaistCm: null, startWaistCm: null, startedAtUtc: null });
        pending.complete();
        TestBed.tick();
        expect(facade.isDesiredWaistSaving()).toBe(false);
        expect(facade.desiredWaistCm()).toBeNull();
        expect(facade.desiredWaistModel().circumference).toBe('');
        expect(facade.desiredWaistSaveVersion()).toBe(1);
        expect(userService.getWaistGoalHistory).not.toHaveBeenCalled();
        expect(waistEntriesService.getPageSummary).toHaveBeenCalledTimes(2);
    });
    it('identifies completed goals without treating the active goal as completed', () => {
        const active: WaistGoalHistoryItem = {
            id: entityId<'waist-goal'>('active'),
            targetWaistCm: 75,
            startWaistCm: 80,
            endWaistCm: null,
            startedAtUtc: utcInstant('2026-01-01'),
            endedAtUtc: null,
            status: 'Active' as const,
        };
        const completed: WaistGoalHistoryItem = {
            ...active,
            id: entityId<'waist-goal'>('completed'),
            status: 'Cancelled' as const,
            endedAtUtc: utcInstant('2026-02-01'),
        };
        facade.waistGoalHistory.set([active]);
        expect(facade.hasCompletedWaistGoals()).toBe(false);
        expect(facade.lastCompletedWaistGoal()).toBeNull();
        facade.waistGoalHistory.set([active, completed]);
        expect(facade.hasCompletedWaistGoals()).toBe(true);
        expect(facade.lastCompletedWaistGoal()).toEqual(completed);
    });
    it('resets editing when the edited record is deleted', () => {
        const entry = {
            revision: 'original-revision',
            id: entityId<'waist-entry'>('editing'),
            userId: entityId<'user'>('u'),
            date: calendarDate('2026-04-02'),
            circumferenceCm: 80,
        };
        facade.startEdit(entry);
        facade.deleteEntry(entry);
        expect(facade.isEditing()).toBe(false);
        expect(waistEntriesService.remove).toHaveBeenCalledWith(entry.id, 'original-revision');
    });
});

describe('Summary and display resets', () => {
    it('refreshes the calendar month when returning from another period', () => {
        facade.initialize();
        TestBed.tick();
        facade.changeRange('year');
        TestBed.tick();
        const points = [{ startDate: calendarDate('2026-04-01'), endDate: calendarDate('2026-04-01'), averageCircumferenceCm: 80 }];
        waistEntriesService.getSummary.mockReturnValue(of(points));
        facade.changeRange('month');
        TestBed.tick();
        expect(facade.summaryPoints()).toEqual(points);
    });
    it('clears edit input when no latest measurement exists', () => {
        facade.cancelEdit();
        expect(facade.formModel().circumference).toBe('');
        measurements.setSystem('imperial');
        TestBed.tick();
        expect(facade.formModel().circumference).toBe('');
    });
});

it('forwards history cursors only when requested by the dialog', () => {
    facade.initialize();
    expect(userService.getWaistGoalHistoryPage).not.toHaveBeenCalled();
    facade.getGoalHistoryPage('next').subscribe();
    expect(userService.getWaistGoalHistoryPage).toHaveBeenCalledWith('next');
});

describe('Goal validation feedback', () => {
    it.each(['0', '-1', 'abc', '301'])('exposes invalid target %s and avoids saving it', value => {
        facade.desiredWaistModel.set({ circumference: value });
        expect(facade.desiredWaistForm.circumference().invalid()).toBe(true);
        expect(
            facade.desiredWaistForm
                .circumference()
                .errors()
                .some(error => error.kind === 'goalRange'),
        ).toBe(true);
        facade.saveDesiredWaist();
        expect(userService.updateWaistGoal).not.toHaveBeenCalled();
        facade.desiredWaistModel.set({ circumference: '72,5' });
        expect(facade.desiredWaistForm.circumference().invalid()).toBe(false);
    });
});

describe('WaistHistoryFacade loading recovery', () => {
    it('recovers a failed page refresh without repeating a successful deletion', () => {
        facade.initialize();
        TestBed.tick();
        facade.changeRange('year');
        TestBed.tick();
        const entry = requiredItem(facade.entries(), 0);
        const recoveredPoints = [
            { startDate: calendarDate('2026-04-02T00:00:00Z'), endDate: calendarDate('2026-04-02T23:59:59Z'), averageCircumferenceCm: 75 },
        ];
        waistEntriesService.getPageSummary.mockReturnValueOnce(throwError(() => new Error('Page refresh unavailable')));
        facade.deleteEntry(entry);
        TestBed.tick();
        expect(waistEntriesService.remove).toHaveBeenCalledExactlyOnceWith(entry.id, 'original-revision');
        expect(facade.pageLoadError()).toBe(true);
        expect(facade.deleteError()).toBeNull();
        waistEntriesService.getPageSummary.mockReturnValueOnce(of({ ...createWaistPageSummary(), summary: recoveredPoints }));
        facade.retryPageLoad();
        TestBed.tick();
        expect(facade.pageLoadError()).toBe(false);
        expect(facade.summaryPoints()).toEqual(recoveredPoints);
        expect(waistEntriesService.remove).toHaveBeenCalledTimes(1);
    });

    it('recovers initial failure and suppresses duplicate pending retries', () => {
        waistEntriesService.getPageSummary.mockReturnValueOnce(throwError(() => new Error('Unavailable')));
        facade.initialize();
        TestBed.tick();
        expect(facade.pageLoadError()).toBe(true);
        expect(facade.isLoading()).toBe(false);
        const pending = new Subject<never>();
        waistEntriesService.getPageSummary.mockReturnValueOnce(pending);
        facade.retryPageLoad();
        facade.retryPageLoad();
        TestBed.tick();
        expect(waistEntriesService.getPageSummary).toHaveBeenCalledTimes(2);
        expect(facade.pageLoadError()).toBe(false);
        pending.error(new Error('Still unavailable'));
        expect(facade.pageLoadError()).toBe(true);
        facade.retryPageLoad();
        TestBed.tick();
        expect(facade.pageLoadError()).toBe(false);
        expect(facade.isLoading()).toBe(false);
    });
    it('retries the selected chart period and retains measurements on failure', () => {
        facade.initialize();
        TestBed.tick();
        const entries = facade.entries();
        waistEntriesService.getSummary.mockReturnValueOnce(throwError(() => new Error('Unavailable')));
        facade.changeRange('week');
        TestBed.tick();
        expect(facade.summaryLoadError()).toBe(true);
        expect(facade.entries()).toEqual(entries);
        const filters: unknown = waistEntriesService.getSummary.mock.calls.at(-1)?.[0];
        facade.retrySummaryLoad();
        expect(waistEntriesService.getSummary).toHaveBeenLastCalledWith(filters);
        expect(facade.summaryLoadError()).toBe(false);
        expect(facade.selectedRange()).toBe('week');
    });
});

describe('WaistHistoryFacade pending entry edits', () => {
    it('locks the date and measurement until failure and retains the draft for retry', async () => {
        const draft = { date: '2026-04-02', circumference: '75.5' };
        facade.formModel.set(draft);
        const request = new Subject<never>();
        waistEntriesService.create.mockReturnValue(request);
        facade.submit();
        TestBed.tick();
        expect(facade.form.date().disabled()).toBe(true);
        expect(facade.form.circumference().disabled()).toBe(true);
        facade.submit();
        expect(waistEntriesService.create).toHaveBeenCalledOnce();
        request.error(new Error('Unavailable'));
        TestBed.tick();
        expect(facade.form.date().disabled()).toBe(false);
        expect(facade.form.circumference().disabled()).toBe(false);
        expect(facade.formModel()).toEqual(draft);
        await vi.waitFor(() => {
            expect(facade.entryError()).toBe('WAIST_HISTORY.ERROR_SAVE_ENTRY');
        });
    });
});

describe('Waist goal pending draft', () => {
    const tenInchesInCentimeters = 25.4;
    it.each([
        { system: 'metric', draft: '', expectedCalls: [[null, 'original-goal']] },
        { system: 'metric', draft: 'not-a-number', expectedCalls: [] },
        { system: 'metric', draft: '0', expectedCalls: [] },
        { system: 'metric', draft: '301', expectedCalls: [] },
        { system: 'imperial', draft: '124', expectedCalls: [] },
        { system: 'imperial', draft: '10', expectedCalls: [[tenInchesInCentimeters, 'original-goal']] },
    ] as const)('sends only valid canonical $system goal values for $draft', ({ system, draft, expectedCalls }) => {
        measurements.setSystem(system);
        facade.initialize();
        TestBed.tick();
        facade.desiredWaistModel.set({ circumference: draft });
        facade.saveDesiredWaist();
        expect(userService.updateWaistGoal.mock.calls).toEqual(expectedCalls);
    });

    it('locks the target until failure and preserves the draft for retry', () => {
        facade.desiredWaistModel.set({ circumference: '70.5' });
        const pending = new Subject<never>();
        userService.updateWaistGoal.mockReturnValueOnce(pending);
        facade.saveDesiredWaist();
        TestBed.tick();
        expect(facade.desiredWaistForm.circumference().disabled()).toBe(true);
        facade.saveDesiredWaist();
        facade.cancelWaistGoal();
        expect(userService.updateWaistGoal).toHaveBeenCalledTimes(1);
        pending.error(new Error('Unavailable'));
        TestBed.tick();
        expect(facade.desiredWaistForm.circumference().disabled()).toBe(false);
        expect(facade.desiredWaistModel()).toEqual({ circumference: '70.5' });
        expect(facade.goalActionError()).toBe('WAIST_HISTORY.ERROR_SAVE_GOAL');
    });
});

describe('WaistHistoryFacade page request ownership', () => {
    it('keeps an in-progress entry edit when a refreshed page arrives', () => {
        const original = createWaistPageSummary();
        facade.initialize();
        TestBed.tick();
        const refreshed = new Subject<ReturnType<typeof createWaistPageSummary>>();
        waistEntriesService.getPageSummary.mockReturnValueOnce(refreshed);
        facade.retryPageLoad();
        TestBed.tick();
        facade.startEdit(requiredItem(original.entries, 0));
        facade.formModel.update(form => ({ ...form, circumference: '76.25' }));
        const draft = facade.formModel();

        refreshed.next(original);
        refreshed.complete();

        expect(facade.isEditing()).toBe(true);
        expect(facade.formModel()).toEqual(draft);
        expect(facade.entries()).toEqual(original.entries);
        expect(facade.isLoading()).toBe(false);
    });

    it.each(['success', 'error'] as const)('discards a page %s superseded by a measurement deletion', outcome => {
        const earlier = new Subject<ReturnType<typeof createWaistPageSummary>>();
        const refreshed = new Subject<ReturnType<typeof createWaistPageSummary>>();
        const original = createWaistPageSummary();
        waistEntriesService.getPageSummary.mockReturnValueOnce(earlier).mockReturnValueOnce(refreshed);
        facade.initialize();
        TestBed.tick();
        expect(earlier.observed).toBe(true);

        facade.deleteEntry(requiredItem(original.entries, 0));
        expect(waistEntriesService.remove).toHaveBeenCalledWith(requiredItem(original.entries, 0).id, 'original-revision');
        if (outcome === 'success') {
            earlier.next(original);
            earlier.complete();
        } else {
            earlier.error(new Error('Outdated history request'));
        }
        expect(facade.entries()).toEqual([]);
        expect(facade.pageLoadError()).toBe(false);
        expect(facade.isLoading()).toBe(true);

        TestBed.tick();
        refreshed.next({ ...original, entries: [], latest: null });
        refreshed.complete();
        expect(facade.latestEntry()).toBeNull();
        expect(facade.isLoading()).toBe(false);
    });
});

describe('WaistHistoryFacade stale chart responses', () => {
    it('keeps the latest period after an older success arrives', () => {
        facade.initialize();
        TestBed.tick();
        const points = [{ ...createWaistPageSummary().summary[0], averageCircumferenceCm: TARGET_WAIST }];
        const older = new Subject<typeof points>();
        const newer = new Subject<typeof points>();
        waistEntriesService.getSummary.mockReturnValueOnce(older).mockReturnValueOnce(newer);
        facade.changeRange('year');
        TestBed.tick();
        facade.changeRange('week');
        TestBed.tick();
        expect(older.observed).toBe(false);
        newer.next(points);
        newer.complete();
        older.next([]);
        older.complete();
        expect(facade.selectedRange()).toBe('week');
        expect(facade.summaryPoints()).toEqual(points);
        expect(facade.isSummaryLoading()).toBe(false);
        expect(facade.summaryLoadError()).toBe(false);
    });
});

describe('WaistHistoryFacade summary request replacement', () => {
    it.each(['success', 'error'] as const)('ignores an obsolete summary %s before the previous subscription is torn down', outcome => {
        facade.initialize();
        TestBed.tick();
        const previous = facade.summaryPoints();
        const older = new Subject<typeof previous>();
        waistEntriesService.getSummary.mockReturnValueOnce(older);
        facade.changeRange('year');
        TestBed.tick();
        expect(older.observed).toBe(true);

        const page = new Subject<ReturnType<typeof createWaistPageSummary>>();
        waistEntriesService.getPageSummary.mockReturnValueOnce(page);
        facade.retryPageLoad();

        if (outcome === 'error') {
            older.error(new Error('Outdated summary request'));
        } else {
            older.next([]);
            older.complete();
        }
        expect(facade.summaryPoints()).toEqual(previous);
        expect(facade.summaryLoadError()).toBe(false);
        expect(facade.isSummaryLoading()).toBe(true);

        TestBed.tick();
        const current = createWaistPageSummary();
        page.next(current);
        page.complete();
        expect(facade.summaryPoints()).toEqual(current.summary);
        expect(facade.isSummaryLoading()).toBe(false);
    });
});

describe('WaistHistoryFacade summary recovery during period changes', () => {
    it('ignores an older error and completion while the latest period is loading', () => {
        facade.initialize();
        TestBed.tick();
        const previous = facade.summaryPoints();
        const older = new Subject<typeof previous>();
        const previousPeriod = facade.chartPeriod();
        const newer = new Subject<typeof previous>();
        waistEntriesService.getSummary.mockReturnValueOnce(older).mockReturnValueOnce(newer);
        facade.changeRange('year');
        TestBed.tick();
        facade.changeRange('week');
        TestBed.tick();
        older.error(new Error('Outdated year request'));
        expect(facade.summaryPoints()).toEqual(previous);
        expect(facade.summaryLoadError()).toBe(false);
        expect(facade.isSummaryLoading()).toBe(true);
        expect(facade.chartPeriod()).toEqual(previousPeriod);
        newer.next(previous);
        newer.complete();
        const period = facade.chartPeriod();
        expect(period).not.toBeNull();
        if (period !== null) {
            expect((period.end - period.start) / MS_PER_DAY).toBe(FIXTURE_RANGE_END_DAY - 1);
        }
        expect(facade.isSummaryLoading()).toBe(false);
    });

    it('retains the selected chart when the initial page response arrives late', () => {
        const page = new Subject<WaistHistoryPageSummary>();
        waistEntriesService.getPageSummary.mockReturnValueOnce(page);
        facade.initialize();
        TestBed.tick();
        const points = [{ ...createWaistPageSummary().summary[0], averageCircumferenceCm: TARGET_WAIST }];
        waistEntriesService.getSummary.mockReturnValueOnce(of(points));
        facade.changeRange('week');
        TestBed.tick();
        page.next(createWaistPageSummary());
        page.complete();
        expect(facade.summaryPoints()).toEqual(points);
        expect(facade.entries()).toEqual(createWaistPageSummary().entries);
    });
});

describe('WaistHistoryFacade calendar month ownership', () => {
    it('retains the newer calendar month summary when the initial page response arrives late', () => {
        const initial = createWaistPageSummary();
        const page = new Subject<WaistHistoryPageSummary>();
        const freshMonth = [{ ...initial.summary[0], averageCircumferenceCm: TARGET_WAIST }];
        waistEntriesService.getPageSummary.mockReturnValueOnce(page);
        waistEntriesService.getSummary.mockReturnValueOnce(of([])).mockReturnValueOnce(of(freshMonth));
        facade.initialize();
        TestBed.tick();

        facade.changeRange('week');
        TestBed.tick();
        facade.changeRange('month');
        TestBed.tick();
        expect(page.observed).toBe(true);

        page.next(initial);
        page.complete();

        expect(facade.summaryPoints()).toEqual(freshMonth);
        expect(facade.entries()).toEqual(initial.entries);
    });

    it('keeps the selected year if a pending month request is canceled', () => {
        const initial = createWaistPageSummary();
        const page = new Subject<WaistHistoryPageSummary>();
        const pendingMonth = new Subject<(typeof initial)['summary']>();
        waistEntriesService.getPageSummary.mockReturnValueOnce(page);
        waistEntriesService.getSummary.mockReturnValueOnce(of([])).mockReturnValueOnce(pendingMonth);
        facade.initialize();
        TestBed.tick();

        facade.changeRange('week');
        TestBed.tick();
        facade.changeRange('month');
        TestBed.tick();
        expect(pendingMonth.observed).toBe(true);
        facade.changeRange('year');
        TestBed.tick();
        expect(pendingMonth.observed).toBe(false);

        page.next(initial);
        page.complete();

        expect(facade.selectedRange()).toBe('year');
        expect(facade.entries()).toEqual(initial.entries);
    });
});

describe('Waist history calendar and drafts', () => {
    it('returns to the latest month without opening a custom range picker', () => {
        today.set(new Date('2026-12-31T12:00:00'));
        facade.initialize();
        TestBed.tick();
        facade.changeRange('week');
        facade.latestEntry.set({ ...requiredItem(facade.entries(), 0), date: calendarDate('2026-04-01') });
        facade.showLatestMeasurement();
        TestBed.tick();
        expect(facade.calendarMonth()).toBe('2026-04-01');
        expect(facade.selectedRange()).toBe('month');
        expect(facade.customRangeModel().range).toBeNull();
        expect(waistEntriesService.getSummary).toHaveBeenLastCalledWith({
            dateFrom: '2026-04-01T00:00:00.000Z',
            dateTo: '2026-04-30T23:59:59.999Z',
            quantizationDays: 1,
        });
    });

    it('uses the selected day only once and gets today again after midnight', () => {
        today.set(new Date('2026-12-26T23:59:59'));
        facade.initialize();
        TestBed.tick();
        facade.startAdd('2026-11-01');
        expect(facade.formModel().date).toBe('2026-11-01');
        facade.fillEntryDraft('2026-11-10', '82.2');
        today.set(new Date('2026-12-27T00:00:00'));
        facade.startAdd();
        expect(facade.formModel()).toEqual({ date: '2026-12-27', circumference: String(facade.latestWaist()) });
        expect(facade.form().dirty()).toBe(false);
    });

    it('never replaces a typed new measurement with the latest waist on a late initial response', () => {
        const page = new Subject<WaistHistoryPageSummary>();
        waistEntriesService.getPageSummary.mockReturnValueOnce(page);
        facade.initialize();
        TestBed.tick();
        expect(facade.initialLoading()).toBe(true);
        facade.startAdd();
        facade.fillEntryDraft('2026-04-01', '71.5');
        page.next(createWaistPageSummary());
        page.complete();
        TestBed.tick();
        expect(facade.initialLoading()).toBe(false);
        expect(facade.formModel()).toEqual({ date: '2026-04-01', circumference: '71.5' });
    });
});

describe('Waist history calendar month navigation', () => {
    it('loads older measurements with a bounded date cursor if the recent page is full', () => {
        today.set(new Date('2026-01-31T12:00:00'));
        const page = createWaistPageSummary();
        const latest = requiredItem(page.entries, 0);
        const lastDay = Date.parse('2026-01-31T00:00:00Z');
        const limit = 32;
        const entries = Array.from({ length: limit }, (_, index) => ({
            ...latest,
            date: calendarDate(new Date(lastDay - index * MS_PER_DAY).toISOString()),
        }));
        const december = [{ ...latest, date: calendarDate('2025-12-03') }];
        waistEntriesService.getPageSummary.mockReturnValueOnce(of({ ...page, entries }));
        waistEntriesService.getHistoryPage
            .mockReturnValueOnce(throwError(() => new Error('Unavailable')))
            .mockReturnValueOnce(of(december));
        facade.initialize();
        TestBed.tick();
        expect(waistEntriesService.getHistoryPage).not.toHaveBeenCalled();
        facade.shiftMonth(-1);
        TestBed.tick();
        expect(waistEntriesService.getHistoryPage).toHaveBeenCalledExactlyOnceWith('2025-12-31', limit);
        expect(facade.calendarError()).toBe(true);
        facade.retryCalendarLoad();
        TestBed.tick();
        expect(waistEntriesService.getHistoryPage).toHaveBeenLastCalledWith('2025-12-31', limit);
        expect(facade.calendarError()).toBe(false);
        expect(facade.calendarEntries()).toEqual(december);
    });
});
