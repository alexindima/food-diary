import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { ConfirmDeleteDialogComponent } from '../../../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import { NavigationService } from '../../../../services/navigation.service';
import { UserService } from '../../../../shared/api/user.service';
import { DEVELOPMENT_SCREENS, type DevelopmentScreen } from '../../../../shared/development/development-tools';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { WeightEntrySummaryPoint } from '../../../../shared/models/weight-entry.data';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { WeightEntriesService } from '../../api/weight-entries.service';
import { WeightGoalHistoryDialogComponent } from '../../dialogs/weight-goal-history-dialog/weight-goal-history-dialog';
import type { WeightHistoryEntriesDialogResult } from '../../dialogs/weight-history-entries-dialog/weight-history-entries-dialog';
import { WeightHistoryEntriesDialogComponent } from '../../dialogs/weight-history-entries-dialog/weight-history-entries-dialog';
import { WeightHistoryEntryDialogComponent } from '../../dialogs/weight-history-entry-dialog/weight-history-entry-dialog';
import { WeightHistoryGoalDialogComponent } from '../../dialogs/weight-history-goal-dialog/weight-history-goal-dialog';
import { WeightHistoryFacade } from '../../lib/weight-history.facade';
import { WeightHistoryPageComponent } from './weight-history-page';

const FIXTURE_YEAR = 2026;
const FIXTURE_JUNE_INDEX = 5;
const FIXTURE_CURRENT_MEASUREMENT = 78;
const ENTRY = {
    revision: 'original-revision',
    id: entityId<'weight-entry'>('entry'),
    userId: entityId<'user'>('u'),
    date: calendarDate('2026-06-20'),
    weightKg: 80,
};
async function setupAsync(): Promise<{
    fixture: ComponentFixture<WeightHistoryPageComponent>;
    component: WeightHistoryPageComponent;
    facade: WeightHistoryFacade;
    closed: Subject<WeightHistoryEntriesDialogResult | undefined>;
    open: Mock;
    startTour: Mock;
    navigate: Mock;
    mobile: WritableSignal<boolean>;
    attach: Mock<(screen: DevelopmentScreen) => () => void>;
}> {
    const closed = new Subject<WeightHistoryEntriesDialogResult | undefined>();
    const open = vi.fn().mockReturnValue({ afterClosed: () => closed });
    const startTour = vi.fn();
    const navigate = vi.fn();
    const mobile = signal(false);
    const attach = vi.fn((_screen: DevelopmentScreen) => vi.fn());
    TestBed.configureTestingModule({
        imports: [WeightHistoryPageComponent],
        providers: [
            provideTranslateTesting(),
            { provide: DEVELOPMENT_SCREENS, useValue: { attach } },
            provideRouter([]),
            { provide: CurrentLocalDayService, useValue: { today: signal(new Date('2026-06-21T12:00:00')) } },
            {
                provide: WeightEntriesService,
                useValue: {
                    getPageSummary: vi.fn().mockReturnValue(
                        of({
                            entries: [ENTRY],
                            latest: ENTRY,
                            summary: [],
                            heightCm: 180,
                            goal: { desiredWeightKg: 75, startWeightKg: 100, startedAtUtc: '2026-01-01' },
                            goalHistory: [],
                        }),
                    ),
                    getSummary: vi.fn().mockReturnValue(of([])),
                    remove: vi.fn().mockReturnValue(of(void 0)),
                },
            },
            { provide: UserService, useValue: { user: signal(null) } },
            { provide: FdUiDialogService, useValue: { open } },
            { provide: FdTourService, useValue: { start: startTour } },
            { provide: LocalizedTourDefinitionService, useValue: { build: vi.fn((definition: unknown) => definition) } },
            { provide: NavigationService, useValue: { navigateToHomeAsync: navigate } },
            { provide: ViewportService, useValue: { isMobile: mobile } },
        ],
    });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(WeightHistoryPageComponent);
    fixture.detectChanges();
    fixture.detectChanges();
    return {
        fixture,
        component: fixture.componentInstance,
        facade: fixture.debugElement.injector.get(WeightHistoryFacade),
        closed,
        open,
        startTour,
        navigate,
        mobile,
        attach,
    };
}
let context: Awaited<ReturnType<typeof setupAsync>>;
beforeEach(async () => {
    context = await setupAsync();
});

it('ignores a future date from the calendar without creating a new entry', () => {
    context.component['selectDate']('9999-12-31');
    expect(context.open).not.toHaveBeenCalled();
});

describe('Weight entry navigation action', () => {
    it('opens the owner editor once and consumes the query action', () => {
        const navigation = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        context.fixture.componentRef.setInput('addEntry', 'true');
        context.fixture.detectChanges();
        expect(context.open).toHaveBeenCalledExactlyOnceWith(WeightHistoryEntryDialogComponent, expect.any(Object));
        expect(navigation).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { addEntry: null }, replaceUrl: true }));
        context.fixture.detectChanges();
        expect(context.open).toHaveBeenCalledOnce();
        context.fixture.componentRef.setInput('addEntry', 'false');
        context.fixture.detectChanges();
        expect(context.open).toHaveBeenCalledOnce();
    });
});

describe('Weight history WebMCP screen', () => {
    it('exposes entry identities without measurement values and opens the owner editor', () => {
        const { fixture, facade, open, attach } = context;
        const screen = requiredItem(attach.mock.calls, 0)[0];
        expect(screen.kind).toBe('weight-history');
        expect(screen.read()).toEqual({
            range: facade.currentRange(),
            loading: false,
            error: false,
            entries: [{ id: ENTRY.id, date: ENTRY.date }],
        });
        screen.openDraft?.();
        expect(open).toHaveBeenCalledWith(
            WeightHistoryEntryDialogComponent,
            expect.objectContaining({
                providers: [
                    { provide: WeightHistoryFacade, useValue: facade },
                    { provide: CurrentLocalDayService, useValue: { today: facade.todayDate } },
                ],
            }),
        );
        fixture.destroy();
        expect(requiredItem(attach.mock.results, 0).value).toHaveBeenCalledOnce();
    });
});
describe('Weight history page retry actions', () => {
    it('recovers the failed page through its visible retry button', () => {
        const { fixture, facade } = context;
        const load = vi.spyOn(TestBed.inject(WeightEntriesService), 'getPageSummary');
        const initialLoadCount = load.mock.calls.length;
        load.mockReturnValueOnce(throwError(() => new Error('Page unavailable')));
        facade.retryPageLoad();
        fixture.detectChanges();
        const alert = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[role="alert"]');
        expect(alert?.parentElement?.hidden).toBe(false);
        alert?.parentElement?.querySelector<HTMLButtonElement>('button')?.click();
        fixture.detectChanges();
        expect(facade.pageLoadError()).toBe(false);
        expect(alert?.parentElement?.hidden).toBe(true);
        expect(load).toHaveBeenCalledTimes(initialLoadCount + 2);
    });

    it('retries the selected chart once before repaint and keeps the measurement list visible', () => {
        const { fixture } = context;
        const service = TestBed.inject(WeightEntriesService);
        const load = vi.spyOn(service, 'getSummary');
        const pageLoad = vi.spyOn(service, 'getPageSummary');
        const pageLoadCount = pageLoad.mock.calls.length;
        const pending = new Subject<WeightEntrySummaryPoint[]>();
        load.mockReturnValueOnce(throwError(() => new Error('Chart unavailable'))).mockReturnValueOnce(pending);
        const root = fixture.nativeElement as HTMLElement;
        const week = Array.from(root.querySelectorAll<HTMLButtonElement>('fd-measurement-history-period button')).find(
            button => button.textContent.trim() === 'MEASUREMENT_HISTORY.RANGE_WEEK',
        );
        if (week === undefined) {
            throw new Error('Expected the weekly chart filter');
        }
        week.click();
        TestBed.tick();
        fixture.detectChanges();
        const failedFilters = load.mock.lastCall?.[0];
        expect(week.getAttribute('aria-checked')).toBe('true');
        expect(failedFilters).toBeDefined();
        const banner = root.querySelector<HTMLElement>('fd-measurement-history-chart .empty');
        if (banner === null) {
            throw new Error('Expected the chart error banner');
        }
        expect(banner.hidden).toBe(false);
        const retry = banner.querySelector<HTMLButtonElement>('button');
        expect(retry?.disabled).toBe(false);
        retry?.click();
        retry?.click();
        fixture.detectChanges();
        expect(load.mock.calls.map(([filters]) => filters)).toEqual([failedFilters, failedFilters]);
        expect(banner.isConnected).toBe(false);
        expect(root.querySelector('fd-measurement-history-chart .trend .fd-ui-card')?.getAttribute('aria-busy')).toBe('true');
        expect(root.querySelector('fd-measurement-history-calendar')?.textContent).toContain(String(ENTRY.weightKg));

        const today = calendarDate(formatDateInputValue(context.facade.todayDate()));
        pending.next([{ startDate: today, endDate: today, averageWeightKg: FIXTURE_CURRENT_MEASUREMENT }]);
        pending.complete();
        fixture.detectChanges();
        const chart = root.querySelector('fd-measurement-history-chart .change');
        expect(root.querySelectorAll('fd-measurement-history-plot .dot')).toHaveLength(1);
        expect(chart?.textContent).toContain(String(FIXTURE_CURRENT_MEASUREMENT));
        expect(root.querySelector('fd-measurement-history-chart [role="status"]')).toBeNull();
        expect(pageLoad).toHaveBeenCalledTimes(pageLoadCount);
    });
});

describe('Weight history page composition', () => {
    it('shares one refresh indicator and preserves an empty chart and calendar', () => {
        const { fixture, facade } = context;
        const root = fixture.nativeElement as HTMLElement;
        facade.entries.set([]);
        fixture.detectChanges();
        const empty = root.querySelector('fd-measurement-history-chart .empty-state');
        const calendar = root.querySelector('fd-measurement-history-calendar .calendar');
        expect(empty).not.toBeNull();
        expect(calendar).not.toBeNull();

        facade.isLoading.set(true);
        fixture.detectChanges();
        expect(root.querySelectorAll('fd-page-body fd-ui-loader')).toHaveLength(1);
        expect(root.querySelector('fd-page-skeleton')).toBeNull();
        expect(root.querySelector('fd-measurement-history-chart .empty-state')).toBe(empty);
        expect(root.querySelector('fd-measurement-history-calendar .calendar')).toBe(calendar);

        facade.isLoading.set(false);
        fixture.detectChanges();
        expect(root.querySelector('fd-page-body fd-ui-loader')).toBeNull();
        expect(root.querySelector('fd-measurement-history-calendar .calendar')).toBe(calendar);
    });

    it('keeps the calendar present without entries and opens a fresh add draft after choosing a past date', () => {
        const { fixture, facade, closed } = context;
        facade.entries.set([]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const day = root.querySelector<HTMLButtonElement>('[data-tour-id="weight-history-entries"] [data-date="2026-06-18"]');
        expect(day).toBeInstanceOf(HTMLButtonElement);
        day?.click();
        expect(facade.formModel().date).toBe('2026-06-18');
        expect(facade.isEditing()).toBe(false);
        closed.next(undefined);
        root.querySelector<HTMLButtonElement>('[data-tour-id="weight-history-entry-action"] button')?.click();
        expect(facade.formModel().date).toBe('2026-06-21');
    });

    it('edits a measured day and forwards a removal through confirmation with its original revision', () => {
        const { fixture, facade, open } = context;
        const editor = new Subject<'remove'>();
        open.mockReturnValueOnce({ afterClosed: () => editor });
        const remove = vi.spyOn(TestBed.inject(WeightEntriesService), 'remove');
        const root = fixture.nativeElement as HTMLElement;
        root.querySelector<HTMLButtonElement>('[data-date="2026-06-20"]')?.click();
        expect(facade.isEditing()).toBe(true);
        expect(facade.formModel()).toEqual({ date: '2026-06-20', weight: '80' });
        open.mockReturnValueOnce({ afterClosed: () => of(true) });
        editor.next('remove');
        expect(remove).toHaveBeenCalledExactlyOnceWith(ENTRY.id, ENTRY.revision);
    });

    it('links the goal editor to the history dialog', () => {
        const { component, open } = context;
        open.mockReturnValueOnce({ afterClosed: () => of('history') });
        component['openGoalDialog']();
        expect(open).toHaveBeenLastCalledWith(WeightGoalHistoryDialogComponent, expect.any(Object));
    });
});
describe('History dialogs and actions', () => {
    it('renders metric data with both lower cards', () => {
        const { fixture, component } = context;
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('fd-weight-history-overview-card')).not.toBeNull();
        expect(root.querySelector('fd-measurement-history-calendar')).not.toBeNull();
        expect(root.textContent).toContain('80');
        expect(component['facade'].chartPoints()).toEqual([]);
    });
    it('uses the same facade for entry dialog and cleans up abandoned editing', () => {
        const { component, facade, closed, open } = context;
        component['startEdit'](ENTRY);
        expect(facade.isEditing()).toBe(true);
        expect(open).toHaveBeenLastCalledWith(
            WeightHistoryEntryDialogComponent,
            expect.objectContaining({
                size: 'sm',
                autoFocus: 'fd-ui-input input',
                providers: [
                    { provide: WeightHistoryFacade, useValue: facade },
                    { provide: CurrentLocalDayService, useValue: { today: facade.todayDate } },
                ],
            }),
        );
        closed.next(undefined);
        expect(facade.isEditing()).toBe(false);
    });
    it('opens quick add from the actual header button on desktop and mobile', () => {
        const { fixture, mobile, closed, open } = context;
        for (const isMobile of [false, true]) {
            mobile.set(isMobile);
            fixture.detectChanges();
            (fixture.nativeElement as HTMLElement)
                .querySelector<HTMLButtonElement>('[data-tour-id="weight-history-entry-action"] button')
                ?.click();
            expect(open).toHaveBeenLastCalledWith(WeightHistoryEntryDialogComponent, expect.any(Object));
            closed.next(undefined);
        }
    });
    it.each([
        ['openGoalDialog', WeightHistoryGoalDialogComponent],
        ['openGoalHistoryDialog', WeightGoalHistoryDialogComponent],
    ] as const)('passes page facade to %s', (method, dialog) => {
        const { component, facade, open } = context;
        component[method]();
        expect(open).toHaveBeenCalledWith(
            dialog,
            expect.objectContaining({ providers: [{ provide: WeightHistoryFacade, useValue: facade }] }),
        );
    });
    it.each(['edit', 'remove', undefined] as const)('handles all-records result %s', action => {
        const { component, facade, closed, open } = context;
        const remove = vi.spyOn(facade, 'deleteEntry');
        component['openEntriesDialog']();
        expect(open).toHaveBeenCalledWith(
            WeightHistoryEntriesDialogComponent,
            expect.objectContaining({
                providers: [
                    { provide: WeightHistoryFacade, useValue: facade },
                    { provide: CurrentLocalDayService, useValue: { today: facade.todayDate } },
                ],
            }),
        );
        if (action === 'remove') {
            open.mockReturnValueOnce({ afterClosed: () => of(true) });
        }
        closed.next(action === undefined ? undefined : { action, entry: ENTRY });
        expect(remove).toHaveBeenCalledTimes(action === 'remove' ? 1 : 0);
        expect(facade.isEditing()).toBe(action === 'edit');
    });
});
describe('Weight history dialog lifetime', () => {
    it('ignores a dismissed editor after the page is destroyed', () => {
        const { component, facade, fixture, closed, open } = context;
        component['startEdit'](ENTRY);
        expect(open).toHaveBeenCalledOnce();
        const cancelEdit = vi.spyOn(facade, 'cancelEdit');

        fixture.destroy();
        closed.next(undefined);

        expect(cancelEdit).not.toHaveBeenCalled();
    });

    it.each(['edit', 'remove'] as const)('ignores a late %s action from all records', action => {
        const { component, fixture, closed, open } = context;
        component['openEntriesDialog']();
        expect(open).toHaveBeenCalledOnce();

        fixture.destroy();
        closed.next({ action, entry: ENTRY });

        expect(open).toHaveBeenCalledOnce();
    });
});

describe('Measurement deletion confirmation', () => {
    it.each([true, false, undefined])('deletes the dated row only after confirmation: %s', async confirmed => {
        const { fixture, open } = context;
        const confirmation = new Subject<boolean | undefined>();
        open.mockReturnValueOnce({ afterClosed: () => confirmation });
        const remove = vi.spyOn(TestBed.inject(WeightEntriesService), 'remove');
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { WEIGHT_HISTORY: { DELETE_CONFIRM_MESSAGE: 'Remove the measurement from {{date}}?' } });
        await firstValueFrom(translate.use('en'));
        fixture.detectChanges();

        fixture.componentInstance['deleteEntry'](ENTRY);

        expect(open.mock.calls[0]?.[0]).toBe(ConfirmDeleteDialogComponent);
        expect(open.mock.calls[0]?.[1]).toMatchObject({
            data: { title: 'WEIGHT_HISTORY.DELETE_CONFIRM_TITLE', message: 'Remove the measurement from Jun 20, 2026?' },
        });
        expect(remove).not.toHaveBeenCalled();
        confirmation.next(confirmed);
        confirmation.next(true);
        expect(remove).toHaveBeenCalledTimes(confirmed === true ? 1 : 0);
    });

    it('shows the original date when confirming deletion of an invalid stored measurement date', async () => {
        const { facade, fixture, open } = context;
        const storedDate = '2026-02-30';
        facade.entries.set([{ ...ENTRY, date: calendarDate(storedDate) }]);
        const confirmation = new Subject<boolean>();
        open.mockReturnValueOnce({ afterClosed: () => confirmation });
        const remove = vi.spyOn(TestBed.inject(WeightEntriesService), 'remove');
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { WEIGHT_HISTORY: { DELETE_CONFIRM_MESSAGE: 'Remove the measurement from {{date}}?' } });
        await firstValueFrom(translate.use('en'));
        fixture.detectChanges();

        fixture.componentInstance['deleteEntry']({ ...ENTRY, date: calendarDate(storedDate) });

        expect(open).toHaveBeenCalledExactlyOnceWith(ConfirmDeleteDialogComponent, {
            size: 'sm',
            data: { title: 'WEIGHT_HISTORY.DELETE_CONFIRM_TITLE', message: 'Remove the measurement from 2026-02-30?' },
        });
        expect(remove).not.toHaveBeenCalled();
        confirmation.next(true);
        expect(remove).toHaveBeenCalledExactlyOnceWith(ENTRY.id, ENTRY.revision);
    });

    it('does not delete when the page closes before confirmation', () => {
        const { component, fixture, open } = context;
        const confirmation = new Subject<boolean>();
        open.mockReturnValueOnce({ afterClosed: () => confirmation });
        const remove = vi.spyOn(TestBed.inject(WeightEntriesService), 'remove');
        component['deleteEntry'](ENTRY);
        fixture.destroy();
        confirmation.next(true);
        expect(remove).not.toHaveBeenCalled();
    });
});

describe('History page periods and KPI states', () => {
    it.each([null, 'invalid', '2026-06-20'])('shows latest measurement month safely for %s', date => {
        const { component, facade } = context;
        facade.latestEntry.set(date === null ? null : { ...ENTRY, date: calendarDate(date) });
        component['showLatestMeasurement']();
        expect(facade.selectedRange()).toBe('month');
        if (date === '2026-06-20') {
            expect(facade.currentRange().start).toEqual(new Date(FIXTURE_YEAR, FIXTURE_JUNE_INDEX, 1));
            expect(facade.customRangeModel().range).toBeNull();
        }
    });
    it('delegates periods and starts contextual tour', () => {
        const { component, facade, startTour } = context;
        component['changeRange']('week');
        expect(facade.selectedRange()).toBe('week');
        component['startWeightHistoryTour']();
        expect(startTour).toHaveBeenLastCalledWith(expect.any(Object), { force: true });
        component['startWeightHistoryTour'](false);
        expect(startTour).toHaveBeenLastCalledWith(expect.any(Object), { force: false });
    });
    it('navigates back', () => {
        const { component, navigate } = context;
        component['navigateBack']();
        expect(navigate).toHaveBeenCalledOnce();
    });
});
