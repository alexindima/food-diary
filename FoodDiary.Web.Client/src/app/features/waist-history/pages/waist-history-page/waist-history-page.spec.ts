import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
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
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { WaistEntrySummaryPoint } from '../../../../shared/models/waist-entry.data';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { WaistEntriesService } from '../../api/waist-entries.service';
import { WaistGoalHistoryDialogComponent } from '../../dialogs/waist-goal-history-dialog/waist-goal-history-dialog';
import type { WaistHistoryEntriesDialogResult } from '../../dialogs/waist-history-entries-dialog/waist-history-entries-dialog';
import { WaistHistoryEntriesDialogComponent } from '../../dialogs/waist-history-entries-dialog/waist-history-entries-dialog';
import { WaistHistoryEntryDialogComponent } from '../../dialogs/waist-history-entry-dialog/waist-history-entry-dialog';
import { WaistHistoryGoalDialogComponent } from '../../dialogs/waist-history-goal-dialog/waist-history-goal-dialog';
import { WaistHistoryFacade } from '../../lib/waist-history.facade';
import { WaistHistoryPageComponent } from './waist-history-page';
import { WAIST_HISTORY_TOUR } from './waist-history-tour';

const FIXTURE_YEAR = 2026;
const FIXTURE_JUNE_INDEX = 5;
const FIXTURE_JUNE_LAST_DAY = 30;
const FIXTURE_REFERENCE_MEASUREMENT = 80;
const FIXTURE_CURRENT_MEASUREMENT = 78;
const FIXTURE_TARGET_MEASUREMENT = 75;
const FIXTURE_ABOVE_GOAL_MEASUREMENT = 85;
const FIXTURE_GOAL_DISTANCE = 5;
const ENTRY = {
    revision: 'original-revision',
    id: entityId<'waist-entry'>('entry'),
    userId: entityId<'user'>('u'),
    date: calendarDate('2026-06-20'),
    circumferenceCm: 80,
};
async function setupAsync(renderEntries = true): Promise<{
    fixture: ComponentFixture<WaistHistoryPageComponent>;
    component: WaistHistoryPageComponent;
    facade: WaistHistoryFacade;
    closed: Subject<WaistHistoryEntriesDialogResult | undefined>;
    open: Mock;
    startTour: Mock;
    navigate: Mock;
    mobile: WritableSignal<boolean>;
    attach: Mock<(screen: DevelopmentScreen) => () => void>;
}> {
    const closed = new Subject<WaistHistoryEntriesDialogResult | undefined>();
    const open = vi.fn().mockReturnValue({ afterClosed: () => closed });
    const startTour = vi.fn();
    const navigate = vi.fn();
    const mobile = signal(false);
    const attach = vi.fn((_screen: DevelopmentScreen) => vi.fn());
    TestBed.configureTestingModule({
        deferBlockBehavior: DeferBlockBehavior.Manual,
        imports: [WaistHistoryPageComponent],
        providers: [
            provideTranslateTesting(),
            { provide: DEVELOPMENT_SCREENS, useValue: { attach } },
            provideRouter([]),
            {
                provide: WaistEntriesService,
                useValue: {
                    getPageSummary: vi.fn().mockReturnValue(
                        of({
                            entries: [ENTRY],
                            latest: ENTRY,
                            summary: [],
                            heightCm: 180,
                            goal: { desiredWaistCm: 75, startWaistCm: 100, startedAtUtc: '2026-01-01' },
                            goalHistory: [],
                        }),
                    ),
                    getSummary: vi.fn().mockReturnValue(of([])),
                    remove: vi.fn().mockReturnValue(of(void 0)),
                },
            },
            { provide: UserService, useValue: {} },
            { provide: FdUiDialogService, useValue: { open } },
            { provide: FdTourService, useValue: { start: startTour } },
            { provide: LocalizedTourDefinitionService, useValue: { build: vi.fn((definition: unknown) => definition) } },
            { provide: NavigationService, useValue: { navigateToHomeAsync: navigate } },
            { provide: ViewportService, useValue: { isMobile: mobile } },
        ],
    });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(WaistHistoryPageComponent);
    fixture.detectChanges();
    if (renderEntries) {
        for (const block of await fixture.getDeferBlocks()) {
            await block.render(DeferBlockState.Complete);
        }
    }
    fixture.detectChanges();
    return {
        fixture,
        component: fixture.componentInstance,
        facade: fixture.debugElement.injector.get(WaistHistoryFacade),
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

describe('Waist entry navigation action', () => {
    it('opens the owner editor once and consumes the query action', () => {
        const navigation = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        context.fixture.componentRef.setInput('addEntry', 'true');
        context.fixture.detectChanges();
        expect(context.open).toHaveBeenCalledExactlyOnceWith(WaistHistoryEntryDialogComponent, expect.any(Object));
        expect(navigation).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { addEntry: null }, replaceUrl: true }));
        context.fixture.detectChanges();
        expect(context.open).toHaveBeenCalledOnce();
        context.fixture.componentRef.setInput('addEntry', 'false');
        context.fixture.detectChanges();
        expect(context.open).toHaveBeenCalledOnce();
    });
});

describe('Waist history WebMCP screen', () => {
    it('exposes entry identities without measurement values and opens the owner editor', () => {
        const { fixture, facade, open, attach } = context;
        const screen = requiredItem(attach.mock.calls, 0)[0];
        expect(screen.kind).toBe('waist-history');
        expect(screen.read()).toEqual({
            range: facade.currentRange(),
            loading: false,
            error: false,
            entries: [{ id: ENTRY.id, date: ENTRY.date }],
        });
        screen.openDraft?.();
        expect(open).toHaveBeenCalledWith(
            WaistHistoryEntryDialogComponent,
            expect.objectContaining({
                providers: [{ provide: WaistHistoryFacade, useValue: facade }],
            }),
        );
        fixture.destroy();
        expect(requiredItem(attach.mock.results, 0).value).toHaveBeenCalledOnce();
    });
});
describe('Waist history page retry actions', () => {
    it('recovers the failed page through its visible retry button', () => {
        const { fixture, facade } = context;
        const load = vi.spyOn(TestBed.inject(WaistEntriesService), 'getPageSummary');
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

    it('keeps one chart retry in flight without reloading the visible measurements', () => {
        const { fixture, facade } = context;
        const host = fixture.nativeElement as HTMLElement;
        const service = TestBed.inject(WaistEntriesService);
        const load = vi.spyOn(service, 'getSummary');
        const pageLoad = vi.spyOn(service, 'getPageSummary');
        const entries = facade.entries();
        const pageLoadCount = pageLoad.mock.calls.length;
        const chartLoadCount = load.mock.calls.length;
        const year = [...host.querySelectorAll<HTMLButtonElement>('fd-period-filter button')].find(
            button => button.textContent.trim() === 'WAIST_HISTORY.RANGE_YEAR',
        );
        if (year === undefined) {
            throw new Error('Expected the annual range control');
        }
        load.mockReturnValueOnce(throwError(() => new Error('Chart unavailable')));
        year.click();
        TestBed.tick();
        fixture.detectChanges();
        const filters = load.mock.lastCall?.[0];
        const banner = host.querySelector<HTMLElement>('.waist-history-page__chart-section > div');
        const retry = banner?.querySelector<HTMLButtonElement>('button');
        if (filters === undefined || banner === null || !(retry instanceof HTMLButtonElement)) {
            throw new Error('Expected the failed chart Retry action');
        }
        expect(year.getAttribute('aria-checked')).toBe('true');
        expect(load).toHaveBeenCalledTimes(chartLoadCount + 1);
        expect(banner.hidden).toBe(false);
        const pending = new Subject<WaistEntrySummaryPoint[]>();
        load.mockReturnValueOnce(pending);

        retry.click();
        expect(retry.isConnected).toBe(true);
        retry.click();
        TestBed.tick();
        expect(load).toHaveBeenCalledTimes(chartLoadCount + 2);
        expect(load).toHaveBeenLastCalledWith(filters);
        expect(pending.observed).toBe(true);
        fixture.detectChanges();
        expect(banner.hidden).toBe(true);
        expect(host.querySelector('fd-waist-history-chart-card [role="status"]')?.textContent).toContain('WAIST_HISTORY.LOADING');
        expect(host.querySelector('.waist-history-page__metric-value')?.textContent).toContain(String(FIXTURE_REFERENCE_MEASUREMENT));
        expect(pageLoad).toHaveBeenCalledTimes(pageLoadCount);

        const firstDay = calendarDate(filters.dateFrom);
        pending.next([{ startDate: firstDay, endDate: firstDay, averageCircumferenceCm: FIXTURE_CURRENT_MEASUREMENT }]);
        pending.complete();
        fixture.detectChanges();
        expect(facade.summaryLoadError()).toBe(false);
        expect(host.querySelector('fd-waist-history-chart-card fd-ui-line-chart')).not.toBeNull();
        expect(facade.entries()).toEqual(entries);
        expect(pageLoad).toHaveBeenCalledTimes(pageLoadCount);
    });
});

describe('Waist history page composition', () => {
    it('keeps the entry tour target on the page before opening the dialog', () => {
        const step = WAIST_HISTORY_TOUR.steps.find(candidate => candidate.id === 'entry-form');
        const root = context.fixture.nativeElement as HTMLElement;
        expect(step).toBeDefined();
        expect(root.querySelector(`[data-tour-id="${step?.target}"]`)).not.toBeNull();
    });

    it('renders metric data with both lower cards', () => {
        const { fixture, component } = context;
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('fd-waist-history-goal-card')).not.toBeNull();
        expect(root.querySelector('fd-waist-history-entries-card')).not.toBeNull();
        expect(root.textContent).toContain('80');
        expect(component['waistChange']()).toBeNull();
    });
    it('uses the same facade for entry dialog and cleans up abandoned editing', () => {
        const { component, facade, closed, open } = context;
        component['startEdit'](ENTRY);
        expect(facade.isEditing()).toBe(true);
        expect(open).toHaveBeenLastCalledWith(
            WaistHistoryEntryDialogComponent,
            expect.objectContaining({
                size: 'sm',
                autoFocus: 'fd-ui-input input',
                providers: [{ provide: WaistHistoryFacade, useValue: facade }],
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
                .querySelector<HTMLButtonElement>('[data-tour-id="waist-history-entry-action"] button')
                ?.click();
            expect(open).toHaveBeenLastCalledWith(WaistHistoryEntryDialogComponent, expect.any(Object));
            closed.next(undefined);
        }
    });
    it.each([
        ['openGoalDialog', WaistHistoryGoalDialogComponent],
        ['openGoalHistoryDialog', WaistGoalHistoryDialogComponent],
    ] as const)('passes page facade to %s', (method, dialog) => {
        const { component, facade, open } = context;
        component[method]();
        expect(open).toHaveBeenCalledWith(
            dialog,
            expect.objectContaining({ providers: [{ provide: WaistHistoryFacade, useValue: facade }] }),
        );
    });
    it.each(['edit', 'remove', undefined] as const)('handles all-records result %s', action => {
        const { component, facade, closed, open } = context;
        const remove = vi.spyOn(facade, 'deleteEntry');
        component['openEntriesDialog']();
        expect(open).toHaveBeenCalledWith(
            WaistHistoryEntriesDialogComponent,
            expect.objectContaining({
                providers: [{ provide: WaistHistoryFacade, useValue: facade }],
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
describe('Waist history dialog lifetime', () => {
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
        const remove = vi.spyOn(TestBed.inject(WaistEntriesService), 'remove');
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { WAIST_HISTORY: { DELETE_CONFIRM_MESSAGE: 'Remove the measurement from {{date}}?' } });
        await firstValueFrom(translate.use('en'));
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const removeButton = host.querySelector<HTMLButtonElement>(
            'fd-waist-history-entries-card button[aria-label="WAIST_HISTORY.DELETE"]',
        );
        expect(removeButton).not.toBeNull();
        removeButton?.click();

        expect(open.mock.calls[0]?.[0]).toBe(ConfirmDeleteDialogComponent);
        expect(open.mock.calls[0]?.[1]).toMatchObject({
            data: { title: 'WAIST_HISTORY.DELETE_CONFIRM_TITLE', message: 'Remove the measurement from Jun 20, 2026?' },
        });
        expect(remove).not.toHaveBeenCalled();
        confirmation.next(confirmed);
        confirmation.next(true);
        expect(remove).toHaveBeenCalledTimes(confirmed === true ? 1 : 0);
    });

    it('does not delete when the page closes before confirmation', () => {
        const { component, fixture, open } = context;
        const confirmation = new Subject<boolean>();
        open.mockReturnValueOnce({ afterClosed: () => confirmation });
        const remove = vi.spyOn(TestBed.inject(WaistEntriesService), 'remove');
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
        expect(facade.selectedRange()).toBe(date === '2026-06-20' ? 'custom' : 'month');
        if (date === '2026-06-20') {
            expect(facade.customRangeModel().range).toEqual({
                start: new Date(FIXTURE_YEAR, FIXTURE_JUNE_INDEX, 1),
                end: new Date(FIXTURE_YEAR, FIXTURE_JUNE_INDEX, FIXTURE_JUNE_LAST_DAY),
            });
        }
    });
    it('delegates periods and starts contextual tour', () => {
        const { component, facade, startTour } = context;
        component['changeRange']('week');
        expect(facade.selectedRange()).toBe('week');
        component['startWaistHistoryTour']();
        expect(startTour).toHaveBeenLastCalledWith(expect.any(Object), { force: true });
        component['startWaistHistoryTour'](false);
        expect(startTour).toHaveBeenLastCalledWith(expect.any(Object), { force: false });
    });
    it.each([
        [FIXTURE_REFERENCE_MEASUREMENT, FIXTURE_CURRENT_MEASUREMENT, FIXTURE_TARGET_MEASUREMENT, 'positive'],
        [FIXTURE_CURRENT_MEASUREMENT, FIXTURE_REFERENCE_MEASUREMENT, FIXTURE_TARGET_MEASUREMENT, 'negative'],
        [FIXTURE_REFERENCE_MEASUREMENT, FIXTURE_REFERENCE_MEASUREMENT, FIXTURE_TARGET_MEASUREMENT, 'neutral'],
        [FIXTURE_REFERENCE_MEASUREMENT, FIXTURE_CURRENT_MEASUREMENT, null, 'neutral'],
        [FIXTURE_REFERENCE_MEASUREMENT, FIXTURE_CURRENT_MEASUREMENT, FIXTURE_CURRENT_MEASUREMENT, 'neutral'],
    ])('interprets monthly %s to %s toward %s', (first, last, goal, tone) => {
        const { component, facade } = context;
        facade.waistGoal.set({ desiredWaistCm: goal, startWaistCm: 100, startedAtUtc: null });
        vi.spyOn(TestBed.inject(WaistEntriesService), 'getSummary').mockReturnValueOnce(
            of([
                { startDate: calendarDate('2026-06-01'), endDate: calendarDate('2026-06-01'), averageCircumferenceCm: first },
                { startDate: calendarDate('2026-06-02'), endDate: calendarDate('2026-06-02'), averageCircumferenceCm: 0 },
                { startDate: calendarDate('2026-06-03'), endDate: calendarDate('2026-06-03'), averageCircumferenceCm: last },
            ]),
        );
        facade.retrySummaryLoad();
        TestBed.tick();
        expect(component['waistChange']()).toEqual({ value: last - first, tone });
    });
    it('does not show remaining amount without current, start or goal', () => {
        const { component, facade } = context;
        facade.latestEntry.set(null);
        expect(component['waistToGoal']()).toBeNull();
        facade.latestEntry.set(ENTRY);
        facade.waistGoal.set({ desiredWaistCm: 75, startWaistCm: null, startedAtUtc: null });
        expect(component['waistToGoal']()).toBeNull();
        facade.waistGoal.set({ desiredWaistCm: null, startWaistCm: 100, startedAtUtc: null });
        expect(component['waistToGoal']()).toBeNull();
    });
    it('reports zero when start and goal coincide', () => {
        const { component, facade } = context;
        facade.waistGoal.set({ desiredWaistCm: 80, startWaistCm: 80, startedAtUtc: null });
        expect(component['waistToGoal']()).toBe(0);
    });
    it.each([FIXTURE_TARGET_MEASUREMENT, FIXTURE_ABOVE_GOAL_MEASUREMENT])(
        'reports distance after moving away from an equal-start-and-target goal to %s',
        current => {
            const { component, facade } = context;
            facade.waistGoal.set({ desiredWaistCm: 80, startWaistCm: 80, startedAtUtc: null });
            facade.latestEntry.set({ ...ENTRY, circumferenceCm: current });
            expect(component['waistToGoal']()).toBe(FIXTURE_GOAL_DISTANCE);
        },
    );
});

describe('Waist history deferred tour', () => {
    it('keeps the history tour target present while entries are deferred', async () => {
        TestBed.resetTestingModule();
        const { fixture } = await setupAsync(false);
        const block = requiredItem(await fixture.getDeferBlocks(), 0);
        const root = fixture.nativeElement as HTMLElement;
        const target = root.querySelector('[data-tour-id="waist-history-entries"]');
        expect(target).not.toBeNull();
        expect(target?.querySelector('fd-waist-history-entries-card')).toBeNull();
        await block.render(DeferBlockState.Complete);
        fixture.detectChanges();
        expect(root.querySelector('[data-tour-id="waist-history-entries"]')).toBe(target);
        expect(target?.querySelector('fd-waist-history-entries-card')).toBeInstanceOf(Element);
    });
});
