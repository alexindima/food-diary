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
import type { WeightGoalHistoryItem } from '../../../shared/models/user.data';
import type { WeightHistoryPageSummary } from '../../../shared/models/weight-entry.data';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { WeightEntriesService } from '../api/weight-entries.service';
import { WeightHistoryFacade } from './weight-history.facade';

const FIXTURE_LOCALIZED_DECIMAL = 75.5;
const FIXTURE_YEAR = 2026;
const FIXTURE_RANGE_END_DAY = 7;

const TARGET_WEIGHT = 70;
const UPDATED_TARGET_WEIGHT = 69;
const EXPECTED_BMI = 22.9;
const UPDATED_ENTRY_WEIGHT = 73.8;
const LATEST_WEIGHT = 74.2;
const INDEPENDENT_LATEST_WEIGHT = 72.6;

const today = signal(new Date());
const profile = signal<{ timeZoneId: string } | null>(null);
let facade: WeightHistoryFacade;
let measurements: MeasurementSystemService;
let weightEntriesService: {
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
    getWeightGoal: ReturnType<typeof vi.fn>;
    getWeightGoalHistoryPage: ReturnType<typeof vi.fn>;
    getWeightGoalHistory: ReturnType<typeof vi.fn>;
    getInfo: ReturnType<typeof vi.fn>;
    updateWeightGoal: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
    today.set(new Date());
    weightEntriesService = createWeightEntriesServiceMock();
    profile.set(null);
    userService = {
        user: profile,
        getWeightGoal: vi
            .fn()
            .mockReturnValue(of({ desiredWeightKg: TARGET_WEIGHT, startWeightKg: 75, startedAtUtc: '2026-01-01T00:00:00Z' })),
        getWeightGoalHistoryPage: vi.fn().mockReturnValue(of({ items: [], nextCursor: null })),
        getWeightGoalHistory: vi.fn().mockReturnValue(of([])),
        getInfo: vi.fn().mockReturnValue(of({ heightCm: 180 })),
        updateWeightGoal: vi
            .fn()
            .mockReturnValue(of({ desiredWeightKg: UPDATED_TARGET_WEIGHT, startWeightKg: 75, startedAtUtc: '2026-01-01T00:00:00Z' })),
    };

    TestBed.configureTestingModule({
        providers: [
            { provide: CurrentLocalDayService, useValue: { today } },
            WeightHistoryFacade,
            { provide: WeightEntriesService, useValue: weightEntriesService },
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

    facade = TestBed.inject(WeightHistoryFacade);
    measurements = TestBed.inject(MeasurementSystemService);
    measurements.setSystem('metric');
});

describe('WeightHistoryFacade entry draft', () => {
    it('marks the supplied value as edited and preserves the selected date when clearing it', () => {
        const date = '2026-04-02';
        facade.fillEntryDraft(date, '75.5');
        expect(facade.formModel()).toEqual({ date, weight: '75.5' });
        expect(facade.form().dirty()).toBe(true);

        facade.clearEntryDraft();
        expect(facade.formModel()).toEqual({ date, weight: '' });
        expect(facade.form().dirty()).toBe(false);
    });
});

describe('WeightHistoryFacade calendar rollover', () => {
    it('updates only the selected week after midnight', () => {
        today.set(new Date('2026-12-13T23:59:59'));
        facade.initialize();
        TestBed.tick();
        facade.changeRange('week');
        TestBed.tick();
        weightEntriesService.getSummary.mockClear();
        today.set(new Date('2026-12-14T00:00:00'));
        TestBed.tick();
        expect(weightEntriesService.getSummary).toHaveBeenCalledExactlyOnceWith({
            dateFrom: '2026-12-08T00:00:00.000Z',
            dateTo: '2026-12-14T23:59:59.999Z',
            quantizationDays: 1,
        });
    });
});
describe('WeightHistoryFacade entry history pagination', () => {
    it.each([undefined, '2026-03-29'])('loads entry history only on demand with date cursor %s', dateTo => {
        facade.initialize();
        TestBed.tick();
        expect(weightEntriesService.getHistoryPage).not.toHaveBeenCalled();
        const recentEntries = facade.entries();
        const historyEntries = [
            {
                revision: 'original-revision',
                id: entityId<'weight-entry'>('older-entry'),
                userId: entityId<'user'>('user-1'),
                date: calendarDate('2026-03-01T00:00:00Z'),
                weightKg: 80,
            },
        ];
        weightEntriesService.getHistoryPage.mockReturnValueOnce(of(historyEntries));
        const next = vi.fn();

        facade.getEntryHistoryPage(optionalCalendarDate(dateTo)).subscribe(next);

        expect(weightEntriesService.getHistoryPage).toHaveBeenCalledExactlyOnceWith(dateTo);
        expect(next).toHaveBeenCalledExactlyOnceWith(historyEntries);
        expect(facade.entries()).toEqual(recentEntries);
    });

    it('propagates history loading errors so the dialog can offer a retry', () => {
        const failure = new Error('History request failed');
        weightEntriesService.getHistoryPage.mockReturnValueOnce(throwError(() => failure));
        const next = vi.fn();
        const error = vi.fn();

        facade.getEntryHistoryPage(calendarDate('2026-03-29')).subscribe({ next, error });

        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledExactlyOnceWith(failure);
    });
});

describe('WeightHistoryFacade loading', () => {
    it('loads the requested dashboard month on the first read without opening an editor', () => {
        today.set(new Date('2026-06-21T12:00:00'));
        facade.initialize('2024-02-29');
        TestBed.tick();

        expect(facade.calendarMonth()).toBe('2024-02-01');
        expect(weightEntriesService.getPageSummary).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ dateFrom: '2024-02-01T00:00:00.000Z', dateTo: '2024-02-29T23:59:59.999Z' }),
        );
        expect(weightEntriesService.getSummary).not.toHaveBeenCalled();
        expect(facade.isEditing()).toBe(false);
    });

    it('loads entries, summary, desired weight, and profile on initialize', () => {
        facade.initialize();
        TestBed.tick();

        expect(weightEntriesService.getPageSummary).toHaveBeenCalledTimes(1);
        expect(weightEntriesService.getPageSummary).toHaveBeenCalledWith(
            expect.objectContaining({ entriesLimit: 32, quantizationDays: 1 }),
        );
        expect(weightEntriesService.getEntries).not.toHaveBeenCalled();
        expect(weightEntriesService.getLatest).not.toHaveBeenCalled();
        expect(weightEntriesService.getSummary).not.toHaveBeenCalled();
        expect(userService.getWeightGoal).not.toHaveBeenCalled();
        expect(userService.getWeightGoalHistory).not.toHaveBeenCalled();
        expect(userService.getInfo).not.toHaveBeenCalled();
        expect(facade.entries()).toHaveLength(2);
        expect(facade.summaryPoints()).toHaveLength(1);
        expect(facade.desiredWeightKg()).toBe(TARGET_WEIGHT);
        expect(facade.latestWeight()).toBe(LATEST_WEIGHT);
        expect(facade.formModel().weight).toBe(LATEST_WEIGHT.toString());
        expect(facade.bmiViewModel()?.value).toBe(EXPECTED_BMI);
    });

    it('exposes the newest completed goal and keeps the empty-history state explicit', () => {
        expect(facade.lastCompletedWeightGoal()).toBeNull();

        weightEntriesService.getPageSummary.mockReturnValue(
            of({
                ...createWeightPageSummary(),
                goalHistory: [
                    {
                        id: 'latest',
                        targetWeightKg: 75,
                        startWeightKg: 113,
                        endWeightKg: 113,
                        startedAtUtc: '2026-08-06T10:00:00Z',
                        endedAtUtc: '2026-08-06T11:00:00Z',
                        status: 'Cancelled' as const,
                    },
                    {
                        id: 'older',
                        targetWeightKg: 74,
                        startWeightKg: 112,
                        endWeightKg: 111,
                        startedAtUtc: '2026-07-01T10:00:00Z',
                        endedAtUtc: '2026-07-02T10:00:00Z',
                        status: 'Replaced' as const,
                    },
                ],
            }),
        );

        facade.initialize();
        TestBed.tick();

        expect(facade.lastCompletedWeightGoal()?.id).toBe('latest');
    });

    it('keeps current weight independent from the entries selected for the chart range', () => {
        weightEntriesService.getPageSummary.mockReturnValue(of(createWeightPageSummary(INDEPENDENT_LATEST_WEIGHT)));

        facade.initialize();
        TestBed.tick();

        expect(facade.entriesDescending()[0]?.weightKg).toBe(INDEPENDENT_LATEST_WEIGHT);
        expect(facade.latestWeight()).toBe(INDEPENDENT_LATEST_WEIGHT);
        expect(facade.latestWeightDate()).toBe('2026-05-10T00:00:00Z');
    });
});

describe('WeightHistoryFacade measurement boundary', () => {
    it.each(['metric', 'imperial'] as const)('preserves precise stored weight when saving an unchanged %s edit', system => {
        const preciseWeight = 75.25;
        measurements.setSystem(system);
        const entry = {
            revision: 'original-revision',
            id: entityId<'weight-entry'>('precise'),
            userId: entityId<'user'>('u'),
            date: calendarDate('2026-04-02'),
            weightKg: preciseWeight,
        };
        facade.startEdit(entry);
        expect(Number(facade.formModel().weight)).toBe(system === 'metric' ? preciseWeight : measurements.displayWeight(preciseWeight, 2));
        facade.submit();
        expect(weightEntriesService.update).toHaveBeenCalledWith(
            'precise',
            expect.objectContaining({ weightKg: preciseWeight }),
            'original-revision',
        );
    });
    it('converts imperial form input to the canonical API value', () => {
        measurements.setSystem('imperial');
        facade.formModel.set({ date: '2026-04-02', weight: '162.7' });

        facade.submit();

        expect(weightEntriesService.create).toHaveBeenCalledWith({
            date: calendarDate('2026-04-02T00:00:00.000Z'),
            weightKg: UPDATED_ENTRY_WEIGHT,
        });
    });
});

describe('WeightHistoryFacade delete failure', () => {
    it('retains the entry, suppresses pending duplicates and allows retry', () => {
        const entry = {
            revision: 'original-revision',
            id: entityId<'weight-entry'>('delete-test'),
            userId: entityId<'user'>('u'),
            date: calendarDate('2026-04-02'),
            weightKg: 75,
        };
        facade.entries.set([entry]);
        const request = new Subject<void>();
        weightEntriesService.remove.mockReturnValue(request);
        facade.deleteEntry(entry);
        facade.deleteEntry(entry);
        expect(weightEntriesService.remove).toHaveBeenCalledTimes(1);
        request.error(new Error('Unavailable'));
        expect(facade.deleteError()).toBe('WEIGHT_HISTORY.ERROR_DELETE_ENTRY');
        expect(facade.entries()).toEqual([entry]);
        expect(facade.isSaving()).toBe(false);
        weightEntriesService.remove.mockReturnValue(of(undefined));
        facade.deleteEntry(entry);
        expect(weightEntriesService.remove).toHaveBeenCalledTimes(2);
        expect(facade.deleteError()).toBeNull();
    });
});

describe('WeightHistoryFacade goal failures', () => {
    it('preserves a goal draft on failed save and reports failed cancellation', () => {
        const original = facade.weightGoal();
        facade.desiredWeightModel.set({ weight: '70.25' });
        userService.updateWeightGoal.mockReturnValue(throwError(() => new Error('Unavailable')));
        facade.saveDesiredWeight();
        expect(facade.goalActionError()).toBe('WEIGHT_HISTORY.ERROR_SAVE_GOAL');
        expect(facade.desiredWeightModel().weight).toBe('70.25');
        expect(facade.weightGoal()).toEqual(original);
        expect(facade.isDesiredWeightSaving()).toBe(false);
        facade.cancelWeightGoal();
        expect(facade.goalActionError()).toBe('WEIGHT_HISTORY.ERROR_CANCEL_GOAL');
        expect(facade.weightGoal()).toEqual(original);
        expect(facade.desiredWeightSaveVersion()).toBe(0);
    });
});

describe('WeightHistoryFacade entries', () => {
    it('submits a new entry and reloads the list', async () => {
        facade.initialize();
        TestBed.tick();
        weightEntriesService.getPageSummary.mockClear();
        weightEntriesService.getSummary.mockClear();

        facade.formModel.set({
            date: '2026-04-02',
            weight: '73.8',
        });

        facade.submit();

        expect(weightEntriesService.create).toHaveBeenCalledWith({
            date: calendarDate('2026-04-02T00:00:00.000Z'),
            weightKg: UPDATED_ENTRY_WEIGHT,
        });
        await vi.waitFor(() => {
            expect(weightEntriesService.getPageSummary).toHaveBeenCalledTimes(1);
        });
    });

    it('does not submit invalid form', () => {
        facade.formModel.set({
            date: '',
            weight: '',
        });

        facade.submit();

        expect(weightEntriesService.create).not.toHaveBeenCalled();
        expect(weightEntriesService.update).not.toHaveBeenCalled();
        expect(facade.form().touched()).toBe(true);
    });

    it('shows duplicate date error when entry already exists', async () => {
        weightEntriesService.create.mockReturnValueOnce(throwError(() => ({ error: { error: 'WeightEntry.AlreadyExists' } })));
        facade.formModel.set({
            date: '2026-04-02',
            weight: '73.8',
        });

        facade.submit();

        await vi.waitFor(() => {
            expect(facade.entryError()).toBe('WEIGHT_HISTORY.ERROR_DUPLICATE_DATE');
        });
        expect(weightEntriesService.getEntries).not.toHaveBeenCalled();
        expect(weightEntriesService.getSummary).not.toHaveBeenCalled();
    });
});

describe('WeightHistoryFacade entry editing', () => {
    it('switches to edit mode and updates the existing entry', async () => {
        const entry = {
            revision: 'original-revision',
            id: entityId<'weight-entry'>('entry-1'),
            userId: entityId<'user'>('user-1'),
            date: calendarDate('2026-04-01T00:00:00Z'),
            weightKg: 74.2,
        };

        facade.startEdit(entry);
        facade.submit();

        await vi.waitFor(() => {
            expect(facade.isEditing()).toBe(false);
        });
        expect(weightEntriesService.update).toHaveBeenCalledWith(
            'entry-1',
            {
                date: calendarDate('2026-04-01T00:00:00.000Z'),
                weightKg: 74.2,
            },
            'original-revision',
        );
    });

    it('cancels editing and restores latest weight in the form', () => {
        const entry = {
            revision: 'original-revision',
            id: entityId<'weight-entry'>('entry-1'),
            userId: entityId<'user'>('user-1'),
            date: calendarDate('2026-04-01T00:00:00Z'),
            weightKg: 74.2,
        };
        facade.entries.set([
            entry,
            {
                revision: 'original-revision',
                id: entityId<'weight-entry'>('entry-2'),
                userId: entityId<'user'>('user-1'),
                date: calendarDate('2026-05-01T00:00:00Z'),
                weightKg: 73.1,
            },
        ]);
        facade.latestEntry.set({
            revision: 'original-revision',
            id: entityId<'weight-entry'>('entry-2'),
            userId: entityId<'user'>('user-1'),
            date: calendarDate('2026-05-01T00:00:00Z'),
            weightKg: 73.1,
        });

        facade.startEdit(entry);
        facade.cancelEdit();

        expect(facade.isEditing()).toBe(false);
        expect(facade.formModel().weight).toBe('73.1');
    });

    it('deletes entry and exits edit mode when edited entry is removed', () => {
        const entry = {
            revision: 'original-revision',
            id: entityId<'weight-entry'>('entry-1'),
            userId: entityId<'user'>('user-1'),
            date: calendarDate('2026-04-01T00:00:00Z'),
            weightKg: 74.2,
        };
        facade.startEdit(entry);

        facade.deleteEntry(entry);

        expect(weightEntriesService.remove).toHaveBeenCalledWith('entry-1', 'original-revision');
        expect(facade.isEditing()).toBe(false);
        TestBed.tick();
        expect(weightEntriesService.getPageSummary).toHaveBeenCalledTimes(1);
    });
});

describe('WeightHistoryFacade ranges', () => {
    it('keeps recent entries independent from the selected chart range', () => {
        facade.initialize();
        TestBed.tick();
        const recentEntries = facade.entries();
        weightEntriesService.getPageSummary.mockClear();

        facade.changeRange('quarter');
        TestBed.tick();

        expect(weightEntriesService.getPageSummary).not.toHaveBeenCalled();
        expect(weightEntriesService.getSummary).toHaveBeenCalledTimes(1);
        expect(facade.entries()).toEqual(recentEntries);
    });

    it('ignores unsupported range values', () => {
        facade.changeRange('decade');

        expect(facade.selectedRange()).toBe('month');
    });

    it('initializes default custom range when custom range is selected', () => {
        facade.changeRange('custom');

        expect(facade.selectedRange()).toBe('custom');
        expect(facade.customRangeModel().range?.start).toBeInstanceOf(Date);
        expect(facade.customRangeModel().range?.end).toBeInstanceOf(Date);
    });
});

describe('WeightHistoryFacade desired weight', () => {
    it('keeps an edited goal when the pending summary returns and saves the draft', () => {
        const draftWeightKg = 74.5;
        const pending = new Subject<ReturnType<typeof createWeightPageSummary>>();
        weightEntriesService.getPageSummary.mockReturnValue(pending);
        facade.initialize();
        TestBed.tick();

        facade.desiredWeightForm.weight().value.set('74,5');
        facade.desiredWeightForm.weight().markAsDirty();
        pending.next(createWeightPageSummary());
        pending.complete();
        TestBed.tick();

        expect(facade.desiredWeightKg()).toBe(TARGET_WEIGHT);
        expect(facade.desiredWeightForm.weight().value()).toBe('74,5');
        facade.saveDesiredWeight();
        expect(userService.updateWeightGoal).toHaveBeenCalledWith(draftWeightKg, undefined);
    });

    it('starts a reopened editor from the saved goal and clears discarded field state', () => {
        facade.initialize();
        TestBed.tick();
        facade.desiredWeightForm.weight().value.set('74,5');
        facade.desiredWeightForm.weight().markAsDirty();

        facade.resetDesiredWeightDraft();

        expect(facade.desiredWeightForm.weight().value()).toBe(String(TARGET_WEIGHT));
        expect(facade.desiredWeightForm().dirty()).toBe(false);
    });

    it('keeps cancellation tied to the edited target after a background refresh', () => {
        facade.initialize();
        TestBed.tick();
        facade.desiredWeightForm.weight().value.set('74,5');
        facade.desiredWeightForm.weight().markAsDirty();
        const page = createWeightPageSummary();
        weightEntriesService.getPageSummary.mockReturnValueOnce(
            of({ ...page, goal: { ...page.goal, desiredWeightKg: UPDATED_TARGET_WEIGHT, revision: 'replacement' } }),
        );
        facade.retryPageLoad();
        TestBed.tick();
        expect(facade.weightGoal().revision).toBe('replacement');

        userService.updateWeightGoal.mockReturnValueOnce(throwError(() => new Error('Conflict')));
        facade.cancelWeightGoal();

        expect(userService.updateWeightGoal).toHaveBeenCalledExactlyOnceWith(null, 'original-goal');
        expect(facade.desiredWeightForm.weight().value()).toBe('74,5');
    });

    it('saves desired weight after validation', () => {
        facade.initialize();
        TestBed.tick();
        weightEntriesService.getPageSummary.mockReturnValue(
            of({
                ...createWeightPageSummary(),
                goal: { desiredWeightKg: UPDATED_TARGET_WEIGHT, startWeightKg: 75, startedAtUtc: '2026-01-01T00:00:00Z' },
            }),
        );
        facade.desiredWeightModel.set({ weight: `${UPDATED_TARGET_WEIGHT}` });

        facade.saveDesiredWeight();

        expect(userService.updateWeightGoal).toHaveBeenCalledWith(UPDATED_TARGET_WEIGHT, 'original-goal');
        expect(facade.desiredWeightKg()).toBe(UPDATED_TARGET_WEIGHT);
        expect(facade.desiredWeightModel().weight).toBe(`${UPDATED_TARGET_WEIGHT}`);
    });

    it('cancels the active goal without form validation', () => {
        userService.updateWeightGoal.mockReturnValue(of({ desiredWeightKg: null, startWeightKg: null, startedAtUtc: null }));

        weightEntriesService.getPageSummary.mockReturnValue(
            of({ ...createWeightPageSummary(), goal: { desiredWeightKg: null, startWeightKg: null, startedAtUtc: null } }),
        );
        facade.cancelWeightGoal();

        expect(userService.updateWeightGoal).toHaveBeenCalledWith(null, undefined);
        expect(facade.weightGoal()).toEqual({ desiredWeightKg: null, startWeightKg: null, startedAtUtc: null });
        expect(facade.desiredWeightModel().weight).toBe('');
    });
});

function createWeightEntriesServiceMock(): typeof weightEntriesService {
    return {
        getPageSummary: vi.fn().mockReturnValue(of(createWeightPageSummary())),
        getLatest: vi.fn().mockReturnValue(
            of({
                revision: 'original-revision',
                id: entityId<'weight-entry'>('entry-1'),
                userId: entityId<'user'>('user-1'),
                date: calendarDate('2026-04-01T00:00:00Z'),
                weightKg: 74.2,
            }),
        ),
        getHistoryPage: vi.fn().mockReturnValue(of([])),
        getEntries: vi.fn().mockReturnValue(
            of([
                {
                    revision: 'original-revision',
                    id: entityId<'weight-entry'>('entry-1'),
                    userId: entityId<'user'>('user-1'),
                    date: calendarDate('2026-04-01T00:00:00Z'),
                    weightKg: 74.2,
                },
                {
                    revision: 'original-revision',
                    id: entityId<'weight-entry'>('entry-2'),
                    userId: entityId<'user'>('user-1'),
                    date: calendarDate('2026-03-30T00:00:00Z'),
                    weightKg: 75.1,
                },
            ]),
        ),
        getSummary: vi.fn().mockReturnValue(
            of([
                {
                    startDate: calendarDate('2026-04-01T00:00:00Z'),
                    endDate: calendarDate('2026-04-01T23:59:59Z'),
                    averageWeightKg: 74.2,
                },
            ]),
        ),
        create: vi.fn().mockReturnValue(
            of({
                revision: 'original-revision',
                id: entityId<'weight-entry'>('entry-3'),
                userId: entityId<'user'>('user-1'),
                date: calendarDate('2026-04-02T00:00:00Z'),
                weightKg: UPDATED_ENTRY_WEIGHT,
            }),
        ),
        update: vi.fn().mockReturnValue(
            of({
                revision: 'original-revision',
                id: entityId<'weight-entry'>('entry-1'),
                userId: entityId<'user'>('user-1'),
                date: calendarDate('2026-04-01T00:00:00Z'),
                weightKg: 74.2,
            }),
        ),
        remove: vi.fn().mockReturnValue(of(void 0)),
    };
}

function createWeightPageSummary(latestWeight = LATEST_WEIGHT): WeightHistoryPageSummary {
    const latest = {
        revision: 'original-revision',
        id: entityId<'weight-entry'>('entry-1'),
        userId: entityId<'user'>('user-1'),
        date: calendarDate(latestWeight === INDEPENDENT_LATEST_WEIGHT ? '2026-05-10T00:00:00Z' : '2026-04-01T00:00:00Z'),
        weightKg: latestWeight,
    };
    return {
        latest,
        entries: [
            latest,
            {
                revision: 'original-revision',
                id: entityId<'weight-entry'>('entry-2'),
                userId: entityId<'user'>('user-1'),
                date: calendarDate('2026-03-30T00:00:00Z'),
                weightKg: 75.1,
            },
        ],
        summary: [
            { startDate: calendarDate('2026-04-01T00:00:00Z'), endDate: calendarDate('2026-04-01T23:59:59Z'), averageWeightKg: 74.2 },
        ],
        heightCm: 180,
        goal: {
            revision: 'original-goal',
            desiredWeightKg: TARGET_WEIGHT,
            startWeightKg: 75,
            startedAtUtc: utcInstant('2026-01-01T00:00:00Z'),
        },
        goalHistory: [],
    };
}

describe('Measurement revisions and current values', () => {
    it('keeps the current measurement independent of future history rows', () => {
        const page = createWeightPageSummary();
        weightEntriesService.getPageSummary.mockReturnValue(of({ ...page, latest: null }));
        facade.initialize();
        TestBed.tick();
        expect(facade.entries()).toEqual(page.entries);
        expect(facade.latestWeight()).toBeNull();
    });

    it('reloads the latest entry after a stale deletion without deleting the replacement', () => {
        const page = createWeightPageSummary();
        const original = requiredItem(page.entries, 0);
        const updated = { ...original, revision: 'new-revision' };
        weightEntriesService.getPageSummary.mockReturnValue(of({ ...page, latest: updated, entries: [updated] }));
        weightEntriesService.remove.mockReturnValueOnce(throwError(() => ({ status: 409, error: { error: 'WeightEntry.Changed' } })));

        facade.deleteEntry(original);
        TestBed.tick();

        expect(weightEntriesService.remove).toHaveBeenCalledExactlyOnceWith(original.id, original.revision);
        expect(facade.deleteError()).toBe('WEIGHT_HISTORY.ERROR_ENTRY_CHANGED');
        expect(facade.entries()).toEqual([updated]);
        expect(facade.isSaving()).toBe(false);
    });

    it('reloads after a conflicting edit and keeps the draft tied to its original revision', async () => {
        const page = createWeightPageSummary();
        const original = requiredItem(page.entries, 0);
        const updated = { ...original, revision: 'new-revision' };
        weightEntriesService.getPageSummary.mockReturnValue(of({ ...page, latest: updated, entries: [updated] }));
        weightEntriesService.update.mockReturnValue(throwError(() => ({ status: 409, error: { error: 'WeightEntry.Changed' } })));
        facade.startEdit(original);
        facade.submit();
        await vi.waitFor(() => {
            expect(facade.entryError()).toBe('WEIGHT_HISTORY.ERROR_ENTRY_CHANGED');
        });
        TestBed.tick();
        expect(facade.isEditing()).toBe(true);
        expect(facade.latestEntry()?.revision).toBe('new-revision');
        facade.submit();
        await vi.waitFor(() => {
            expect(weightEntriesService.update).toHaveBeenCalledTimes(2);
        });
        expect(weightEntriesService.update).toHaveBeenLastCalledWith(original.id, expect.anything(), original.revision);
    });
});

describe('Facade boundary regressions', () => {
    it('sends localized decimal as finite canonical number', async () => {
        facade.formModel.set({ date: '2026-04-02', weight: '75,5' });
        facade.submit();
        await vi.waitFor(() => {
            expect(weightEntriesService.create).toHaveBeenCalledWith({ date: calendarDate('2026-04-02T00:00:00.000Z'), weightKg: 75.5 });
        });
    });
    it.each(['not-a-date', '2026-02-30', '2026-13-01'])('rejects invalid calendar date %s', date => {
        facade.formModel.set({ date, weight: '75' });
        facade.submit();
        expect(weightEntriesService.create).not.toHaveBeenCalled();
        expect(facade.isSaving()).toBe(false);
    });
    it.each(['abc', '-1', '0', '100000'])('rejects out-of-range entry %s', value => {
        facade.formModel.set({ date: '2026-04-02', weight: value });
        facade.submit();
        expect(weightEntriesService.create).not.toHaveBeenCalled();
        expect(facade.form().touched()).toBe(true);
    });
    it('initializes once and handles an empty page', () => {
        weightEntriesService.getPageSummary.mockReturnValue(
            of({
                ...createWeightPageSummary(),
                entries: [],
                latest: null,
                summary: [],
                heightCm: null,
                goal: { desiredWeightKg: null, startWeightKg: null, startedAtUtc: null },
            }),
        );
        facade.initialize();
        facade.initialize();
        TestBed.tick();
        expect(weightEntriesService.getPageSummary).toHaveBeenCalledTimes(1);
        expect(facade.latestWeight()).toBeNull();
        expect(facade.latestWeightDate()).toBeNull();
        expect(facade.formModel().weight).toBe('');
        expect(facade.bmiViewModel()).toBeNull();
        expect(facade.chartPoints()).toEqual([]);
        expect(facade.hasCompletedWeightGoals()).toBe(false);
    });
    it('keeps pending save open and preserves edit input on failure', async () => {
        const pending = new Subject<unknown>();
        weightEntriesService.update.mockReturnValue(pending);
        facade.startEdit({
            revision: 'original-revision',
            id: entityId<'weight-entry'>('editing'),
            userId: entityId<'user'>('u'),
            date: calendarDate('2026-04-02'),
            weightKg: 75,
        });
        facade.submit();
        expect(facade.isSaving()).toBe(true);
        expect(facade.entrySaveVersion()).toBe(0);
        pending.error(new Error('offline'));
        await vi.waitFor(() => {
            expect(facade.entryError()).toBe('WEIGHT_HISTORY.ERROR_SAVE_ENTRY');
        });
        expect(facade.isSaving()).toBe(false);
        expect(facade.isEditing()).toBe(true);
        expect(facade.formModel()).toEqual({ date: '2026-04-02', weight: '75' });
        expect(facade.entrySaveVersion()).toBe(0);
    });
    it('refreshes only the displayed range after a non-month mutation', async () => {
        facade.initialize();
        TestBed.tick();
        facade.changeRange('year');
        TestBed.tick();
        weightEntriesService.getSummary.mockClear();
        facade.formModel.set({ date: '2026-04-02', weight: '75' });
        facade.submit();
        await vi.waitFor(() => {
            expect(facade.entrySaveVersion()).toBe(1);
        });
        expect(weightEntriesService.getPageSummary).toHaveBeenCalledTimes(2);
        expect(weightEntriesService.getSummary).not.toHaveBeenCalled();
    });
});
describe('Facade editing and goal boundaries', () => {
    it('preserves edited value when background page refresh completes', () => {
        const pending = new Subject<ReturnType<typeof createWeightPageSummary>>();
        weightEntriesService.getPageSummary.mockReturnValue(pending);
        facade.initialize();
        facade.startEdit({
            revision: 'original-revision',
            id: entityId<'weight-entry'>('editing'),
            userId: entityId<'user'>('u'),
            date: calendarDate('2026-04-02'),
            weightKg: 80,
        });
        pending.next(createWeightPageSummary());
        pending.complete();
        TestBed.tick();
        expect(facade.formModel().weight).toBe('80');
        expect(facade.isLoading()).toBe(false);
        expect(facade.isSummaryLoading()).toBe(false);
    });
    it('converts edited canonical data and goal when units change', () => {
        facade.initialize();
        TestBed.tick();
        const entry = {
            revision: 'original-revision',
            id: entityId<'weight-entry'>('old-outside-preview'),
            userId: entityId<'user'>('u'),
            date: calendarDate('2020-01-01'),
            weightKg: 90,
        };
        facade.startEdit(entry);
        measurements.setSystem('imperial');
        TestBed.tick();
        expect(Number(facade.formModel().weight)).toBe(measurements.displayWeight(entry.weightKg, 2));
        expect(Number(facade.desiredWeightModel().weight)).toBe(measurements.displayWeight(facade.desiredWeightKg() ?? 0, 2));
        measurements.setSystem('metric');
        TestBed.tick();
        expect(Number(facade.formModel().weight)).toBe(entry.weightKg);
    });
    it.each(['abc', '-1', '100000'])('does not save invalid goal %s', value => {
        facade.desiredWeightModel.set({ weight: value });
        facade.saveDesiredWeight();
        expect(userService.updateWeightGoal).not.toHaveBeenCalled();
        expect(facade.isDesiredWeightSaving()).toBe(false);
    });
    it('treats blank goal as cancellation and converts comma decimals', () => {
        facade.desiredWeightModel.set({ weight: '  ' });
        facade.saveDesiredWeight();
        expect(userService.updateWeightGoal).toHaveBeenLastCalledWith(null, undefined);
        facade.desiredWeightModel.set({ weight: '75,5' });
        facade.saveDesiredWeight();
        expect(userService.updateWeightGoal).toHaveBeenLastCalledWith(FIXTURE_LOCALIZED_DECIMAL, undefined);
        expect(facade.desiredWeightSaveVersion()).toBe(2);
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
        const pending = new Subject<ReturnType<typeof createWeightPageSummary>>();
        weightEntriesService.getPageSummary.mockReturnValue(pending);
        facade.initialize();
        expect(facade.isLoading()).toBe(true);
        TestBed.resetTestingModule();
        expect(pending.observed).toBe(false);
        expect(facade.isLoading()).toBe(false);
    });
});

describe('Form actions, period readiness and goal lifecycle', () => {
    it('saves through the configured Signal Forms action', async () => {
        facade.formModel.set({ date: '2026-04-02', weight: '75,5' });
        await submit(facade.form);
        expect(weightEntriesService.create).toHaveBeenCalledWith({
            date: calendarDate('2026-04-02T00:00:00.000Z'),
            weightKg: FIXTURE_LOCALIZED_DECIMAL,
        });
        expect(facade.entrySaveVersion()).toBe(1);
    });
    it('waits for both custom dates and avoids duplicate requests for the same range', () => {
        facade.initialize();
        TestBed.tick();
        weightEntriesService.getSummary.mockClear();
        facade.selectedRange.set('custom');
        facade.customRangeModel.set({ range: { start: new Date('2026-01-01T12:00:00'), end: null } });
        TestBed.tick();
        expect(weightEntriesService.getSummary).not.toHaveBeenCalled();
        facade.customRangeModel.set({ range: { start: new Date('2026-01-01T12:00:00'), end: new Date('2026-01-07T12:00:00') } });
        TestBed.tick();
        expect(weightEntriesService.getSummary).toHaveBeenCalledOnce();
        facade.customRangeModel.set({ ...facade.customRangeModel() });
        TestBed.tick();
        expect(weightEntriesService.getSummary).toHaveBeenCalledOnce();
    });
});

describe('Goal lifecycle', () => {
    it('keeps cancellation pending until the server acknowledges it', () => {
        facade.initialize();
        TestBed.tick();
        const pending = new Subject<{ desiredWeightKg: null; startWeightKg: null; startedAtUtc: null }>();
        userService.updateWeightGoal.mockReturnValue(pending);
        weightEntriesService.getPageSummary.mockReturnValue(
            of({ ...createWeightPageSummary(), goal: { desiredWeightKg: null, startWeightKg: null, startedAtUtc: null } }),
        );
        facade.cancelWeightGoal();
        expect(facade.isDesiredWeightSaving()).toBe(true);
        expect(facade.desiredWeightSaveVersion()).toBe(0);
        pending.next({ desiredWeightKg: null, startWeightKg: null, startedAtUtc: null });
        pending.complete();
        TestBed.tick();
        expect(facade.isDesiredWeightSaving()).toBe(false);
        expect(facade.desiredWeightKg()).toBeNull();
        expect(facade.desiredWeightModel().weight).toBe('');
        expect(facade.desiredWeightSaveVersion()).toBe(1);
        expect(userService.getWeightGoalHistory).not.toHaveBeenCalled();
        expect(weightEntriesService.getPageSummary).toHaveBeenCalledTimes(2);
    });
    it('identifies completed goals without treating the active goal as completed', () => {
        const active: WeightGoalHistoryItem = {
            id: entityId<'weight-goal'>('active'),
            targetWeightKg: 75,
            startWeightKg: 80,
            endWeightKg: null,
            startedAtUtc: utcInstant('2026-01-01'),
            endedAtUtc: null,
            status: 'Active' as const,
        };
        const completed: WeightGoalHistoryItem = {
            ...active,
            id: entityId<'weight-goal'>('completed'),
            status: 'Cancelled' as const,
            endedAtUtc: utcInstant('2026-02-01'),
        };
        facade.weightGoalHistory.set([active]);
        expect(facade.hasCompletedWeightGoals()).toBe(false);
        expect(facade.lastCompletedWeightGoal()).toBeNull();
        facade.weightGoalHistory.set([active, completed]);
        expect(facade.hasCompletedWeightGoals()).toBe(true);
        expect(facade.lastCompletedWeightGoal()).toEqual(completed);
    });
    it('resets editing when the edited record is deleted', () => {
        const entry = {
            revision: 'original-revision',
            id: entityId<'weight-entry'>('editing'),
            userId: entityId<'user'>('u'),
            date: calendarDate('2026-04-02'),
            weightKg: 80,
        };
        facade.startEdit(entry);
        facade.deleteEntry(entry);
        expect(facade.isEditing()).toBe(false);
        expect(weightEntriesService.remove).toHaveBeenCalledWith(entry.id, 'original-revision');
    });
});

describe('Summary and display resets', () => {
    it('refreshes the calendar month when returning from another period', () => {
        facade.initialize();
        TestBed.tick();
        facade.changeRange('year');
        TestBed.tick();
        const points = [{ startDate: calendarDate('2026-04-01'), endDate: calendarDate('2026-04-01'), averageWeightKg: 80 }];
        weightEntriesService.getSummary.mockReturnValue(of(points));
        facade.changeRange('month');
        TestBed.tick();
        expect(facade.summaryPoints()).toEqual(points);
    });
    it('clears edit input when no latest measurement exists', () => {
        facade.cancelEdit();
        expect(facade.formModel().weight).toBe('');
        measurements.setSystem('imperial');
        TestBed.tick();
        expect(facade.formModel().weight).toBe('');
    });
});

it('forwards history cursors only when requested by the dialog', () => {
    facade.initialize();
    expect(userService.getWeightGoalHistoryPage).not.toHaveBeenCalled();
    facade.getGoalHistoryPage('next').subscribe();
    expect(userService.getWeightGoalHistoryPage).toHaveBeenCalledWith('next');
});

describe('Goal validation feedback', () => {
    it.each(['0', '-1', 'abc', '501'])('exposes invalid target %s and avoids saving it', value => {
        facade.desiredWeightModel.set({ weight: value });
        expect(facade.desiredWeightForm.weight().invalid()).toBe(true);
        expect(
            facade.desiredWeightForm
                .weight()
                .errors()
                .some(error => error.kind === 'goalRange'),
        ).toBe(true);
        facade.saveDesiredWeight();
        expect(userService.updateWeightGoal).not.toHaveBeenCalled();
        facade.desiredWeightModel.set({ weight: '72,5' });
        expect(facade.desiredWeightForm.weight().invalid()).toBe(false);
    });
});

describe('WeightHistoryFacade loading recovery', () => {
    it('recovers a failed page refresh without repeating a successful deletion', () => {
        facade.initialize();
        TestBed.tick();
        facade.changeRange('year');
        TestBed.tick();
        const entry = requiredItem(facade.entries(), 0);
        const recoveredPoints = [
            { startDate: calendarDate('2026-04-02T00:00:00Z'), endDate: calendarDate('2026-04-02T23:59:59Z'), averageWeightKg: 75 },
        ];
        weightEntriesService.getPageSummary.mockReturnValueOnce(throwError(() => new Error('Month refresh unavailable')));
        facade.deleteEntry(entry);
        TestBed.tick();
        expect(weightEntriesService.remove).toHaveBeenCalledExactlyOnceWith(entry.id, 'original-revision');
        expect(facade.pageLoadError()).toBe(true);
        expect(facade.deleteError()).toBeNull();
        weightEntriesService.getPageSummary.mockReturnValueOnce(of({ ...createWeightPageSummary(), summary: recoveredPoints }));
        facade.retryPageLoad();
        TestBed.tick();
        expect(facade.pageLoadError()).toBe(false);
        expect(facade.summaryPoints()).toEqual(recoveredPoints);
        expect(weightEntriesService.remove).toHaveBeenCalledTimes(1);
    });

    it('recovers initial failure and suppresses duplicate pending retries', () => {
        weightEntriesService.getPageSummary.mockReturnValueOnce(throwError(() => new Error('Unavailable')));
        facade.initialize();
        TestBed.tick();
        expect(facade.pageLoadError()).toBe(true);
        expect(facade.isLoading()).toBe(false);
        const pending = new Subject<never>();
        weightEntriesService.getPageSummary.mockReturnValueOnce(pending);
        facade.retryPageLoad();
        facade.retryPageLoad();
        TestBed.tick();
        expect(weightEntriesService.getPageSummary).toHaveBeenCalledTimes(2);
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
        weightEntriesService.getSummary.mockReturnValueOnce(throwError(() => new Error('Unavailable')));
        facade.changeRange('week');
        TestBed.tick();
        expect(facade.summaryLoadError()).toBe(true);
        expect(facade.entries()).toEqual(entries);
        const filters: unknown = weightEntriesService.getSummary.mock.calls.at(-1)?.[0];
        facade.retrySummaryLoad();
        expect(weightEntriesService.getSummary).toHaveBeenLastCalledWith(filters);
        expect(facade.summaryLoadError()).toBe(false);
        expect(facade.selectedRange()).toBe('week');
    });
});

describe('WeightHistoryFacade pending entry edits', () => {
    it('locks the date and measurement until failure and retains the draft for retry', async () => {
        const draft = { date: '2026-04-02', weight: '75.5' };
        facade.formModel.set(draft);
        const request = new Subject<never>();
        weightEntriesService.create.mockReturnValue(request);
        facade.submit();
        TestBed.tick();
        expect(facade.form.date().disabled()).toBe(true);
        expect(facade.form.weight().disabled()).toBe(true);
        facade.submit();
        expect(weightEntriesService.create).toHaveBeenCalledOnce();
        request.error(new Error('Unavailable'));
        TestBed.tick();
        expect(facade.form.date().disabled()).toBe(false);
        expect(facade.form.weight().disabled()).toBe(false);
        expect(facade.formModel()).toEqual(draft);
        await vi.waitFor(() => {
            expect(facade.entryError()).toBe('WEIGHT_HISTORY.ERROR_SAVE_ENTRY');
        });
    });
});

describe('Weight goal pending draft', () => {
    it('locks the target until failure and preserves the draft for retry', () => {
        facade.desiredWeightModel.set({ weight: '70.5' });
        const pending = new Subject<never>();
        userService.updateWeightGoal.mockReturnValueOnce(pending);
        facade.saveDesiredWeight();
        TestBed.tick();
        expect(facade.desiredWeightForm.weight().disabled()).toBe(true);
        facade.saveDesiredWeight();
        facade.cancelWeightGoal();
        expect(userService.updateWeightGoal).toHaveBeenCalledTimes(1);
        pending.error(new Error('Unavailable'));
        TestBed.tick();
        expect(facade.desiredWeightForm.weight().disabled()).toBe(false);
        expect(facade.desiredWeightModel()).toEqual({ weight: '70.5' });
        expect(facade.goalActionError()).toBe('WEIGHT_HISTORY.ERROR_SAVE_GOAL');
    });
});

describe('WeightHistoryFacade page request ownership', () => {
    it('keeps an in-progress entry edit when a refreshed page arrives', () => {
        const original = createWeightPageSummary();
        facade.initialize();
        TestBed.tick();
        const refreshed = new Subject<ReturnType<typeof createWeightPageSummary>>();
        weightEntriesService.getPageSummary.mockReturnValueOnce(refreshed);
        facade.retryPageLoad();
        TestBed.tick();
        facade.startEdit(requiredItem(original.entries, 0));
        facade.formModel.update(form => ({ ...form, weight: '76.25' }));
        const draft = facade.formModel();

        refreshed.next(original);
        refreshed.complete();

        expect(facade.isEditing()).toBe(true);
        expect(facade.formModel()).toEqual(draft);
        expect(facade.entries()).toEqual(original.entries);
        expect(facade.isLoading()).toBe(false);
    });

    it.each(['success', 'error'] as const)('discards a page %s superseded by a measurement deletion', outcome => {
        const earlier = new Subject<ReturnType<typeof createWeightPageSummary>>();
        const refreshed = new Subject<ReturnType<typeof createWeightPageSummary>>();
        const original = createWeightPageSummary();
        weightEntriesService.getPageSummary.mockReturnValueOnce(earlier).mockReturnValueOnce(refreshed);
        facade.initialize();
        TestBed.tick();
        expect(earlier.observed).toBe(true);

        facade.deleteEntry(requiredItem(original.entries, 0));
        expect(weightEntriesService.remove).toHaveBeenCalledWith(requiredItem(original.entries, 0).id, 'original-revision');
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

describe('WeightHistoryFacade stale chart responses', () => {
    it('keeps the latest period after an older success arrives', () => {
        facade.initialize();
        TestBed.tick();
        const points = [{ ...createWeightPageSummary().summary[0], averageWeightKg: UPDATED_ENTRY_WEIGHT }];
        const older = new Subject<typeof points>();
        const newer = new Subject<typeof points>();
        weightEntriesService.getSummary.mockReturnValueOnce(older).mockReturnValueOnce(newer);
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

describe('WeightHistoryFacade summary request replacement', () => {
    it.each(['success', 'error'] as const)('ignores an obsolete summary %s before the previous subscription is torn down', outcome => {
        facade.initialize();
        TestBed.tick();
        const previous = facade.summaryPoints();
        const older = new Subject<typeof previous>();
        weightEntriesService.getSummary.mockReturnValueOnce(older);
        facade.changeRange('year');
        TestBed.tick();
        expect(older.observed).toBe(true);

        const page = new Subject<ReturnType<typeof createWeightPageSummary>>();
        weightEntriesService.getPageSummary.mockReturnValueOnce(page);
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
        const current = createWeightPageSummary();
        page.next(current);
        page.complete();
        expect(facade.summaryPoints()).toEqual(current.summary);
        expect(facade.isSummaryLoading()).toBe(false);
    });
});

describe('WeightHistoryFacade summary recovery during period changes', () => {
    it('ignores an older error and completion while the latest period is loading', () => {
        facade.initialize();
        TestBed.tick();
        const previous = facade.summaryPoints();
        const older = new Subject<typeof previous>();
        const previousPeriod = facade.chartPeriod();
        const newer = new Subject<typeof previous>();
        weightEntriesService.getSummary.mockReturnValueOnce(older).mockReturnValueOnce(newer);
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
        const page = new Subject<WeightHistoryPageSummary>();
        weightEntriesService.getPageSummary.mockReturnValueOnce(page);
        facade.initialize();
        TestBed.tick();
        const points = [{ ...createWeightPageSummary().summary[0], averageWeightKg: UPDATED_ENTRY_WEIGHT }];
        weightEntriesService.getSummary.mockReturnValueOnce(of(points));
        facade.changeRange('week');
        TestBed.tick();
        page.next(createWeightPageSummary());
        page.complete();
        expect(facade.summaryPoints()).toEqual(points);
        expect(facade.entries()).toEqual(createWeightPageSummary().entries);
    });
});

describe('WeightHistoryFacade calendar month ownership', () => {
    it('retains the newer calendar month summary when the initial page response arrives late', () => {
        const initial = createWeightPageSummary();
        const page = new Subject<WeightHistoryPageSummary>();
        const freshMonth = [{ ...initial.summary[0], averageWeightKg: UPDATED_ENTRY_WEIGHT }];
        weightEntriesService.getPageSummary.mockReturnValueOnce(page);
        weightEntriesService.getSummary.mockReturnValueOnce(of([])).mockReturnValueOnce(of(freshMonth));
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
        const initial = createWeightPageSummary();
        const page = new Subject<WeightHistoryPageSummary>();
        const pendingMonth = new Subject<(typeof initial)['summary']>();
        weightEntriesService.getPageSummary.mockReturnValueOnce(page);
        weightEntriesService.getSummary.mockReturnValueOnce(of([])).mockReturnValueOnce(pendingMonth);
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

describe('Weight history calendar and drafts', () => {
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
        expect(weightEntriesService.getSummary).toHaveBeenLastCalledWith({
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
        expect(facade.formModel()).toEqual({ date: '2026-12-27', weight: String(facade.latestWeight()) });
        expect(facade.form().dirty()).toBe(false);
    });

    it('never replaces a typed new measurement with the latest weight on a late initial response', () => {
        const page = new Subject<WeightHistoryPageSummary>();
        weightEntriesService.getPageSummary.mockReturnValueOnce(page);
        facade.initialize();
        TestBed.tick();
        expect(facade.initialLoading()).toBe(true);
        facade.startAdd();
        facade.fillEntryDraft('2026-04-01', '71.5');
        page.next(createWeightPageSummary());
        page.complete();
        TestBed.tick();
        expect(facade.initialLoading()).toBe(false);
        expect(facade.formModel()).toEqual({ date: '2026-04-01', weight: '71.5' });
    });
});
describe('Weight history calendar month navigation', () => {
    it('keeps a sparse month local, loads February through leap day and blocks future months', () => {
        today.set(new Date('2024-03-05T12:00:00'));
        facade.initialize();
        TestBed.tick();
        facade.shiftMonth(-1);
        TestBed.tick();
        expect(facade.calendarMonth()).toBe('2024-02-01');
        expect(weightEntriesService.getSummary).toHaveBeenLastCalledWith({
            dateFrom: '2024-02-01T00:00:00.000Z',
            dateTo: '2024-02-29T23:59:59.999Z',
            quantizationDays: 1,
        });
        expect(weightEntriesService.getHistoryPage).not.toHaveBeenCalled();
        facade.shiftMonth(1);
        facade.shiftMonth(1);
        expect(facade.calendarMonth()).toBe('2024-03-01');
        expect(facade.currentRange().end).toEqual(today());
    });

    it('uses a bounded cursor for older months, ignores stale responses and retries load errors', () => {
        today.set(new Date('2026-01-31T12:00:00'));
        const page = createWeightPageSummary();
        const latest = requiredItem(page.entries, 0);
        const lastDay = Date.parse('2026-01-31T00:00:00Z');
        const expectedLimit = 32;
        const entries = Array.from({ length: expectedLimit }, (_, index) => ({
            ...latest,
            date: calendarDate(new Date(lastDay - index * MS_PER_DAY).toISOString()),
        }));
        weightEntriesService.getPageSummary.mockReturnValueOnce(of({ ...page, entries }));
        const pending = new Subject<typeof entries>();
        weightEntriesService.getHistoryPage
            .mockReturnValueOnce(pending)
            .mockReturnValueOnce(throwError(() => new Error('unavailable')))
            .mockReturnValueOnce(of([]));
        facade.initialize();
        TestBed.tick();
        expect(weightEntriesService.getHistoryPage).not.toHaveBeenCalled();
        facade.shiftMonth(-1);
        TestBed.tick();
        expect(weightEntriesService.getHistoryPage).toHaveBeenCalledWith('2025-12-31', expectedLimit);
        expect(facade.calendarLoading()).toBe(true);
        facade.shiftMonth(-1);
        TestBed.tick();
        expect(pending.observed).toBe(false);
        expect(facade.calendarError()).toBe(true);
        facade.retryCalendarLoad();
        TestBed.tick();
        expect(weightEntriesService.getHistoryPage).toHaveBeenLastCalledWith('2025-11-30', expectedLimit);
        expect(facade.calendarError()).toBe(false);
        expect(facade.calendarEntries()).toEqual([]);
    });
});
