import { HttpErrorResponse, HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ChangeDetectionStrategy, Component, getDebugNode } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { type FdUiToastInstance, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { WebmcpScreenRegistry } from 'fd-webmcp';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, type Mock, onTestFinished, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import { waitForAsyncTasksAsync } from '../../../../testing/async-testing';
import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { ExportService } from '../../../shared/api/export.service';
import { UserService } from '../../../shared/api/user.service';
import { DEVELOPMENT_SCREENS, type DevelopmentScreen } from '../../../shared/development/development-tools';
import {
    BLEEDING_TYPE_BLEEDING,
    BLEEDING_TYPE_SPOTTING,
    type BleedingEntry,
    CYCLE_CONSENT_PURPOSE_CYCLE_TRACKING,
    CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS,
    CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS,
    CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
    CYCLE_FLOW_HEAVY,
    CYCLE_FLOW_MEDIUM,
    CYCLE_REPRODUCTIVE_STATE_CYCLING,
    CYCLE_REPRODUCTIVE_STATE_POSTPARTUM,
    CYCLE_TRACKING_GOAL_PERIOD_AWARENESS,
    CYCLE_TRACKING_GOAL_TRYING_TO_CONCEIVE,
    CYCLE_TRACKING_MODE_PERIOD_TRACKING,
    CYCLE_TRACKING_MODE_POSTPARTUM_LACTATION,
    type CycleConsent,
    type CycleConsentPurpose,
    type CycleFactor,
    type CycleLogDay,
    type CycleNutritionSummary,
    type CycleResponse,
    type CycleSymptomEntry,
    type FertilitySignal,
    MENSTRUAL_EPISODE_STATUS_CONFIRMED,
    MENSTRUAL_EPISODE_STATUS_INFERRED,
    type MenstrualEpisode,
    OVULATION_TEST_RESULT_NEGATIVE,
    OVULATION_TEST_RESULT_UNKNOWN,
    type OvulationTestResult,
} from '../../../shared/models/cycle.data';
import { type CalendarDate, calendarDate, utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId, type MenstrualEpisodeId } from '../../../shared/models/semantics/entity-id';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { LocalizedTourDefinitionService } from '../../../shared/tours/localized-tour-definition.service';
import { CyclesService } from '../api/cycles.service';
import {
    CYCLE_SYMPTOM_FIELDS,
    MAX_BASAL_BODY_TEMPERATURE,
    MAX_CERVICAL_FLUID_LENGTH,
    MAX_CYCLE_NOTES_LENGTH,
} from '../lib/cycle-tracking.config';
import { CycleTrackingFacade } from '../lib/cycle-tracking.facade';
import { CycleCalendarCardComponent } from './cycle-calendar-card/cycle-calendar-card';
import { CycleTrackingPageComponent } from './cycle-tracking-page';
import { CYCLE_TRACKING_TOUR } from './cycle-tracking-page-lib/cycle-tracking-tour';

const TODAY = '2026-08-17';
const TRACKING_START = '2026-08-01';
const CYCLE_ID = entityId<'cycle-profile'>('cycle-1');
const FACTOR_ID = entityId<'cycle-factor'>('factor-1');
const EPISODE_ID = entityId<'menstrual-episode'>('episode-1');
const API_ERROR = new Error('Service unavailable');
const DAY_EDITOR = 'fd-cycle-day-editor-dialog';
const SETTINGS_DIALOG = 'fd-cycle-settings-dialog';
const JOURNAL = '.cycle-journal';
const JOURNAL_LOAD_TOAST = 'fd-cycle-journal-dialog fd-ui-toast-item:not(.is-leaving)';
const RETRY_LOAD = 'CYCLE_TRACKING.RETRY_LOAD';
const JOURNAL_PANELS = {
    DAYS: 'fd-cycle-days-card',
    PERIODS: 'fd-cycle-episode-history',
    FACTORS: '[data-tour-id="cycle-tracking-factors"]',
    FORECAST: 'fd-cycle-prediction-card',
    NUTRITION: 'fd-cycle-nutrition-summary-card',
    EXPORT: '.cycle-tracking__exports',
} as const;
const CYCLE_ROUTE = '/cycle-tracking';
const OTHER_ROUTE = '/other';
const CONFIRM_DIALOG = 'fd-ui-confirm-dialog';

@Component({ template: '<h1>Another page</h1>', changeDetection: ChangeDetectionStrategy.OnPush })
class CycleOtherRouteComponent {}

const getCurrent = vi.fn<CyclesService['getCurrent']>();
const create = vi.fn<CyclesService['create']>();
const upsertDay = vi.fn<CyclesService['upsertDay']>();
const clearDay = vi.fn<CyclesService['clearDay']>();
const getNutritionSummary = vi.fn<CyclesService['getNutritionSummary']>();
const updateSettings = vi.fn<CyclesService['updateSettings']>();
const updateConsent = vi.fn<CyclesService['updateConsent']>();
const deleteCycle = vi.fn<CyclesService['deleteCycle']>();
const upsertFactor = vi.fn<CyclesService['upsertFactor']>();
const updateMenstrualEpisode = vi.fn<CyclesService['updateMenstrualEpisode']>();
const deleteMenstrualEpisode = vi.fn<CyclesService['deleteMenstrualEpisode']>();
const confirmPeriodStart = vi.fn<CyclesService['confirmPeriodStart']>();
const exportCycle = vi.fn<ExportService['exportCycle']>();
const exportSensitiveCycle = vi.fn<ExportService['exportSensitiveCycle']>();
const startTour = vi.fn<FdTourService['start']>();

let fixture: ComponentFixture<CycleTrackingPageComponent>;
let page: HTMLElement;

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    const today = new Date(`${TODAY}T12:00:00`);
    vi.setSystemTime(today);
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false, addListener: vi.fn(), removeListener: vi.fn() })),
    );
    // Keep asynchronous dialog-history cleanup out of the route harness's shared jsdom window.
    const history = window.history;
    const pushState = history.pushState.bind(history);
    const dialogHistory = vi.spyOn(history, 'pushState').mockImplementation((state: unknown, title, url) => {
        const isDialogEntry = state !== null && typeof state === 'object' && '__fdUiDialog' in state;
        if (!isDialogEntry || url !== window.location.href) {
            pushState(state, title, url);
        }
    });
    onTestFinished(() => {
        dialogHistory.mockRestore();
    });
    getCurrent.mockReturnValue(of(cycleProfile()));
    getNutritionSummary.mockReturnValue(of(null));
    TestBed.configureTestingModule({
        imports: [CycleTrackingPageComponent],
        providers: [
            { provide: UserService, useValue: { user: (): null => null } },
            provideTranslateTesting(),
            provideRouter([
                { path: 'cycle-tracking', component: CycleTrackingPageComponent },
                { path: 'other', component: CycleOtherRouteComponent },
            ]),
            { provide: CurrentLocalDayService, useValue: { today: (): Date => today } },
            { provide: FdTourService, useValue: { start: startTour } },
            { provide: LocalizedTourDefinitionService, useValue: { build: (): typeof CYCLE_TRACKING_TOUR => CYCLE_TRACKING_TOUR } },
            {
                provide: CyclesService,
                useValue: {
                    getCurrent,
                    create,
                    upsertDay,
                    clearDay,
                    getNutritionSummary,
                    updateSettings,
                    updateConsent,
                    deleteCycle,
                    upsertFactor,
                    updateMenstrualEpisode,
                    deleteMenstrualEpisode,
                    confirmPeriodStart,
                },
            },
            { provide: ExportService, useValue: { exportCycle, exportSensitiveCycle } },
        ],
    });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('Cycle tracking setup', () => {
    it('keeps setup hidden while loading and after failure, then restores it through Retry', async () => {
        const pending = new Subject<CycleResponse | null>();
        getCurrent.mockReturnValueOnce(pending).mockReturnValueOnce(of(null));
        fixture = TestBed.createComponent(CycleTrackingPageComponent);
        page = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();

        expect(page.querySelector('fd-page-skeleton')).not.toBeNull();
        expect(page.querySelector<HTMLElement>('.cycle-tracking__setup-card')?.hidden).toBe(true);

        pending.error(API_ERROR);
        await stabilizeAsync();
        expect(page.querySelector<HTMLElement>('.cycle-tracking__setup-card')?.hidden).toBe(true);
        retryPageLoad('CYCLE_TRACKING.LOAD_FAILED');
        await stabilizeAsync();

        expectNoLoadToast();
        expect(getCurrent).toHaveBeenCalledTimes(2);
        expect(page.querySelector('fd-page-skeleton')).toBeNull();
        expect(page.querySelector<HTMLElement>('.cycle-tracking__setup-card')?.hidden).toBe(false);
    });

    it('requires explicit tracking consent and retains it when creating the cycle needs a retry', async () => {
        getCurrent.mockReturnValue(of(null));
        create.mockReturnValueOnce(throwError(() => API_ERROR)).mockReturnValueOnce(of(cycleProfile()));
        await renderAsync();

        click('CYCLE_TRACKING.SAVE_CYCLE', page);
        await stabilizeAsync();
        expect(page.textContent).toContain('CYCLE_TRACKING.CONSENT_REQUIRED');
        expect(create).not.toHaveBeenCalled();

        const consent = requiredElementOfType(page, 'input[type="checkbox"]', HTMLInputElement);
        consent.click();
        await stabilizeAsync();
        click('CYCLE_TRACKING.SAVE_CYCLE', page);
        await stabilizeAsync();
        expect(page.textContent).toContain('CYCLE_TRACKING.CREATE_CYCLE_FAILED');
        expect(consent.checked).toBe(true);
        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({
                trackingStartDate: TODAY,
                cycleTrackingConsentGranted: true,
                nutritionInsightsConsentGranted: false,
                fertilitySignalsConsentGranted: false,
            }),
        );

        await waitAndClickAsync('CYCLE_TRACKING.SAVE_CYCLE', page);
        await stabilizeAsync();
        expect(create).toHaveBeenCalledTimes(2);
        expect(page.querySelector('.cycle-tracking__setup-card')).toBeNull();
        expect(page.querySelector('fd-cycle-journal-hero')).not.toBeNull();
    });
});

describe('Cycle load errors', () => {
    it('keeps a retry available after dismissing the initial error without offering to create another cycle', async () => {
        getCurrent.mockReturnValueOnce(throwError(() => API_ERROR)).mockReturnValueOnce(of(cycleProfile()));
        await renderAsync();
        const toast = expectPageLoadToast('CYCLE_TRACKING.LOAD_FAILED');
        TestBed.inject(FdUiToastService).dismiss(toast.id);
        await stabilizeAsync();

        expectNoLoadToast();
        expect(requiredElement(page, '.cycle-tracking__setup-card').hidden).toBe(true);
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(button(RETRY_LOAD, page).closest('[hidden]')).toBeNull();
        });
        click(RETRY_LOAD, page);
        await stabilizeAsync();

        expect(getCurrent).toHaveBeenCalledTimes(2);
        expect(page.querySelector('fd-cycle-journal-hero')).toBeInstanceOf(HTMLElement);
        expectNoLoadToast();
    });

    it('dismisses only the cycle load error when leaving the page', async () => {
        getCurrent.mockReturnValueOnce(throwError(() => API_ERROR));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const service = TestBed.inject(FdUiToastService);
        const error = expectPageLoadToast('CYCLE_TRACKING.LOAD_FAILED');
        service.info('Another notification');

        await harness.navigateByUrl(OTHER_ROUTE, CycleOtherRouteComponent);

        expectNoLoadToast();
        expect(service.toasts().some(toast => !toast.leaving && toast.message === 'Another notification')).toBe(true);
        service.triggerAction(error.id);
        expect(getCurrent).toHaveBeenCalledOnce();
    });
});

describe('Cycle onboarding preferences', () => {
    it('starts tracking with the selected day and preferences and prevents a second submit while saving', async () => {
        const startDate = calendarDate('2026-08-15');
        const pending = new Subject<CycleResponse>();
        getCurrent.mockReturnValue(of(null));
        create.mockReturnValue(pending);
        await renderAsync();

        const setup = requiredElement(page, '.cycle-tracking__setup-card');
        const dateInput = requiredElement(setup, 'fd-ui-date-input');
        expectRequiredDatePicker(dateInput);
        await pickDateAsync(dateInput, startDate);
        await selectCyclePreferenceAsync(setup, 'CYCLE_TRACKING.GOAL', 'CYCLE_TRACKING.GOAL_TRYING_TO_CONCEIVE');
        await selectCyclePreferenceAsync(setup, 'CYCLE_TRACKING.REPRODUCTIVE_STATE', 'CYCLE_TRACKING.STATE_POSTPARTUM');
        requiredElementOfType(setup, 'input[type="checkbox"]', HTMLInputElement).click();
        await stabilizeAsync();

        const submit = button('CYCLE_TRACKING.SAVE_CYCLE', setup);
        submit.click();
        await stabilizeAsync();
        expect(submit.disabled).toBe(true);
        submit.click();
        expect(create).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                trackingStartDate: startDate,
                mode: CYCLE_TRACKING_MODE_PERIOD_TRACKING,
                goal: CYCLE_TRACKING_GOAL_TRYING_TO_CONCEIVE,
                reproductiveState: CYCLE_REPRODUCTIVE_STATE_POSTPARTUM,
                cycleTrackingConsentGranted: true,
            }),
        );

        pending.next(
            cycleProfile({
                trackingStartDate: startDate,
                mode: CYCLE_TRACKING_MODE_POSTPARTUM_LACTATION,
                goal: CYCLE_TRACKING_GOAL_TRYING_TO_CONCEIVE,
                reproductiveState: CYCLE_REPRODUCTIVE_STATE_POSTPARTUM,
            }),
        );
        pending.complete();
        await stabilizeAsync();
        expect(setup.isConnected).toBe(false);
        expect(page.querySelector('fd-cycle-journal-hero')).not.toBeNull();
    });
});

describe('Cycle diary', () => {
    it('preserves a note after a failed save, blocks a duplicate request, and reopens the saved note for today', async () => {
        const pending = new Subject<CycleLogDay>();
        const note = 'Recorded in the diary';
        upsertDay.mockReturnValueOnce(pending).mockReturnValueOnce(
            of({
                cycleProfileId: CYCLE_ID,
                date: calendarDate(TODAY),
                bleedingEntries: [],
                symptoms: [],
                fertilitySignal: null,
                notes: note,
            }),
        );
        getCurrent
            .mockReturnValueOnce(of(cycleProfile()))
            .mockReturnValueOnce(of(cycleProfile({ dayNotes: [{ date: calendarDate(TODAY), notes: note }] })));
        await renderAsync();

        click('CYCLE_HERO.WELLBEING', page);
        await stabilizeAsync();
        input(requiredElementOfType(dayEditor(), 'textarea', HTMLTextAreaElement), note);
        await stabilizeAsync();
        const cancel = button('COMMON.CANCEL', dayEditor());
        click('CYCLE_TRACKING.SAVE_DAY');
        expect(pending.observed).toBe(true);
        expect(cancel.disabled).toBe(false);
        cancel.click();
        await stabilizeAsync();
        expect(cancel.isConnected).toBe(true);
        expect(cancel.disabled).toBe(true);
        expect(button('CYCLE_TRACKING.SAVE_DAY').disabled).toBe(true);
        click('CYCLE_TRACKING.SAVE_DAY');
        expect(upsertDay).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, expect.objectContaining({ date: TODAY, notes: note }));

        pending.error(API_ERROR);
        await stabilizeAsync();
        expect(document.body.textContent).toContain('CYCLE_TRACKING.SAVE_DAY_FAILED');
        expect(requiredElementOfType(dayEditor(), 'textarea', HTMLTextAreaElement).value).toBe(note);
        await waitAndClickAsync('CYCLE_TRACKING.SAVE_DAY');
        await stabilizeAsync();
        expect(upsertDay).toHaveBeenCalledTimes(2);
        await waitForDialogCloseAsync(DAY_EDITOR);
        expectSelectedNote(page, note);

        click('CYCLE_HERO.WELLBEING', page);
        await stabilizeAsync();
        expect(requiredElementOfType(dayEditor(), 'textarea', HTMLTextAreaElement).value).toBe(note);
        click('COMMON.CANCEL');
        await stabilizeAsync();
        expect(document.querySelector(DAY_EDITOR)).toBeNull();
    });
});

describe('Cycle diary links from the dashboard', () => {
    it('keeps the selected calendar day through loading without automatically opening or writing an entry', async () => {
        const pending = new Subject<CycleResponse>();
        getCurrent.mockReturnValueOnce(pending);
        const key = '2026-08-15';
        const harness = await RouterTestingHarness.create(`${CYCLE_ROUTE}?date=${key}`);
        const host = cycleRouteHost(harness);
        expect(host.querySelector('fd-cycle-journal-hero')).toBeNull();
        pending.next(cycleProfile({ dayNotes: [{ date: calendarDate(key), notes: 'Earlier entry' }] }));
        pending.complete();
        harness.detectChanges();
        expectSelectedNote(host, 'Earlier entry');
        expect(document.querySelector(DAY_EDITOR)).toBeNull();
        openCalendarDayEditor(harness, key);
        harness.detectChanges();
        expect(requiredElementOfType(dayEditor(), 'textarea', HTMLTextAreaElement).value).toBe('Earlier entry');
        expect(upsertDay).not.toHaveBeenCalled();
        click('COMMON.CANCEL', dayEditor());
        harness.detectChanges();
        click('CYCLE_HERO.WELLBEING', host);
        harness.detectChanges();
        expect(selectedCalendarDate(host)).toBe(TODAY);
        expect(requiredElementOfType(dayEditor(), 'textarea', HTMLTextAreaElement).value).toBe('');
        expect(upsertDay).not.toHaveBeenCalled();
    });

    it('updates a reused route and falls back to today for invalid or future query dates', async () => {
        const harness = await RouterTestingHarness.create(`${CYCLE_ROUTE}?date=2026-07-30`);
        const host = cycleRouteHost(harness);
        expect(selectedCalendarDate(host)).toBe('2026-07-30');
        for (const date of ['2026-02-30', '2026-08-18', '2026-08-15T00:00:00Z', 'invalid']) {
            await harness.navigateByUrl(`${CYCLE_ROUTE}?date=${date}`, CycleTrackingPageComponent);
            expect(selectedCalendarDate(host)).toBe(TODAY);
            expect(document.querySelector(DAY_EDITOR)).toBeNull();
        }
        expect(upsertDay).not.toHaveBeenCalled();
    });
});

describe('Cycle journal shortcuts', () => {
    const episode = {
        id: EPISODE_ID,
        cycleProfileId: CYCLE_ID,
        startDate: calendarDate('2026-08-15'),
        endDate: null,
        status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
        excludedFromPredictions: true,
    } as const;

    async function saveDateAsync(): Promise<void> {
        click('CYCLE_JOURNAL.CONFIRM', requiredElement(document.body, 'fd-cycle-period-entry'));
        await vi.waitFor(async () => {
            await stabilizeAsync();
            expect(document.querySelector('fd-cycle-period-entry')).toBeNull();
        });
    }

    it('records a past period start without submitting a day or assuming a flow', async () => {
        getCurrent.mockReturnValue(of(cycleProfile()));
        confirmPeriodStart.mockReturnValue(of(cycleProfile({ menstrualEpisodes: [episode] })));
        await renderAsync();
        requiredElementOfType(page, 'fd-cycle-calendar-card [data-date="2026-08-15"]', HTMLButtonElement).click();
        await stabilizeAsync();
        click('CYCLE_JOURNAL.START', dayEditor());
        await stabilizeAsync();
        expect(requiredElementOfType(document.body, 'fd-cycle-period-entry fd-ui-date-input input', HTMLInputElement).value).toMatch(/\d/u);
        expect(confirmPeriodStart).not.toHaveBeenCalled();
        await saveDateAsync();
        expect(confirmPeriodStart).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, episode.startDate);
        expect(upsertDay).not.toHaveBeenCalled();
        expect(selectedCalendarDate(page)).toBe('2026-08-15');
        expect(dayEditor().textContent).toContain('CYCLE_TRACKING.CONFIRMED_DAY_HINT');
    });

    it('keeps the date form on failure and preserves the original exclusion when setting the last day', async () => {
        getCurrent.mockReturnValue(of(cycleProfile({ menstrualEpisodes: [episode] })));
        updateMenstrualEpisode
            .mockReturnValueOnce(throwError(() => API_ERROR))
            .mockReturnValueOnce(of(cycleProfile({ menstrualEpisodes: [{ ...episode, endDate: calendarDate(TODAY) }] })));
        await renderAsync();
        click('CYCLE_HERO.END', page);
        await stabilizeAsync();
        const dialog = requiredElement(document.body, 'fd-cycle-period-entry');
        expect(requiredElementOfType(dialog, 'fd-ui-date-input input', HTMLInputElement).value).toBe('CYCLE_JOURNAL.TODAY');
        click('CYCLE_JOURNAL.CONFIRM', dialog);
        await vi.waitFor(async () => {
            await stabilizeAsync();
            expect(dialog.textContent).toContain('CYCLE_TRACKING.EPISODE_SAVE_FAILED');
        });
        await saveDateAsync();
        expect(updateMenstrualEpisode).toHaveBeenLastCalledWith(CYCLE_ID, EPISODE_ID, {
            startDate: episode.startDate,
            endDate: TODAY,
            excludedFromPredictions: true,
        });
        expect(upsertDay).not.toHaveBeenCalled();
    });

    it('asks about intensity only after a symptom is selected and does not write on cancel', async () => {
        await renderAsync();
        click('CYCLE_HERO.WELLBEING', requiredElement(page, 'fd-cycle-journal-hero'));
        await stabilizeAsync();
        const editor = dayEditor();
        expect(editor.closest('[role="dialog"]')).toBeInstanceOf(HTMLElement);
        const header = requiredElement(editor, 'form fd-ui-dialog-shell .fd-ui-dialog__header');
        expect(requiredElement(header, 'h2.fd-ui-dialog__title').textContent).toContain('CYCLE_TRACKING.LOG_DAY_TITLE');
        expect(editor.querySelector('.cycle-day-editor__intensities')).toBeNull();
        const picker = requiredElement(editor, '.cycle-day-editor__symptom-picker');
        expect(picker.querySelectorAll('button')).toHaveLength(CYCLE_SYMPTOM_FIELDS.length);
        click('CYCLE_TRACKING.SYMPTOM_CRAVING', picker);
        await stabilizeAsync();
        const severity = requiredElement(editor, '[data-symptom="craving"]');
        click('CYCLE_TRACKING.SYMPTOM_IMPACT_6', severity);
        await stabilizeAsync();
        expect(button('CYCLE_TRACKING.SYMPTOM_IMPACT_6', severity).getAttribute('aria-pressed')).toBe('true');
        click('COMMON.CLOSE', header);
        await stabilizeAsync();
        expect(editor.isConnected).toBe(false);
        expect(upsertDay).not.toHaveBeenCalled();
    });
});

describe('Cycle diary history', () => {
    it('displays only the selected journal panel and returns to days when the journal reopens', async () => {
        await renderAsync();
        for (const selector of Object.values(JOURNAL_PANELS)) {
            expect(document.querySelector(selector)).toBeNull();
        }

        const journal = openJournal(page);
        for (const tab of ['DAYS', 'PERIODS', 'FORECAST', 'FACTORS', 'NUTRITION', 'EXPORT'] as const) {
            const selected = showJournalPanel(page, tab);
            const visible = Object.values(JOURNAL_PANELS)
                .map(selector => requiredElement(journal, selector))
                .filter(panel => panel.closest('[hidden]') === null);
            expect(visible).toHaveLength(1);
            expect(visible[0]).toBe(selected);
            expect(journal.querySelectorAll('button[aria-pressed="true"]')).toHaveLength(1);
        }
        closeJournal();
        const reopened = openJournal(page);
        expect(button('CYCLE_JOURNAL.TAB_DAYS', reopened).getAttribute('aria-pressed')).toBe('true');
    });

    it('opens nutrition preferences from the journal without granting consent', async () => {
        await renderAsync();
        showJournalPanel(page, 'NUTRITION');
        click('CYCLE_TRACKING.SETTINGS_TITLE', requiredElement(document.body, JOURNAL));
        await stabilizeAsync();
        expect(permissionCheckbox(settingsDialog(), 'CYCLE_TRACKING.CONSENT_NUTRITION').checked).toBe(false);
        expect(updateConsent).not.toHaveBeenCalled();
    });

    it('opens the full day list in the journal and removes only the confirmed day', async () => {
        const dates = ['2026-08-11', '2026-08-12', '2026-08-13', '2026-08-14', '2026-08-15', '2026-08-16'];
        const dayNotes = dates.map((date, index) => ({ date: calendarDate(date), notes: `Diary entry ${index + 1}` }));
        getCurrent.mockReturnValue(of(cycleProfile({ dayNotes })));
        clearDay.mockReturnValue(of(void 0));
        await renderAsync();

        expect(document.querySelector(JOURNAL)).toBeNull();
        expect(page.querySelector('fd-cycle-day-item')).toBeNull();
        const journal = openJournal(page);
        const days = requiredElement(journal, JOURNAL_PANELS.DAYS);
        expect(days.closest('[hidden]')).toBeNull();
        expect(days.querySelectorAll('fd-cycle-day-item')).toHaveLength(dates.length);
        const oldest = showJournalEntry(page, 'Diary entry 1');

        click('CYCLE_TRACKING.CLEAR_DAY', oldest);
        await stabilizeAsync();
        click('COMMON.CANCEL', requiredElement(document.body, CONFIRM_DIALOG));
        await stabilizeAsync();
        expect(clearDay).not.toHaveBeenCalled();
        expect(oldest.isConnected).toBe(true);

        click('CYCLE_TRACKING.CLEAR_DAY', oldest);
        await stabilizeAsync();
        getCurrent.mockReturnValue(of(cycleProfile({ dayNotes: dayNotes.slice(1) })));
        click('CYCLE_TRACKING.CLEAR_DAY', requiredElement(document.body, CONFIRM_DIALOG));
        await stabilizeAsync();
        expect(clearDay).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, dates[0]);
        expect(oldest.isConnected).toBe(false);
        expect(days.querySelectorAll('fd-cycle-day-item')).toHaveLength(dates.length - 1);
        closeJournal();
        expect(document.querySelector(JOURNAL)).toBeNull();
        expect(showJournalPanel(page, 'DAYS').querySelectorAll('fd-cycle-day-item')).toHaveLength(dates.length - 1);
    });
});

describe('Cycle preferences', () => {
    it('retains a changed cycle length after an unsuccessful save and reopens with the persisted setting', async () => {
        const updatedLength = 32;
        updateSettings
            .mockReturnValueOnce(throwError(() => API_ERROR))
            .mockReturnValueOnce(of(cycleProfile({ averageCycleLength: updatedLength })));
        await renderAsync();

        click('CYCLE_TRACKING.SETTINGS_TITLE', page);
        await stabilizeAsync();
        const dialog = settingsDialog();
        expect(dialog.closest('[role="dialog"]')).toBeInstanceOf(HTMLElement);
        expect(requiredElement(dialog, '.fd-ui-dialog__title').textContent).toContain('CYCLE_TRACKING.SETTINGS_TITLE');
        const length = settingsLength(requiredElement(dialog, '.cycle-settings__body'));
        expect(length.value).toBe('28');
        input(length, String(updatedLength));
        await stabilizeAsync();
        click('CYCLE_TRACKING.SAVE_SETTINGS', requiredElement(dialog, '.cycle-settings__footer'));
        await stabilizeAsync();
        expect(document.body.textContent).toContain('CYCLE_TRACKING.SAVE_SETTINGS_FAILED');
        expect(length.value).toBe(String(updatedLength));

        await waitAndClickAsync('CYCLE_TRACKING.SAVE_SETTINGS');
        await stabilizeAsync();
        expect(updateSettings).toHaveBeenCalledTimes(2);
        expect(updateSettings).toHaveBeenLastCalledWith(CYCLE_ID, expect.objectContaining({ averageCycleLength: updatedLength }));
        await waitForDialogCloseAsync(SETTINGS_DIALOG);

        click('CYCLE_TRACKING.SETTINGS_TITLE', page);
        await stabilizeAsync();
        expect(settingsLength(settingsDialog()).value).toBe(String(updatedLength));
    });

    it('keeps the cycle after cancellation and locks its settings while confirmed deletion is pending', async () => {
        const pending = new Subject<void>();
        deleteCycle.mockReturnValue(pending);
        await renderAsync();
        click('CYCLE_TRACKING.SETTINGS_TITLE', page);
        await stabilizeAsync();

        const dialog = settingsDialog();
        const backdrop = requiredElement(document.body, '.fd-ui-dialog-backdrop');
        click('CYCLE_TRACKING.DELETE_CYCLE', dialog);
        await stabilizeAsync();
        click('COMMON.CANCEL', requiredElement(document.body, 'fd-ui-confirm-dialog'));
        await stabilizeAsync();
        expect(deleteCycle).not.toHaveBeenCalled();
        const deleteButton = button('CYCLE_TRACKING.DELETE_CYCLE', dialog);

        deleteButton.click();
        await stabilizeAsync();
        click('CYCLE_TRACKING.DELETE_CYCLE', requiredElement(document.body, CONFIRM_DIALOG));
        expect(pending.observed).toBe(true);
        expect(deleteButton.disabled).toBe(false);
        deleteButton.click();
        backdrop.click();
        await stabilizeAsync();

        expect(deleteCycle).toHaveBeenCalledExactlyOnceWith(CYCLE_ID);
        expect(document.querySelector(CONFIRM_DIALOG)).toBeNull();
        expect(dialog.isConnected).toBe(true);
        expect(deleteButton.disabled).toBe(true);

        pending.next(undefined);
        pending.complete();
        await waitForDialogCloseAsync(SETTINGS_DIALOG);
        expect(document.querySelector(SETTINGS_DIALOG)).toBeNull();
        expect(page.querySelector<HTMLElement>('.cycle-tracking__setup-card')?.hidden).toBe(false);
    });
});

describe('Cycle profile deletion while a refresh replaces its owner', () => {
    it('does not let a confirmation for the previous profile remove its replacement', async () => {
        const { harness, host, http, reload, replacement } = await openCycleDeletionWithPendingRetryAsync();
        const oldConfirmation = requiredElement(document.body, CONFIRM_DIALOG);
        const oldDelete = button('CYCLE_TRACKING.DELETE_CYCLE', oldConfirmation);
        loadReplacementCycle(reload, replacement, harness);
        expectSelectedNote(host, REPLACEMENT_DELETION_NOTE);
        expect(oldDelete.isConnected).toBe(true);
        expect(oldDelete.disabled).toBe(false);

        oldDelete.click();
        const replacementRequest = cycleDeletionRequest(replacement.id);
        http.expectNone(replacementRequest, 'a confirmation for the previous cycle must not delete the replacement');
        await harness.fixture.whenStable();
        harness.detectChanges();
        confirmCycleDeletion(harness);
        http.expectOne(replacementRequest).flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await harness.fixture.whenStable();
        harness.detectChanges();
        expect(requiredElement(host, '.cycle-tracking__setup-card').hidden).toBe(false);
        http.verify();
    });

    it.each(['success', 'failure'] as const)('keeps replacement state after a previous DELETE returns %s', async outcome => {
        const { harness, host, http, reload, original, replacement } = await openCycleDeletionWithPendingRetryAsync();
        click('CYCLE_TRACKING.DELETE_CYCLE', requiredElement(document.body, CONFIRM_DIALOG));
        const pending = http.expectOne(cycleDeletionRequest(original.id));
        loadReplacementCycle(reload, replacement, harness);
        expectSelectedNote(host, REPLACEMENT_DELETION_NOTE);

        if (outcome === 'success') {
            pending.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        } else {
            pending.flush({ error: 'Cycle.NotFound' }, { status: HttpStatusCode.NotFound, statusText: 'Not Found' });
        }
        await harness.fixture.whenStable();
        harness.detectChanges();

        expectSelectedNote(host, REPLACEMENT_DELETION_NOTE);
        const facade = harness.routeDebugElement?.injector.get(CycleTrackingFacade);
        expect(facade?.settingsError()).toBeNull();
        http.expectNone(cycleDeletionRequest(replacement.id));
        http.verify();
    });

    it('keeps replacement deletion locked when a previous DELETE finishes', async () => {
        const { harness, host, http, reload, original, replacement } = await openCycleDeletionWithPendingRetryAsync();
        click('CYCLE_TRACKING.DELETE_CYCLE', requiredElement(document.body, CONFIRM_DIALOG));
        const previous = http.expectOne(cycleDeletionRequest(original.id));
        loadReplacementCycle(reload, replacement, harness);
        click('CYCLE_TRACKING.SETTINGS_TITLE', host);
        harness.detectChanges();
        expect(document.querySelector(SETTINGS_DIALOG)).toBeInstanceOf(HTMLElement);
        const dialog = settingsDialog();
        const deleteButton = button('CYCLE_TRACKING.DELETE_CYCLE', dialog);
        deleteButton.click();
        harness.detectChanges();
        click('CYCLE_TRACKING.DELETE_CYCLE', requiredElement(document.body, CONFIRM_DIALOG));
        const current = http.expectOne(cycleDeletionRequest(replacement.id));
        harness.detectChanges();
        expect(deleteButton.disabled).toBe(true);

        previous.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await harness.fixture.whenStable();
        harness.detectChanges();
        expectSelectedNote(host, REPLACEMENT_DELETION_NOTE);
        expect(dialog.isConnected).toBe(true);
        expect(deleteButton.disabled).toBe(true);

        current.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await harness.fixture.whenStable();
        harness.detectChanges();
        expect(requiredElement(host, '.cycle-tracking__setup-card').hidden).toBe(false);
        http.verify();
    });
});

const REPLACEMENT_DELETION_NOTE = 'Replacement journal survives deletion of the old profile';

async function openCycleDeletionWithPendingRetryAsync(): Promise<{
    harness: RouterTestingHarness;
    host: HTMLElement;
    http: HttpTestingController;
    reload: Subject<CycleResponse>;
    original: CycleResponse;
    replacement: CycleResponse;
}> {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const transport = TestBed.runInInjectionContext(() => new CyclesService());
    deleteCycle.mockImplementation(id => transport.deleteCycle(id));
    const removedNote = 'Journal entry removed ahead of the cycle retry';
    const original = cycleProfile({
        id: entityId<'cycle-profile'>('00000000-0000-4000-8000-000000000014'),
        dayNotes: [{ date: calendarDate('2026-08-16'), notes: removedNote }],
    });
    const replacement = cycleProfile({
        id: entityId<'cycle-profile'>('00000000-0000-4000-8000-000000000015'),
        dayNotes: [{ date: calendarDate(TODAY), notes: REPLACEMENT_DELETION_NOTE }],
    });
    const reload = new Subject<CycleResponse>();
    getCurrent.mockReturnValueOnce(of(original)).mockReturnValueOnce(of(null)).mockReturnValueOnce(reload);
    clearDay.mockReturnValueOnce(of(void 0));
    const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
    const host = await retryAfterJournalRemovalAsync(harness, removedNote);
    expect(reload.observed).toBe(true);
    harness.detectChanges();
    click('CYCLE_TRACKING.SETTINGS_TITLE', host);
    harness.detectChanges();
    click('CYCLE_TRACKING.DELETE_CYCLE', settingsDialog());
    harness.detectChanges();
    return { harness, host, http, reload, original, replacement };
}

function cycleDeletionRequest(id: CycleResponse['id']): { method: string; url: string } {
    return { method: 'DELETE', url: `${environment.apiUrls.cycles}/${id}` };
}

it('keeps an episode deletion confirmation on the profile that opened it', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const transport = TestBed.runInInjectionContext(() => new CyclesService());
    deleteMenstrualEpisode.mockImplementation((cycleId, episodeId) => transport.deleteMenstrualEpisode(cycleId, episodeId));
    const removedNote = 'Journal entry removed before retrying Cycle history';
    const replacementNote = 'Replacement profile has its own confirmed episode';
    const original = profileWithEpisodeAndJournal(
        '00000000-0000-4000-8000-000000000016',
        '00000000-0000-4000-8000-000000000018',
        removedNote,
        '2026-08-16',
    );
    const replacement = profileWithEpisodeAndJournal(
        '00000000-0000-4000-8000-000000000017',
        '00000000-0000-4000-8000-000000000019',
        replacementNote,
        TODAY,
    );
    const reload = new Subject<CycleResponse>();
    getCurrent.mockReturnValueOnce(of(original.profile)).mockReturnValueOnce(of(null)).mockReturnValueOnce(reload);
    clearDay.mockReturnValueOnce(of(void 0));
    const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
    const host = await retryAfterJournalRemovalAsync(harness, removedNote);
    expect(reload.observed).toBe(true);

    const history = openRoutedEpisodeHistory(harness);
    click('CYCLE_TRACKING.DELETE_EPISODE', history);
    harness.detectChanges();
    const oldDelete = button('CYCLE_TRACKING.DELETE_EPISODE', requiredElement(document.body, CONFIRM_DIALOG));
    loadReplacementCycle(reload, replacement.profile, harness);
    expect(history.isConnected).toBe(false);
    expectSelectedNote(host, replacementNote);
    expect(oldDelete.isConnected).toBe(true);
    expect(oldDelete.disabled).toBe(false);

    oldDelete.click();
    const wrongRequests = http.match(episodeDeletionRequest(replacement.profile.id, original.episodeId));
    for (const request of wrongRequests) {
        request.flush(
            { error: 'Validation.Invalid', errors: { menstrualEpisodeId: ['Menstrual episode was not found for this cycle profile.'] } },
            { status: HttpStatusCode.BadRequest, statusText: 'Bad Request' },
        );
    }
    await harness.fixture.whenStable();
    harness.detectChanges();
    const currentHistory = openRoutedEpisodeHistory(harness);
    const visibleError = currentHistory.querySelector('fd-ui-form-error:not([hidden])')?.textContent.trim() ?? null;

    click('CYCLE_TRACKING.DELETE_EPISODE', currentHistory);
    harness.detectChanges();
    click('CYCLE_TRACKING.DELETE_EPISODE', requiredElement(document.body, CONFIRM_DIALOG));
    http.expectOne(episodeDeletionRequest(replacement.profile.id, replacement.episodeId)).flush({
        ...replacement.profile,
        menstrualEpisodes: [],
    });
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(currentHistory.textContent).toContain('CYCLE_TRACKING.EPISODE_HISTORY_EMPTY');
    expect(visibleError).toBeNull();
    expect(wrongRequests).toHaveLength(0);
    http.verify();
});

it('lets the replacement profile edit its episode while the previous save was pending', async () => {
    const { harness, host, http, retry, previousSave } = await preparePendingEpisodeSaveWithRetryAsync();
    const replacementNote = 'Journal entry from the replacement episode profile';
    const replacement = profileWithEpisodeAndJournal(
        '00000000-0000-4000-8000-000000000021',
        '00000000-0000-4000-8000-000000000023',
        replacementNote,
        TODAY,
    );
    loadReplacementCycle(retry, replacement.profile, harness);
    expect(document.querySelector(JOURNAL)).toBeNull();
    expectSelectedNote(host, replacementNote);
    const replacementHistory = openRoutedEpisodeHistory(harness);
    const replacementEdit = button('CYCLE_TRACKING.EDIT_EPISODE', replacementHistory);
    expect(replacementEdit.disabled).toBe(false);

    replacementEdit.click();
    harness.detectChanges();
    // The next native click arrives after the earlier submission promises settle.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    harness.detectChanges();
    click('CYCLE_TRACKING.SAVE_EPISODE', replacementHistory);
    const replacementSave = await vi.waitFor(() => http.expectOne(episodeUpdateRequest(replacement.profile.id, replacement.episodeId)));
    expect(replacementSave.request.body).toEqual({ startDate: TRACKING_START, endDate: null });
    harness.detectChanges();
    expect(previousSave.cancelled).toBe(true);
    expect(button('CYCLE_TRACKING.SAVE_EPISODE', replacementHistory).disabled).toBe(true);
    expect(replacementHistory.textContent).not.toContain('CYCLE_TRACKING.EPISODE_SAVE_FAILED');
    replacementSave.flush(replacement.profile);
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(button('CYCLE_TRACKING.EDIT_EPISODE', replacementHistory).disabled).toBe(false);
    });
    http.verify();
});

it('keeps an episode save pending when Journal Retry still returns the same profile', async () => {
    const { harness, host, http, previous, retry, previousSave } = await preparePendingEpisodeSaveWithRetryAsync();
    loadReplacementCycle(retry, previous.profile, harness);
    const history = showJournalPanel(host, 'PERIODS');

    expect(previousSave.cancelled).toBe(false);
    expect(button('CYCLE_TRACKING.SAVE_EPISODE', history).disabled).toBe(true);

    previousSave.flush(previous.profile);
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(button('CYCLE_TRACKING.EDIT_EPISODE', history).disabled).toBe(false);
    });
    http.verify();
});

it.each([
    { scenario: 'ignores an enabled episode Save after Journal Retry removes its row', removesEpisode: true },
    { scenario: 'preserves an edited episode end date when Journal Retry retains its row', removesEpisode: false },
])('$scenario', async ({ removesEpisode }) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const transport = TestBed.runInInjectionContext(() => new CyclesService());
    updateMenstrualEpisode.mockImplementation((profileId, episodeId, update) =>
        transport.updateMenstrualEpisode(profileId, episodeId, update),
    );
    const removedNote = 'Journal entry removed before the episode list reloads';
    const { profile, episodeId } = profileWithEpisodeAndJournal(
        '00000000-0000-4000-8000-000000000020',
        '00000000-0000-4000-8000-000000000022',
        removedNote,
        '2026-08-16',
    );
    const episodes = profile.menstrualEpisodes?.map(episode => ({ ...episode, endDate: calendarDate(TRACKING_START) }));
    const retry = new Subject<CycleResponse>();
    getCurrent
        .mockReturnValueOnce(of({ ...profile, menstrualEpisodes: episodes }))
        .mockReturnValueOnce(of(null))
        .mockReturnValueOnce(retry);
    clearDay.mockReturnValueOnce(of(void 0));
    const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
    await retryAfterJournalRemovalAsync(harness, removedNote);
    expect(retry.observed).toBe(true);

    const history = openRoutedEpisodeHistory(harness);
    click('CYCLE_TRACKING.EDIT_EPISODE', history);
    harness.detectChanges();
    click('CYCLE_TRACKING.CLEAR_EPISODE_END_DATE', history);
    harness.detectChanges();
    const save = button('CYCLE_TRACKING.SAVE_EPISODE', history);
    const reloaded = { ...profile, dayNotes: [], menstrualEpisodes: removesEpisode ? [] : episodes };
    retry.next(reloaded);
    retry.complete();

    expect(save.isConnected).toBe(true);
    expect(save.disabled).toBe(false);
    save.click();
    const request = episodeUpdateRequest(profile.id, episodeId);
    if (removesEpisode) {
        http.expectNone(request);
        harness.detectChanges();
        expect(history.textContent).toContain('CYCLE_TRACKING.EPISODE_HISTORY_EMPTY');
        expect(history.querySelector('form')).toBeNull();
    } else {
        const update = http.expectOne(request);
        expect(update.request.body).toEqual({ startDate: TRACKING_START, endDate: null });
        update.flush({ ...reloaded, menstrualEpisodes: episodes?.map(episode => ({ ...episode, endDate: null })) });
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(history.querySelector('form')).toBeNull();
        });
    }
    http.verify();
});

async function preparePendingEpisodeSaveWithRetryAsync(): Promise<{
    harness: RouterTestingHarness;
    host: HTMLElement;
    http: HttpTestingController;
    previous: { profile: CycleResponse; episodeId: MenstrualEpisodeId };
    retry: Subject<CycleResponse>;
    previousSave: TestRequest;
}> {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const transport = TestBed.runInInjectionContext(() => new CyclesService());
    updateMenstrualEpisode.mockImplementation((profileId, episodeId, update) =>
        transport.updateMenstrualEpisode(profileId, episodeId, update),
    );
    const removedNote = 'Journal entry removed ahead of the episode retry';
    const previous = profileWithEpisodeAndJournal(
        '00000000-0000-4000-8000-000000000020',
        '00000000-0000-4000-8000-000000000022',
        removedNote,
        '2026-08-16',
    );
    const retry = new Subject<CycleResponse>();
    getCurrent.mockReturnValueOnce(of(previous.profile)).mockReturnValueOnce(of(null)).mockReturnValueOnce(retry);
    clearDay.mockReturnValueOnce(of(void 0));
    const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
    const host = await retryAfterJournalRemovalAsync(harness, removedNote);
    expect(retry.observed).toBe(true);

    const history = openRoutedEpisodeHistory(harness);
    click('CYCLE_TRACKING.EDIT_EPISODE', history);
    harness.detectChanges();
    click('CYCLE_TRACKING.SAVE_EPISODE', history);
    const previousSave = await vi.waitFor(() => http.expectOne(episodeUpdateRequest(previous.profile.id, previous.episodeId)));
    expect(previousSave.request.body).toEqual({ startDate: TRACKING_START, endDate: null });
    expect(previousSave.cancelled).toBe(false);
    return { harness, host, http, previous, retry, previousSave };
}

function episodeUpdateRequest(profileId: CycleResponse['id'], episodeId: MenstrualEpisodeId): { method: string; url: string } {
    return { method: 'PUT', url: `${environment.apiUrls.cycles}/${profileId}/menstrual-episodes/${episodeId}` };
}

function profileWithEpisodeAndJournal(
    rawProfileId: string,
    rawEpisodeId: string,
    note: string,
    date: string,
): { profile: CycleResponse; episodeId: MenstrualEpisodeId } {
    const profileId = entityId<'cycle-profile'>(rawProfileId);
    const episodeId = entityId<'menstrual-episode'>(rawEpisodeId);
    return {
        profile: cycleProfile({
            id: profileId,
            dayNotes: [{ date: calendarDate(date), notes: note }],
            menstrualEpisodes: [
                {
                    id: episodeId,
                    cycleProfileId: profileId,
                    startDate: calendarDate(TRACKING_START),
                    endDate: null,
                    status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
                    excludedFromPredictions: false,
                },
            ],
        }),
        episodeId,
    };
}

function episodeDeletionRequest(profileId: CycleResponse['id'], episodeId: MenstrualEpisodeId): { method: string; url: string } {
    return { method: 'DELETE', url: `${environment.apiUrls.cycles}/${profileId}/menstrual-episodes/${episodeId}` };
}

describe('Cycle exports', () => {
    it('routes regular and password-protected exports separately and surfaces failures on the page', async () => {
        const pending = new Subject<void>();
        exportCycle.mockReturnValue(pending);
        exportSensitiveCycle.mockReturnValue(of(void 0));
        const range = { dateFrom: TRACKING_START, dateTo: TODAY, timeZoneOffsetMinutes: -new Date().getTimezoneOffset() };
        await renderAsync();

        const panel = showJournalPanel(page, 'EXPORT');
        const journal = requiredElement(document.body, JOURNAL);
        click('CYCLE_TRACKING.EXPORT_CYCLE', panel);
        await stabilizeAsync();
        const sensitiveExport = button('CYCLE_TRACKING.SENSITIVE_EXPORT_TITLE', panel);
        click('CYCLE_TRACKING.EXPORT_CYCLE', requiredElement(document.body, 'fd-cycle-export-dialog'));
        expect(pending.observed).toBe(true);
        expect(sensitiveExport.disabled).toBe(false);
        sensitiveExport.click();
        await stabilizeAsync();

        expect(exportCycle).toHaveBeenCalledExactlyOnceWith(range);
        expect(document.querySelector('fd-cycle-export-dialog')).toBeNull();
        expect(sensitiveExport.disabled).toBe(true);
        expect(exportSensitiveCycle).not.toHaveBeenCalled();

        pending.error(API_ERROR);
        await stabilizeAsync();
        expect(journal.textContent).toContain('CYCLE_TRACKING.EXPORT_FAILED');
        expect(sensitiveExport.disabled).toBe(false);

        click('CYCLE_TRACKING.SENSITIVE_EXPORT_TITLE', panel);
        await stabilizeAsync();
        const dialog = requiredElement(document.body, 'fd-cycle-export-dialog');
        click('CYCLE_TRACKING.SENSITIVE_EXPORT_CONFIRM', dialog);
        await stabilizeAsync();
        expect(exportSensitiveCycle).not.toHaveBeenCalled();

        input(requiredElementOfType(dialog, 'input[type="password"]', HTMLInputElement), 'test-password');
        await stabilizeAsync();
        click('CYCLE_TRACKING.SENSITIVE_EXPORT_CONFIRM', dialog);
        await stabilizeAsync();
        expect(exportSensitiveCycle).toHaveBeenCalledExactlyOnceWith({ ...range, currentPassword: 'test-password' });
        expect(exportCycle).toHaveBeenCalledOnce();
        expect(journal.textContent).not.toContain('CYCLE_TRACKING.EXPORT_FAILED');
    });
});

describe('Cycle episode history', () => {
    it('switches from an ambiguous forecast to episode history and lets the user review, exclude and delete the episode', async () => {
        const episode = {
            id: EPISODE_ID,
            cycleProfileId: CYCLE_ID,
            startDate: calendarDate(TRACKING_START),
            endDate: null,
            status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
            excludedFromPredictions: false,
        };
        const profile = cycleProfile({
            menstrualEpisodes: [episode],
            predictions: {
                nextPeriodStartFrom: null,
                nextPeriodStartTo: null,
                ovulationFrom: null,
                ovulationTo: null,
                pmsWindowStart: null,
                pmsWindowEnd: null,
                confidence: 'Low',
                rationale: '',
                reasonCodes: ['ambiguous_episode_history'],
            },
        });
        getCurrent.mockReturnValue(of(profile));
        updateMenstrualEpisode.mockReturnValue(of({ ...profile, menstrualEpisodes: [{ ...episode, excludedFromPredictions: true }] }));
        deleteMenstrualEpisode.mockReturnValue(of({ ...profile, menstrualEpisodes: [] }));
        await renderAsync();

        const forecast = showJournalPanel(page, 'FORECAST');
        const journal = requiredElement(document.body, JOURNAL);
        const card = requiredElement(journal, JOURNAL_PANELS.PERIODS);
        expect(card.closest('[hidden]')).not.toBeNull();
        click('CYCLE_TRACKING.CHECK_EPISODE_HISTORY', forecast);
        await stabilizeAsync();
        expect(card.closest('[hidden]')).toBeNull();
        expect(forecast.closest('[hidden]')).not.toBeNull();
        click('CYCLE_TRACKING.EDIT_EPISODE', card);
        await stabilizeAsync();
        expect(card.querySelector('form')).not.toBeNull();
        click('COMMON.CANCEL', card);
        await stabilizeAsync();
        expect(card.querySelector('form')).toBeNull();
        expect(updateMenstrualEpisode).not.toHaveBeenCalled();

        click('CYCLE_TRACKING.EXCLUDE_EPISODE', card);
        await stabilizeAsync();
        expect(updateMenstrualEpisode).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, EPISODE_ID, {
            startDate: TRACKING_START,
            endDate: null,
            excludedFromPredictions: true,
        });
        expect(card.textContent).toContain('CYCLE_TRACKING.EPISODE_EXCLUDED');
        expect(button('CYCLE_TRACKING.INCLUDE_EPISODE', card).disabled).toBe(false);

        click('CYCLE_TRACKING.DELETE_EPISODE', card);
        await stabilizeAsync();
        click('CYCLE_TRACKING.DELETE_EPISODE', requiredElement(document.body, 'fd-ui-confirm-dialog'));
        await stabilizeAsync();
        expect(deleteMenstrualEpisode).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, EPISODE_ID);
        expect(card.textContent).toContain('CYCLE_TRACKING.EPISODE_HISTORY_EMPTY');
    });
});

it('ignores a queued episode edit when a journal refresh reports that the episode was removed elsewhere', async () => {
    const note = 'Journal note removed before refreshing episode history';
    const { profile } = profileWithEpisodeAndJournal(CYCLE_ID, EPISODE_ID, note, TODAY);
    const refresh = new Subject<CycleResponse>();
    getCurrent.mockReturnValueOnce(of(profile)).mockReturnValueOnce(refresh);
    clearDay.mockReturnValueOnce(of(void 0));
    await renderAsync();

    click('CYCLE_TRACKING.CLEAR_DAY', showJournalEntry(page, note));
    await stabilizeAsync();
    click('CYCLE_TRACKING.CLEAR_DAY', requiredElement(document.body, CONFIRM_DIALOG));
    await stabilizeAsync();
    expect(clearDay).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, TODAY);
    expect(refresh.observed).toBe(true);

    const history = showJournalPanel(page, 'PERIODS');
    const oldEdit = button('CYCLE_TRACKING.EDIT_EPISODE', history);
    refresh.next({ ...profile, dayNotes: [], menstrualEpisodes: [] });
    refresh.complete();
    expect(oldEdit.isConnected).toBe(true);
    expect(oldEdit.disabled).toBe(false);
    oldEdit.click();
    await stabilizeAsync();

    expect(history.textContent).toContain('CYCLE_TRACKING.EPISODE_HISTORY_EMPTY');
    expect(history.querySelector('form')).toBeNull();
    expect(updateMenstrualEpisode).not.toHaveBeenCalled();
});

describe('Cycle route dialog ownership', () => {
    afterEach(() => {
        TestBed.inject(FdUiDialogService).closeAll();
    });

    it('discards a period date dialog when leaving the route before confirmation', async () => {
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = cycleRouteHost(harness);
        click('CYCLE_INSIGHTS.ADD_DATES', requiredElement(host, 'fd-cycle-history-card'));
        harness.detectChanges();
        expect(host.querySelector('fd-cycle-period-entry')).toBeNull();
        expect(document.querySelector('[role="dialog"] fd-cycle-period-entry')).not.toBeNull();
        await verifyRouteChangeClosesDialogAsync(harness, 'fd-cycle-period-entry');
        expect(confirmPeriodStart).not.toHaveBeenCalled();
        expect(updateMenstrualEpisode).not.toHaveBeenCalled();
    });

    it('discards the open sensitive export form when the route changes', async () => {
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        click('CYCLE_TRACKING.SENSITIVE_EXPORT_TITLE', showJournalPanel(cycleRouteHost(harness), 'EXPORT'));
        harness.detectChanges();
        const dialog = requiredElement(document.body, 'fd-cycle-export-dialog');
        const password = requiredElementOfType(dialog, 'input[type="password"]', HTMLInputElement);
        input(password, 'temporary-fixture-value');
        harness.detectChanges();

        await verifyRouteChangeClosesDialogAsync(harness, 'fd-cycle-export-dialog');
        expect(password.isConnected).toBe(false);
        expect(exportCycle).not.toHaveBeenCalled();
        expect(exportSensitiveCycle).not.toHaveBeenCalled();
    });

    it('dismisses day clearance during navigation before any diary write', async () => {
        getCurrent.mockReturnValue(of(cycleProfile({ dayNotes: [{ date: calendarDate(TODAY), notes: 'Saved entry' }] })));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const item = showJournalEntry(cycleRouteHost(harness), 'Saved entry');
        click('CYCLE_TRACKING.CLEAR_DAY', item);
        harness.detectChanges();

        await verifyRouteChangeClosesDialogAsync(harness, CONFIRM_DIALOG);
        expect(clearDay).not.toHaveBeenCalled();
    });

    it('dismisses unconfirmed profile deletion when the owner route and settings close', async () => {
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        click('CYCLE_TRACKING.SETTINGS_TITLE', cycleRouteHost(harness));
        harness.detectChanges();
        const dialog = settingsDialog();
        click('CYCLE_TRACKING.DELETE_CYCLE', dialog);
        harness.detectChanges();

        await verifyRouteChangeClosesDialogAsync(harness, CONFIRM_DIALOG);
        expect(document.querySelector(SETTINGS_DIALOG)).toBeNull();
        expect(deleteCycle).not.toHaveBeenCalled();
    });

    it('dismisses episode deletion without changing the episode when leaving history', async () => {
        const episode = {
            id: EPISODE_ID,
            cycleProfileId: CYCLE_ID,
            startDate: calendarDate(TRACKING_START),
            endDate: null,
            status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
            excludedFromPredictions: false,
        };
        getCurrent.mockReturnValue(of(cycleProfile({ menstrualEpisodes: [episode] })));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        click('CYCLE_TRACKING.DELETE_EPISODE', openRoutedEpisodeHistory(harness));
        harness.detectChanges();

        await verifyRouteChangeClosesDialogAsync(harness, CONFIRM_DIALOG);
        expect(deleteMenstrualEpisode).not.toHaveBeenCalled();
    });
});

function cycleRouteHost(harness: RouterTestingHarness): HTMLElement {
    if (harness.routeNativeElement === null) {
        throw new Error('Expected a rendered cycle test route');
    }
    return harness.routeNativeElement;
}

async function verifyRouteChangeClosesDialogAsync(harness: RouterTestingHarness, selector: string): Promise<void> {
    expect(document.querySelector(selector)).not.toBeNull();
    await harness.navigateByUrl(OTHER_ROUTE, CycleOtherRouteComponent);
    expect(cycleRouteHost(harness).textContent).toContain('Another page');
    expect(document.querySelector(selector)).toBeNull();
    expect(document.querySelector(JOURNAL)).toBeNull();
}

describe('Cycle factors', () => {
    it('discards an abandoned factor edit and can end the saved factor today', async () => {
        const factor: CycleFactor = {
            id: FACTOR_ID,
            cycleProfileId: CYCLE_ID,
            type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
            startDate: calendarDate(TRACKING_START),
            endDate: null,
            notes: 'Saved note',
        };
        const profile = cycleProfile({ factors: [factor] });
        getCurrent.mockReturnValue(of(profile));
        upsertFactor
            .mockReturnValueOnce(throwError(() => API_ERROR))
            .mockReturnValueOnce(of({ ...profile, factors: [{ ...factor, endDate: calendarDate(TODAY) }] }));
        await renderAsync();

        const card = showJournalPanel(page, 'FACTORS');
        click('CYCLE_TRACKING.EDIT_FACTOR', card);
        await stabilizeAsync();
        const notes = requiredElementOfType(card, 'textarea', HTMLTextAreaElement);
        expect(notes.value).toBe(factor.notes);
        input(notes, 'Abandoned draft');
        click('CYCLE_TRACKING.CANCEL_EDIT', card);
        await stabilizeAsync();
        expect(upsertFactor).not.toHaveBeenCalled();
        expect(notes.value).toBe('');

        click('CYCLE_TRACKING.END_FACTOR', card);
        await stabilizeAsync();
        expect(card.textContent).toContain('CYCLE_TRACKING.END_FACTOR_FAILED');
        click('CYCLE_TRACKING.END_FACTOR', card);
        await stabilizeAsync();
        expect(upsertFactor).toHaveBeenCalledTimes(2);
        expect(upsertFactor).toHaveBeenLastCalledWith(
            CYCLE_ID,
            expect.objectContaining({ factorId: FACTOR_ID, endDate: TODAY, notes: factor.notes }),
        );
        expect(card.textContent).not.toContain('CYCLE_TRACKING.END_FACTOR_FAILED');
        expect(card.querySelector('button[aria-label="CYCLE_TRACKING.END_FACTOR"]')).toBeNull();
    });
});

describe('Rendered Cycle Factor controls during profile replacement', () => {
    it('keeps a stale factor Update and Edit bound to the profile that rendered them', async () => {
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
        const http = TestBed.inject(HttpTestingController);
        const transport = TestBed.runInInjectionContext(() => new CyclesService());
        upsertFactor.mockImplementation((id, payload) => transport.upsertFactor(id, payload));
        const removedNote = 'Journal entry removed while switching cycle profiles';
        const oldFactor: CycleFactor = {
            id: FACTOR_ID,
            cycleProfileId: CYCLE_ID,
            type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
            startDate: calendarDate(TRACKING_START),
            endDate: null,
            notes: 'Previous profile factor',
        };
        const replacementId = entityId<'cycle-profile'>('00000000-0000-4000-8000-000000000011');
        const replacementFactor = {
            ...oldFactor,
            id: entityId<'cycle-factor'>('00000000-0000-4000-8000-000000000012'),
            cycleProfileId: replacementId,
            notes: 'Replacement profile factor',
        };
        const original = cycleProfile({
            dayNotes: [{ date: calendarDate('2026-08-16'), notes: removedNote }],
            factors: [oldFactor],
        });
        const replacement = cycleProfile({ id: replacementId, factors: [replacementFactor] });
        const reload = new Subject<CycleResponse>();
        getCurrent.mockReturnValueOnce(of(original)).mockReturnValueOnce(of(null)).mockReturnValueOnce(reload);
        clearDay.mockReturnValueOnce(of(void 0));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = await retryAfterJournalRemovalAsync(harness, removedNote);
        expect(reload.observed).toBe(true);
        const oldCard = showJournalPanel(host, 'FACTORS');
        const oldEdit = button('CYCLE_TRACKING.EDIT_FACTOR', oldCard);
        oldEdit.click();
        harness.detectChanges();
        const oldUpdate = button('CYCLE_TRACKING.UPDATE_FACTOR', oldCard);
        const request = { method: 'PUT', url: `${environment.apiUrls.cycles}/${replacementId}/factors` };

        reload.next(replacement);
        reload.complete();
        expect(oldEdit.isConnected).toBe(true);
        expect(oldEdit.disabled).toBe(false);
        expect(oldUpdate.isConnected).toBe(true);
        expect(oldUpdate.disabled).toBe(false);
        oldEdit.click();
        oldUpdate.click();
        http.expectNone(request, 'the previous profile’s Update button must not create a factor in its replacement');
        harness.detectChanges();

        expect(oldCard.isConnected).toBe(false);
        const card = showJournalPanel(host, 'FACTORS');
        const notes = requiredElementOfType(card, 'textarea', HTMLTextAreaElement);
        expect(notes.value).toBe('');
        click('CYCLE_TRACKING.EDIT_FACTOR', card);
        harness.detectChanges();
        expect(notes.value).toBe(replacementFactor.notes);
        const newNotes = 'Edited replacement factor';
        input(notes, newNotes);
        harness.detectChanges();
        click('CYCLE_TRACKING.UPDATE_FACTOR', card);
        const saved = http.expectOne(request);
        expect(saved.request.body).toMatchObject({ factorId: replacementFactor.id, notes: newNotes });
        saved.flush({ ...replacement, factors: [{ ...replacementFactor, notes: newNotes }] });
        await harness.fixture.whenStable();
        harness.detectChanges();
        expect(notes.value).toBe('');
        http.verify();
    });
});

describe('Cycle factor draft during profile replacement', () => {
    it('starts a fresh factor after Retry loads a replacement profile', async () => {
        const removedNote = 'Journal entry to remove before replacing the profile';
        const oldFactor: CycleFactor = {
            id: FACTOR_ID,
            cycleProfileId: CYCLE_ID,
            type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
            startDate: calendarDate(TRACKING_START),
            endDate: null,
            notes: 'A saved factor',
        };
        const oldProfile = cycleProfile({
            factors: [oldFactor],
            dayNotes: [{ date: calendarDate('2026-08-16'), notes: removedNote }],
        });
        const replacementId = entityId<'cycle-profile'>('factor-draft-replacement-cycle');
        const replacementNote = 'Replacement profile journal';
        const replacement = cycleProfile({
            id: replacementId,
            dayNotes: [{ date: calendarDate(TODAY), notes: replacementNote }],
            factors: [
                {
                    ...oldFactor,
                    id: entityId<'cycle-factor'>('replacement-factor-1'),
                    cycleProfileId: replacementId,
                    notes: 'B saved factor',
                },
            ],
        });
        const retry = new Subject<CycleResponse>();
        getCurrent.mockReturnValueOnce(of(oldProfile)).mockReturnValueOnce(of(null)).mockReturnValueOnce(retry);
        clearDay.mockReturnValueOnce(of(void 0));
        upsertFactor.mockReturnValueOnce(of(replacement));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = await retryAfterJournalRemovalAsync(harness, removedNote);
        expect(retry.observed).toBe(true);
        const oldCard = showJournalPanel(host, 'FACTORS');
        click('CYCLE_TRACKING.EDIT_FACTOR', oldCard);
        harness.detectChanges();
        const oldDraft = 'A unsaved factor notes';
        input(requiredElementOfType(oldCard, 'textarea', HTMLTextAreaElement), oldDraft);
        harness.detectChanges();
        expect(button('CYCLE_TRACKING.UPDATE_FACTOR', oldCard).disabled).toBe(false);

        loadReplacementCycle(retry, replacement, harness);
        await harness.fixture.whenStable();
        harness.detectChanges();
        expect(oldCard.isConnected).toBe(false);
        expect(showJournalEntry(host, replacementNote).textContent).toContain(replacementNote);
        const card = showJournalPanel(host, 'FACTORS');
        const notes = requiredElementOfType(card, 'textarea', HTMLTextAreaElement);
        const save = requiredElementOfType(card, 'button[type="submit"]', HTMLButtonElement);
        const draftAfterRetry = { notes: notes.value, action: save.textContent.trim() };

        const newNote = 'New factor notes for B';
        input(notes, newNote);
        harness.detectChanges();
        save.click();
        await vi.waitFor(() => {
            expect(upsertFactor).toHaveBeenCalledOnce();
        });

        expect({ draftAfterRetry, request: upsertFactor.mock.lastCall }).toEqual({
            draftAfterRetry: { notes: '', action: 'CYCLE_TRACKING.SAVE_FACTOR' },
            request: [
                replacementId,
                {
                    type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
                    startDate: calendarDate(TODAY),
                    endDate: null,
                    notes: newNote,
                    clearNotes: false,
                },
            ],
        });
    });
});

describe('Active Cycle factor saves during Retry', () => {
    it('keeps a pending factor edit owned by the same profile', async () => {
        const { harness, host, retry, original, factor, save } = await preparePendingFactorRetryAsync();
        retry.next(original);
        retry.complete();
        await harness.fixture.whenStable();
        harness.detectChanges();

        const card = showJournalPanel(host, 'FACTORS');
        expect(save.observed).toBe(true);
        expect(requiredElementOfType(card, 'textarea', HTMLTextAreaElement).value).toBe('Edited note');
        expect(button('CYCLE_TRACKING.UPDATE_FACTOR', card).disabled).toBe(true);

        save.next({ ...original, factors: [{ ...factor, notes: 'Edited note' }] });
        save.complete();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(button('CYCLE_TRACKING.SAVE_FACTOR', card).disabled).toBe(false);
        });
        expect(upsertFactor).toHaveBeenCalledOnce();
    });

    it('cancels an old factor save when Retry reports no current profile', async () => {
        const { harness, host, retry, save } = await preparePendingFactorRetryAsync();
        retry.next(null);
        retry.complete();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(save.observed).toBe(false);
            expect(requiredElement(host, '.cycle-tracking__setup-card').hasAttribute('hidden')).toBe(false);
        });

        await replaceDeletedCycleAsync(harness, cycleProfile({ id: entityId<'cycle-profile'>('created-after-factor-retry') }));
        const card = showJournalPanel(host, 'FACTORS');
        expect(requiredElementOfType(card, 'textarea', HTMLTextAreaElement).value).toBe('');
        expect(button('CYCLE_TRACKING.SAVE_FACTOR', card).disabled).toBe(false);
        expect(upsertFactor).toHaveBeenCalledOnce();
    });
});

async function preparePendingFactorRetryAsync(): Promise<{
    harness: RouterTestingHarness;
    host: HTMLElement;
    retry: Subject<CycleResponse | null>;
    original: CycleResponse;
    factor: CycleFactor;
    save: Subject<CycleResponse>;
}> {
    const removedNote = 'Journal entry removed before refreshing a factor';
    const factor: CycleFactor = {
        id: FACTOR_ID,
        cycleProfileId: CYCLE_ID,
        type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
        startDate: calendarDate(TRACKING_START),
        endDate: null,
        notes: 'A saved factor',
    };
    const original = cycleProfile({ factors: [factor] });
    const retry = new Subject<CycleResponse | null>();
    const save = new Subject<CycleResponse>();
    getCurrent
        .mockReturnValueOnce(of({ ...original, dayNotes: [{ date: calendarDate('2026-08-16'), notes: removedNote }] }))
        .mockReturnValueOnce(of(null))
        .mockReturnValueOnce(retry);
    clearDay.mockReturnValueOnce(of(void 0));
    upsertFactor.mockReturnValueOnce(save);
    const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
    const host = await retryAfterJournalRemovalAsync(harness, removedNote);
    await submitPendingFactorActionAsync(harness, 'update', save);
    return { harness, host, retry, original, factor, save };
}

describe('Cycle factor response ownership after profile deletion', () => {
    it.each([
        { action: 'update', recreate: false },
        { action: 'end', recreate: true },
    ] as const)('ignores a late factor $action from the deleted profile', async ({ action, recreate }) => {
        const factor: CycleFactor = {
            id: FACTOR_ID,
            cycleProfileId: CYCLE_ID,
            type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
            startDate: calendarDate(TRACKING_START),
            endDate: null,
            notes: 'Note from the old profile',
        };
        const pending = new Subject<CycleResponse>();
        const initial = cycleProfile({ factors: [factor] });
        getCurrent.mockReturnValueOnce(of(initial));
        upsertFactor.mockReturnValueOnce(pending);
        deleteCycle.mockReturnValueOnce(of(undefined));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = cycleRouteHost(harness);
        await submitPendingFactorActionAsync(harness, action, pending);

        await deleteCycleDuringFactorRequestAsync(harness);
        expect(pending.observed).toBe(false);
        const replacementLength = 32;
        const replacement = cycleProfile({ id: entityId<'cycle-profile'>('new-cycle'), averageCycleLength: replacementLength });
        if (recreate) {
            await replaceDeletedCycleAsync(harness, replacement);
        }
        const savedFactor = action === 'update' ? { ...factor, notes: 'Edited note' } : { ...factor, endDate: calendarDate(TODAY) };
        pending.next({ ...initial, factors: [savedFactor] });
        pending.complete();
        await harness.fixture.whenStable();
        harness.detectChanges();

        if (recreate) {
            click('CYCLE_TRACKING.SETTINGS_TITLE', host);
            harness.detectChanges();
            const lengthInput = settingsLength(settingsDialog());
            expect(lengthInput.value).toBe(String(replacement.averageCycleLength));
        } else {
            expect(host.querySelector('fd-cycle-journal-hero')).toBeNull();
            expect(requiredElement(host, '.cycle-tracking__setup-card').hidden).toBe(false);
            await replaceDeletedCycleAsync(harness, replacement);
            const card = showJournalPanel(host, 'FACTORS');
            expect(requiredElementOfType(card, 'textarea', HTMLTextAreaElement).value).toBe('');
        }
    });
});

describe('Cycle factor failures queued during profile deletion', () => {
    it.each([
        { action: 'update', errorKey: 'CYCLE_TRACKING.SAVE_FACTOR_FAILED' },
        { action: 'end', errorKey: 'CYCLE_TRACKING.END_FACTOR_FAILED' },
    ] as const)('keeps the replacement profile free from an obsolete factor $action error', async ({ action, errorKey }) => {
        const factor: CycleFactor = {
            id: FACTOR_ID,
            cycleProfileId: CYCLE_ID,
            type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
            startDate: calendarDate(TRACKING_START),
            endDate: null,
            notes: 'Old profile factor',
        };
        const pendingFactor = new Subject<CycleResponse>();
        const pendingDelete = new Subject<void>();
        getCurrent.mockReturnValueOnce(of(cycleProfile({ factors: [factor] })));
        upsertFactor.mockReturnValueOnce(pendingFactor);
        deleteCycle.mockReturnValueOnce(pendingDelete);
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        await submitPendingFactorActionAsync(harness, action, pendingFactor);
        confirmCycleDeletion(harness);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(pendingDelete.observed).toBe(true);
            expect(pendingFactor.observed).toBe(true);
        });

        pendingDelete.next(undefined);
        pendingFactor.error(API_ERROR);
        await waitForCycleDeletedAsync(harness);
        await replaceDeletedCycleAsync(harness, cycleProfile({ id: entityId<'cycle-profile'>('replacement-cycle') }));

        const card = showJournalPanel(cycleRouteHost(harness), 'FACTORS');
        expect(card.textContent).not.toContain(errorKey);
        expect(button('CYCLE_TRACKING.SAVE_FACTOR', card).disabled).toBe(false);
    });
});

describe('Cycle episode results after profile deletion', () => {
    it.each([
        { action: 'save', queued: false, replace: false },
        { action: 'exclude', queued: true, replace: false },
        { action: 'delete', queued: false, replace: true },
    ] as const)('discards an old episode $action after removing the profile', async ({ action, queued, replace }) => {
        const initial = profileWithEpisode();
        const pendingEpisode = new Subject<CycleResponse>();
        const pendingDelete = new Subject<void>();
        getCurrent.mockReturnValueOnce(of(initial));
        deleteCycle.mockReturnValueOnce(pendingDelete);
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        await startPendingEpisodeActionAsync(harness, action, pendingEpisode);
        confirmCycleDeletion(harness);
        expect(pendingDelete.observed).toBe(true);

        pendingDelete.next(undefined);
        pendingDelete.complete();
        if (queued) {
            pendingEpisode.next(initial);
            pendingEpisode.complete();
        }
        const host = cycleRouteHost(harness);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(requiredElement(host, '.cycle-tracking__setup-card').hidden).toBe(false);
        });
        const requestCancelled = !pendingEpisode.observed;
        const replacementLength = 32;
        if (replace) {
            await replaceDeletedCycleAsync(
                harness,
                cycleProfile({ id: entityId<'cycle-profile'>('replacement-cycle'), averageCycleLength: replacementLength }),
            );
        }
        if (!queued) {
            pendingEpisode.next(initial);
            pendingEpisode.complete();
        }
        await harness.fixture.whenStable();
        harness.detectChanges();

        if (replace) {
            click('CYCLE_TRACKING.SETTINGS_TITLE', host);
            harness.detectChanges();
            const length = settingsLength(settingsDialog());
            expect(length.value).toBe(String(replacementLength));
        } else {
            expect(host.querySelector('fd-cycle-journal-hero')).toBeNull();
        }
        expect(requestCancelled).toBe(true);
    });

    it('keeps episode history clear of an old error queued after deletion', async () => {
        const pendingEpisode = new Subject<CycleResponse>();
        const pendingDelete = new Subject<void>();
        getCurrent.mockReturnValueOnce(of(profileWithEpisode()));
        deleteCycle.mockReturnValueOnce(pendingDelete);
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        await startPendingEpisodeActionAsync(harness, 'exclude', pendingEpisode);
        confirmCycleDeletion(harness);
        expect(pendingDelete.observed).toBe(true);

        pendingDelete.next(undefined);
        pendingDelete.complete();
        pendingEpisode.error(API_ERROR);
        await waitForCycleDeletedAsync(harness);
        await replaceDeletedCycleAsync(harness, cycleProfile({ id: entityId<'cycle-profile'>('replacement-without-episodes') }));

        const history = openRoutedEpisodeHistory(harness);
        expect(history.textContent).toContain('CYCLE_TRACKING.EPISODE_HISTORY_EMPTY');
        expect(history.textContent).not.toContain('CYCLE_TRACKING.EPISODE_PREDICTION_FAILED');
    });
});

function profileWithEpisode(): CycleResponse {
    return cycleProfile({
        menstrualEpisodes: [
            {
                id: EPISODE_ID,
                cycleProfileId: CYCLE_ID,
                startDate: calendarDate(TRACKING_START),
                endDate: null,
                status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
                excludedFromPredictions: false,
            },
        ],
    });
}

function selectedCalendarDate(host: HTMLElement): string | null {
    return requiredElement(host, 'fd-cycle-calendar-card [data-date][aria-selected="true"]').getAttribute('data-date');
}

function expectSelectedNote(host: HTMLElement, note: string): void {
    const calendar = requiredElement(host, 'fd-cycle-calendar-card');
    const cycle = getDebugNode(calendar)?.injector.get(CycleCalendarCardComponent).cycle();
    const date = selectedCalendarDate(host);
    expect(cycle?.dayNotes?.find(entry => entry.date === date)?.notes).toBe(note);
    expect(host.textContent).not.toContain(note);
}

function dayEditor(): HTMLElement {
    return requiredElement(document.body, DAY_EDITOR);
}

function settingsDialog(): HTMLElement {
    return requiredElement(document.body, SETTINGS_DIALOG);
}

function openJournal(host: HTMLElement): HTMLElement {
    const trigger = button('CYCLE_JOURNAL.JOURNAL', requiredElement(host, 'fd-cycle-observations-card'));
    expect(trigger.disabled).toBe(false);
    trigger.click();
    TestBed.tick();
    const journal = requiredElement(document.body, JOURNAL);
    expect(requiredElement(journal, JOURNAL_PANELS.DAYS).closest('[hidden]')).toBeNull();
    return journal;
}

function closeJournal(): void {
    const journal = requiredElement(document.body, JOURNAL);
    const dialog = journal.closest<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
        throw new Error('Expected journal inside a modal dialog.');
    }
    requiredElementOfType(dialog, '.fd-ui-dialog__close-button', HTMLButtonElement).click();
    TestBed.tick();
    expect(journal.isConnected).toBe(false);
}

function showJournalPanel(host: HTMLElement, tab: keyof typeof JOURNAL_PANELS): HTMLElement {
    const journal = document.querySelector<HTMLElement>(JOURNAL) ?? openJournal(host);
    const panel = requiredElement(journal, JOURNAL_PANELS[tab]);
    const control = button(`CYCLE_JOURNAL.TAB_${tab}`, journal);
    if (panel.closest('[hidden]') !== null) {
        control.click();
        TestBed.tick();
    }
    expect(control.getAttribute('aria-pressed')).toBe('true');
    expect(panel.closest('[hidden]')).toBeNull();
    return panel;
}

function openRoutedEpisodeHistory(harness: RouterTestingHarness): HTMLElement {
    return showJournalPanel(cycleRouteHost(harness), 'PERIODS');
}

async function startPendingEpisodeActionAsync(
    harness: RouterTestingHarness,
    action: 'save' | 'exclude' | 'delete',
    pending: Subject<CycleResponse>,
): Promise<void> {
    const history = openRoutedEpisodeHistory(harness);
    if (action === 'delete') {
        deleteMenstrualEpisode.mockReturnValueOnce(pending);
        click('CYCLE_TRACKING.DELETE_EPISODE', history);
        harness.detectChanges();
        click('CYCLE_TRACKING.DELETE_EPISODE', requiredElement(document.body, CONFIRM_DIALOG));
    } else {
        updateMenstrualEpisode.mockReturnValueOnce(pending);
        if (action === 'save') {
            click('CYCLE_TRACKING.EDIT_EPISODE', history);
            harness.detectChanges();
            click('CYCLE_TRACKING.SAVE_EPISODE', history);
        } else {
            click('CYCLE_TRACKING.EXCLUDE_EPISODE', history);
        }
    }
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(pending.observed).toBe(true);
    });
}

async function submitPendingFactorActionAsync(
    harness: RouterTestingHarness,
    action: 'update' | 'end',
    pending: Subject<CycleResponse>,
): Promise<void> {
    const card = showJournalPanel(cycleRouteHost(harness), 'FACTORS');
    if (action === 'update') {
        click('CYCLE_TRACKING.EDIT_FACTOR', card);
        harness.detectChanges();
        input(requiredElementOfType(card, 'textarea', HTMLTextAreaElement), 'Edited note');
        harness.detectChanges();
        click('CYCLE_TRACKING.UPDATE_FACTOR', card);
    } else {
        click('CYCLE_TRACKING.END_FACTOR', card);
    }
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(pending.observed).toBe(true);
    });
    expect(upsertFactor).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, expect.objectContaining({ factorId: FACTOR_ID }));
}

async function deleteCycleDuringFactorRequestAsync(harness: RouterTestingHarness): Promise<void> {
    confirmCycleDeletion(harness);
    await waitForCycleDeletedAsync(harness);
}

function confirmCycleDeletion(harness: RouterTestingHarness): void {
    if (document.querySelector(JOURNAL) !== null) {
        closeJournal();
    }
    const host = cycleRouteHost(harness);
    click('CYCLE_TRACKING.SETTINGS_TITLE', host);
    harness.detectChanges();
    click('CYCLE_TRACKING.DELETE_CYCLE');
    harness.detectChanges();
    click('CYCLE_TRACKING.DELETE_CYCLE', requiredElement(document.body, CONFIRM_DIALOG));
}

async function waitForCycleDeletedAsync(harness: RouterTestingHarness): Promise<void> {
    const host = cycleRouteHost(harness);
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(requiredElement(host, '.cycle-tracking__setup-card').hidden).toBe(false);
    });
    expect(deleteCycle).toHaveBeenCalledExactlyOnceWith(CYCLE_ID);
}

async function replaceDeletedCycleAsync(harness: RouterTestingHarness, replacement: CycleResponse): Promise<void> {
    const host = cycleRouteHost(harness);
    create.mockReturnValueOnce(of(replacement));
    const setup = requiredElement(host, '.cycle-tracking__setup-card');
    requiredElementOfType(setup, 'input[type="checkbox"]', HTMLInputElement).click();
    harness.detectChanges();
    click('CYCLE_TRACKING.SAVE_CYCLE', setup);
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(host.querySelector('fd-cycle-journal-hero')).not.toBeNull();
    });
    expect(create).toHaveBeenCalledOnce();
}

describe('Cycle journal input validation', () => {
    it('shows advanced field errors and blocks a save until the day entries are valid', async () => {
        getCurrent.mockReturnValue(
            of(
                cycleProfile({
                    consents: [
                        {
                            id: entityId<'cycle-consent'>('fertility-consent'),
                            purpose: CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS,
                            grantedAtUtc: utcInstant('2026-08-01T10:00:00Z'),
                            isActive: true,
                        },
                    ],
                }),
            ),
        );
        await renderAsync();
        click('CYCLE_HERO.WELLBEING', page);
        await stabilizeAsync();
        click('CYCLE_TRACKING.SHOW_ADVANCED');
        await stabilizeAsync();
        const editor = dayEditor();
        const notes = requiredElementOfType(editor, 'textarea', HTMLTextAreaElement);
        const temperature = requiredElementOfType(editor, '.cycle-day-editor__advanced-fields input[type="number"]', HTMLInputElement);
        const fluid = requiredElementOfType(editor, '.cycle-day-editor__advanced-fields input[type="text"]', HTMLInputElement);

        editField(notes, 'x'.repeat(MAX_CYCLE_NOTES_LENGTH + 1));
        editField(temperature, String(MAX_BASAL_BODY_TEMPERATURE + 1));
        editField(fluid, 'x'.repeat(MAX_CERVICAL_FLUID_LENGTH + 1));
        await stabilizeAsync();
        expect(editor.textContent).toContain('CYCLE_TRACKING.DAY_NOTES_TOO_LONG');
        expect(editor.textContent).toContain('CYCLE_TRACKING.TEMPERATURE_RANGE');
        expect(editor.textContent).toContain('CYCLE_TRACKING.CERVICAL_FLUID_TOO_LONG');
        click('CYCLE_TRACKING.SAVE_DAY', editor);
        await stabilizeAsync();
        expect(upsertDay).not.toHaveBeenCalled();

        const savedNote = 'Diary note';
        const savedTemperature = 36.72;
        editField(notes, savedNote);
        editField(temperature, String(savedTemperature));
        editField(fluid, '');
        await stabilizeAsync();
        expect(editor.textContent).not.toContain('CYCLE_TRACKING.DAY_NOTES_TOO_LONG');
        expect(editor.textContent).not.toContain('CYCLE_TRACKING.TEMPERATURE_RANGE');
        expect(editor.textContent).not.toContain('CYCLE_TRACKING.CERVICAL_FLUID_TOO_LONG');

        upsertDay.mockReturnValueOnce(
            of({
                cycleProfileId: CYCLE_ID,
                date: calendarDate(TODAY),
                bleedingEntries: [],
                symptoms: [],
                fertilitySignal: {
                    id: entityId<'fertility-signal'>('saved-signal'),
                    cycleProfileId: CYCLE_ID,
                    date: calendarDate(TODAY),
                    basalBodyTemperatureCelsius: savedTemperature,
                },
                notes: savedNote,
            }),
        );
        click('CYCLE_TRACKING.SAVE_DAY', editor);
        await waitForDialogCloseAsync(DAY_EDITOR);

        expect(upsertDay).toHaveBeenCalledOnce();
        const [cycleId, payload] = requiredItem(upsertDay.mock.calls, 0);
        expect(cycleId).toBe(CYCLE_ID);
        expect(payload).toMatchObject({
            date: TODAY,
            notes: savedNote,
            fertilitySignal: { basalBodyTemperatureCelsius: savedTemperature },
        });
        const savedRow = showJournalEntry(page, savedNote);
        expect(savedRow.textContent).toContain('CYCLE_TRACKING.BBT_SUMMARY');
    });
});

describe('Cycle factor input validation', () => {
    it('displays oversized factor notes and keeps the edit active without writing them', async () => {
        const factor: CycleFactor = {
            id: FACTOR_ID,
            cycleProfileId: CYCLE_ID,
            type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
            startDate: calendarDate(TRACKING_START),
            endDate: null,
            notes: null,
        };
        getCurrent.mockReturnValue(of(cycleProfile({ factors: [factor] })));
        await renderAsync();
        const card = showJournalPanel(page, 'FACTORS');
        click('CYCLE_TRACKING.EDIT_FACTOR', card);
        await stabilizeAsync();
        const notes = requiredElementOfType(card, 'textarea', HTMLTextAreaElement);

        editField(notes, 'x'.repeat(MAX_CYCLE_NOTES_LENGTH + 1));
        await stabilizeAsync();
        click('CYCLE_TRACKING.UPDATE_FACTOR', card);
        await stabilizeAsync();

        expect(card.textContent).toContain('CYCLE_TRACKING.FACTOR_NOTES_TOO_LONG');
        expect(notes.value).toHaveLength(MAX_CYCLE_NOTES_LENGTH + 1);
        expect(upsertFactor).not.toHaveBeenCalled();
    });
});

describe('Cycle factor date recovery', () => {
    it('keeps the displayed range until corrected and lets the user clear only the optional end', async () => {
        const earlier = '2026-08-10';
        const previousEnd = '2026-08-12';
        const later = '2026-08-14';
        const correctedEnd = '2026-08-16';
        const factor: CycleFactor = {
            id: FACTOR_ID,
            cycleProfileId: CYCLE_ID,
            type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
            startDate: calendarDate(earlier),
            endDate: calendarDate(previousEnd),
            notes: 'Saved notes',
        };
        getCurrent.mockReturnValue(of(cycleProfile({ factors: [factor] })));
        const corrected = { ...factor, startDate: calendarDate(later), endDate: calendarDate(correctedEnd) };
        upsertFactor
            .mockReturnValueOnce(of(cycleProfile({ factors: [corrected] })))
            .mockReturnValueOnce(of(cycleProfile({ factors: [{ ...corrected, endDate: null }] })));
        await renderAsync();
        const card = showJournalPanel(page, 'FACTORS');
        click('CYCLE_TRACKING.EDIT_FACTOR', card);
        await stabilizeAsync();
        const start = requiredElement(card, 'form fd-ui-date-input:first-of-type');
        const end = requiredElement(card, 'form fd-ui-date-input:last-of-type');
        expectRequiredDatePicker(start);

        await pickDateAsync(start, later);
        click('CYCLE_TRACKING.UPDATE_FACTOR', card);
        await stabilizeAsync();
        expect(card.textContent).toContain('CYCLE_TRACKING.FACTOR_DATE_ORDER');
        expect(upsertFactor).not.toHaveBeenCalled();

        await pickDateAsync(end, correctedEnd);
        click('CYCLE_TRACKING.UPDATE_FACTOR', card);
        await stabilizeAsync();
        expect(upsertFactor).toHaveBeenCalledExactlyOnceWith(
            CYCLE_ID,
            expect.objectContaining({ factorId: FACTOR_ID, startDate: later, endDate: correctedEnd, notes: factor.notes }),
        );
        expect(card.textContent).not.toContain('CYCLE_TRACKING.FACTOR_DATE_ORDER');

        click('CYCLE_TRACKING.EDIT_FACTOR', card);
        await stabilizeAsync();
        const optionalEnd = requiredElement(card, 'form fd-ui-date-input:last-of-type');
        requiredElementOfType(optionalEnd, 'button[aria-label="CYCLE_TRACKING.CLEAR_FACTOR_END_DATE"]', HTMLButtonElement).click();
        await stabilizeAsync();
        expect(requiredElementOfType(optionalEnd, 'input', HTMLInputElement).value).toBe('');

        click('CYCLE_TRACKING.UPDATE_FACTOR', card);
        await stabilizeAsync();
        expect(upsertFactor).toHaveBeenCalledTimes(2);
        expect(upsertFactor).toHaveBeenLastCalledWith(
            CYCLE_ID,
            expect.objectContaining({ factorId: FACTOR_ID, startDate: later, endDate: null, notes: factor.notes }),
        );
    });
});

describe('Cycle episode date validation', () => {
    it('keeps the editor open on a reversed range and sends only the corrected date keys', async () => {
        const episode = {
            id: EPISODE_ID,
            cycleProfileId: CYCLE_ID,
            startDate: calendarDate('2026-08-10'),
            endDate: calendarDate('2026-08-15'),
            status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
            excludedFromPredictions: false,
        };
        const profile = cycleProfile({ menstrualEpisodes: [episode] });
        getCurrent.mockReturnValue(of(profile));
        updateMenstrualEpisode.mockReturnValue(
            of({ ...profile, menstrualEpisodes: [{ ...episode, endDate: calendarDate('2026-08-13') }] }),
        );
        await renderAsync();
        const card = showJournalPanel(page, 'PERIODS');
        click('CYCLE_TRACKING.EDIT_EPISODE', card);
        await stabilizeAsync();
        const endDate = requiredElement(card, 'form fd-ui-date-input:last-of-type');

        await pickDateAsync(endDate, '2026-08-09');
        click('CYCLE_TRACKING.SAVE_EPISODE', card);
        await stabilizeAsync();
        expect(card.textContent).toContain('CYCLE_TRACKING.EPISODE_DATE_ORDER');
        expect(updateMenstrualEpisode).not.toHaveBeenCalled();

        await pickDateAsync(endDate, '2026-08-13');
        click('CYCLE_TRACKING.SAVE_EPISODE', card);
        await stabilizeAsync();

        expect(updateMenstrualEpisode).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, EPISODE_ID, {
            startDate: '2026-08-10',
            endDate: '2026-08-13',
        });
        expect(card.querySelector('form')).toBeNull();
    });
});

describe('Cycle journal help', () => {
    it('starts the help tour before a cycle profile has been configured', async () => {
        getCurrent.mockReturnValueOnce(of(null));
        await renderAsync();
        expect(document.querySelector(JOURNAL)).toBeNull();

        click('CYCLE_TRACKING.TOUR.START_TOUR', page);

        expect(startTour).toHaveBeenCalledExactlyOnceWith(CYCLE_TRACKING_TOUR, { force: true });
    });

    it('starts the header tour without opening the journal or revealing private entries', async () => {
        await renderAsync();
        expect(page.querySelector('.cycle-tracking__details')).toBeNull();
        expect(page.textContent).not.toContain('CYCLE_TRACKING.PRIVATE_DATA_NOTE');
        click('CYCLE_TRACKING.TOUR.START_TOUR', page);
        await stabilizeAsync();
        expect(document.querySelector(JOURNAL)).toBeNull();
        expect(startTour).toHaveBeenCalledExactlyOnceWith(CYCLE_TRACKING_TOUR, { force: true });
    });
});

describe('New cycle day bleeding defaults', () => {
    it('keeps the default medium flow when bleeding is turned off and back on before saving', async () => {
        const date = calendarDate(TODAY);
        const bleeding: Pick<BleedingEntry, 'type' | 'flow'> = { type: BLEEDING_TYPE_BLEEDING, flow: CYCLE_FLOW_MEDIUM };
        upsertDay.mockReturnValueOnce(
            of({
                date,
                cycleProfileId: CYCLE_ID,
                bleedingEntries: [{ id: entityId<'bleeding-entry'>('new-bleeding'), cycleProfileId: CYCLE_ID, date, ...bleeding }],
                symptoms: [],
                fertilitySignal: null,
            }),
        );
        await renderAsync();
        click('CYCLE_HERO.WELLBEING', page);
        await stabilizeAsync();
        const editor = dayEditor();

        expect(button('CYCLE_TRACKING.BLEEDING_NONE', editor).getAttribute('aria-pressed')).toBe('true');
        click('CYCLE_TRACKING.BLEEDING_TYPE_BLEEDING', editor);
        await stabilizeAsync();
        expect(button('CYCLE_TRACKING.FLOW_MEDIUM', editor).getAttribute('aria-pressed')).toBe('true');

        click('CYCLE_TRACKING.BLEEDING_NONE', editor);
        await stabilizeAsync();
        expect(editor.textContent).not.toContain('CYCLE_TRACKING.FLOW_MEDIUM');
        click('CYCLE_TRACKING.BLEEDING_TYPE_BLEEDING', editor);
        await stabilizeAsync();
        expect(button('CYCLE_TRACKING.FLOW_MEDIUM', editor).getAttribute('aria-pressed')).toBe('true');
        click('CYCLE_TRACKING.SAVE_DAY', editor);
        await stabilizeAsync();

        expect(upsertDay).toHaveBeenCalledExactlyOnceWith(
            CYCLE_ID,
            expect.objectContaining({ date, bleeding: { ...bleeding, painImpact: 0, clearNotes: false } }),
        );
    });
});

describe('Cycle day bleeding and pain correction', () => {
    it('keeps saved spotting after cancel and reopens with the corrected bleeding flow and pain after saving', async () => {
        const date = calendarDate(TODAY);
        const spotting: BleedingEntry = {
            id: entityId<'bleeding-entry'>('saved-spotting'),
            cycleProfileId: CYCLE_ID,
            date,
            type: BLEEDING_TYPE_SPOTTING,
            flow: CYCLE_FLOW_MEDIUM,
            painImpact: 3,
        };
        const painImpact = 9;
        const bleeding: BleedingEntry = {
            ...spotting,
            id: entityId<'bleeding-entry'>('corrected-bleeding'),
            type: BLEEDING_TYPE_BLEEDING,
            flow: CYCLE_FLOW_HEAVY,
            painImpact,
        };
        const saved: CycleLogDay = { date, cycleProfileId: CYCLE_ID, bleedingEntries: [bleeding], symptoms: [], fertilitySignal: null };
        getCurrent
            .mockReturnValueOnce(of(cycleProfile({ bleedingEntries: [spotting] })))
            .mockReturnValueOnce(of(cycleProfile({ bleedingEntries: [bleeding] })));
        upsertDay.mockReturnValueOnce(of(saved));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = cycleRouteHost(harness);
        const setCorrection = (): void => {
            click('CYCLE_TRACKING.BLEEDING_TYPE_BLEEDING', dayEditor());
            harness.detectChanges();
            click('CYCLE_TRACKING.FLOW_HEAVY', dayEditor());
            click('CYCLE_TRACKING.SYMPTOM_IMPACT_9', dayEditor());
            harness.detectChanges();
        };

        click('CYCLE_HERO.WELLBEING', host);
        harness.detectChanges();
        setCorrection();
        expect(button('CYCLE_TRACKING.FLOW_HEAVY', dayEditor()).getAttribute('aria-pressed')).toBe('true');
        expect(button('CYCLE_TRACKING.SYMPTOM_IMPACT_9', dayEditor()).getAttribute('aria-pressed')).toBe('true');
        click('COMMON.CANCEL', dayEditor());
        harness.detectChanges();
        expect(upsertDay).not.toHaveBeenCalled();

        click('CYCLE_HERO.WELLBEING', host);
        harness.detectChanges();
        expect(button('CYCLE_TRACKING.BLEEDING_TYPE_SPOTTING', dayEditor()).getAttribute('aria-pressed')).toBe('true');
        expect(button('CYCLE_TRACKING.FLOW_MEDIUM', dayEditor()).getAttribute('aria-pressed')).toBe('true');
        expect(button('CYCLE_TRACKING.SYMPTOM_IMPACT_3', dayEditor()).getAttribute('aria-pressed')).toBe('true');
        setCorrection();
        click('CYCLE_TRACKING.UPDATE_DAY', dayEditor());
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(document.querySelector(DAY_EDITOR)).toBeNull();
        });

        expect(upsertDay).toHaveBeenCalledExactlyOnceWith(
            CYCLE_ID,
            expect.objectContaining({
                date,
                clearBleeding: true,
                bleeding: { type: BLEEDING_TYPE_BLEEDING, flow: CYCLE_FLOW_HEAVY, painImpact, clearNotes: false },
            }),
        );
        expect(getCurrent).toHaveBeenCalledTimes(2);
        click('CYCLE_HERO.WELLBEING', host);
        harness.detectChanges();
        expect(button('CYCLE_TRACKING.BLEEDING_TYPE_SPOTTING', dayEditor()).getAttribute('aria-pressed')).toBe('false');
        expect(button('CYCLE_TRACKING.BLEEDING_TYPE_BLEEDING', dayEditor()).getAttribute('aria-pressed')).toBe('true');
        expect(button('CYCLE_TRACKING.FLOW_HEAVY', dayEditor()).getAttribute('aria-pressed')).toBe('true');
        expect(button('CYCLE_TRACKING.SYMPTOM_IMPACT_9', dayEditor()).getAttribute('aria-pressed')).toBe('true');
    });
});

describe('Cycle advanced day editing', () => {
    it.each([
        { action: 'replaces the recorded temperature', temperature: 36.72, ovulationTestResult: OVULATION_TEST_RESULT_UNKNOWN },
        { action: 'clears the last tracked value', temperature: null, ovulationTestResult: OVULATION_TEST_RESULT_UNKNOWN },
        {
            action: 'keeps a tracked test when clearing the temperature',
            temperature: null,
            ovulationTestResult: OVULATION_TEST_RESULT_NEGATIVE,
        },
    ] as const)('$action and keeps other diary data', async ({ temperature, ovulationTestResult }) => {
        const { earlierSignal, earlierNote, todaySignal, todayNote, symptom, profile } = cycleAdvancedDayFixture(ovulationTestResult);
        const clearsSignal = temperature === null && ovulationTestResult === OVULATION_TEST_RESULT_UNKNOWN;
        const savedSignal = clearsSignal ? null : { ...todaySignal, basalBodyTemperatureCelsius: temperature };
        const savedDay: CycleLogDay = {
            cycleProfileId: CYCLE_ID,
            date: todaySignal.date,
            bleedingEntries: [],
            symptoms: [symptom],
            fertilitySignal: savedSignal,
            notes: todayNote,
        };
        const savedSignals = savedSignal === null ? [earlierSignal] : [earlierSignal, savedSignal];
        const result = new Subject<CycleLogDay>();
        upsertDay.mockReturnValueOnce(result);
        getCurrent.mockReturnValueOnce(of(profile)).mockReturnValueOnce(of({ ...profile, fertilitySignals: savedSignals }));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = cycleRouteHost(harness);
        const editor = openTodayAdvancedEditor(harness, host);
        const firstTemperature = cycleTemperatureInput(editor);
        expect(firstTemperature.value).toBe(String(todaySignal.basalBodyTemperatureCelsius));

        const intensity = requiredElement(editor, 'fieldset[aria-label="CYCLE_TRACKING.SYMPTOM_INTENSITY_LABEL"]');
        const currentSeverity = button('CYCLE_TRACKING.SYMPTOM_IMPACT_6', intensity);
        expect(currentSeverity.getAttribute('aria-pressed')).toBe('true');
        currentSeverity.click();
        editField(firstTemperature, temperature === null ? '' : String(temperature));
        harness.detectChanges();
        click('CYCLE_TRACKING.UPDATE_DAY', editor);
        await vi.waitFor(() => {
            expect(upsertDay).toHaveBeenCalledOnce();
        });

        const [profileId, payload] = requiredItem(upsertDay.mock.calls, 0);
        expect(profileId).toBe(CYCLE_ID);
        expect(payload.date).toBe(todaySignal.date);
        expect(payload.notes).toBeUndefined();
        expect(payload.clearNotes).toBe(false);
        expect(payload.symptoms).toMatchObject([{ category: symptom.category, intensity: symptom.intensity }]);
        expect(payload.clearFertilitySignal).toBe(clearsSignal);
        if (clearsSignal) {
            expect(payload.fertilitySignal).toBeNull();
        } else {
            expect(payload.fertilitySignal).toMatchObject({ basalBodyTemperatureCelsius: temperature, ovulationTestResult });
        }

        result.next(savedDay);
        result.complete();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(document.querySelector(DAY_EDITOR)).toBeNull();
        });
        const today = showJournalEntry(host, todayNote);
        expect(today.textContent.includes('CYCLE_TRACKING.BBT_SUMMARY')).toBe(temperature !== null);
        expect(today.textContent.includes('CYCLE_TRACKING.OVULATION_TEST_NEGATIVE_SUMMARY')).toBe(
            ovulationTestResult === OVULATION_TEST_RESULT_NEGATIVE,
        );
        const earlierDay = showJournalEntry(host, earlierNote);
        expect(earlierDay.textContent).toContain('CYCLE_TRACKING.BBT_SUMMARY');
        click('CYCLE_TRACKING.EDIT_DAY', earlierDay);
        harness.detectChanges();
        click('CYCLE_TRACKING.SHOW_ADVANCED');
        harness.detectChanges();
        expect(cycleTemperatureInput(dayEditor()).value).toBe(String(earlierSignal.basalBodyTemperatureCelsius));
    });
});

function cycleAdvancedDayFixture(ovulationTestResult: OvulationTestResult): {
    earlierSignal: FertilitySignal;
    earlierNote: string;
    todaySignal: FertilitySignal;
    todayNote: string;
    symptom: CycleSymptomEntry;
    profile: CycleResponse;
} {
    const todayDate = calendarDate(TODAY);
    const earlierDate = calendarDate('2026-08-16');
    const earlierNote = 'Earlier morning note';
    const todayNote = 'Today’s morning note';
    const earlierSignal: FertilitySignal = {
        id: entityId<'fertility-signal'>('earlier-temperature'),
        cycleProfileId: CYCLE_ID,
        date: earlierDate,
        basalBodyTemperatureCelsius: 36.51,
        ovulationTestResult: OVULATION_TEST_RESULT_UNKNOWN,
    };
    const todaySignal: FertilitySignal = {
        ...earlierSignal,
        id: entityId<'fertility-signal'>('today-temperature'),
        date: todayDate,
        basalBodyTemperatureCelsius: 36.61,
        ovulationTestResult,
    };
    const symptom: CycleSymptomEntry = {
        id: entityId<'cycle-symptom-entry'>('today-headache'),
        cycleProfileId: CYCLE_ID,
        date: todayDate,
        category: 7,
        intensity: 5,
        tags: [],
    };
    const profile = cycleProfile({
        consents: [
            cycleConsent('tracking', CYCLE_CONSENT_PURPOSE_CYCLE_TRACKING),
            cycleConsent('fertility', CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS),
        ],
        fertilitySignals: [earlierSignal, todaySignal],
        dayNotes: [
            { date: earlierDate, notes: earlierNote },
            { date: todayDate, notes: todayNote },
        ],
        symptoms: [symptom],
    });
    return { earlierSignal, earlierNote, todaySignal, todayNote, symptom, profile };
}

function openTodayAdvancedEditor(harness: RouterTestingHarness, host: HTMLElement): HTMLElement {
    click('CYCLE_HERO.WELLBEING', host);
    harness.detectChanges();
    click('CYCLE_TRACKING.SHOW_ADVANCED');
    harness.detectChanges();
    return dayEditor();
}

function cycleTemperatureInput(editor: HTMLElement): HTMLInputElement {
    return requiredElementOfType(editor, '.cycle-day-editor__advanced-fields input[type="number"]', HTMLInputElement);
}

function showJournalEntry(host: HTMLElement, note: string): HTMLElement {
    const days = showJournalPanel(host, 'DAYS');
    const row = Array.from(days.querySelectorAll<HTMLElement>('fd-cycle-day-item')).find(element => element.textContent.includes(note));
    if (row === undefined) {
        throw new Error(`Expected to find the cycle day with note ${note}`);
    }
    return row;
}

describe('Cycle day editor ownership during a profile refresh', () => {
    it('keeps old day notes with the profile that opened the editor', async () => {
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
        const http = TestBed.inject(HttpTestingController);
        const transport = TestBed.runInInjectionContext(() => new CyclesService());
        upsertDay.mockImplementation((id, payload) => transport.upsertDay(id, payload));
        const removedNote = 'Day removed before retrying the current cycle';
        const editedDate = calendarDate('2026-08-15');
        const oldNote = 'Original profile journal note';
        const replacementNote = 'Replacement journal note';
        const original = cycleProfile({
            dayNotes: [
                { date: calendarDate('2026-08-16'), notes: removedNote },
                { date: editedDate, notes: oldNote },
            ],
        });
        const replacementId = entityId<'cycle-profile'>('00000000-0000-4000-8000-000000000013');
        const replacement = cycleProfile({ id: replacementId, dayNotes: [{ date: editedDate, notes: replacementNote }] });
        const reload = new Subject<CycleResponse>();
        getCurrent.mockReturnValueOnce(of(original)).mockReturnValueOnce(of(null)).mockReturnValueOnce(reload);
        clearDay.mockReturnValueOnce(of(void 0));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = await retryAfterJournalRemovalAsync(harness, removedNote);
        expect(reload.observed).toBe(true);
        harness.detectChanges();
        const oldEditor = openCalendarDayEditor(harness, editedDate);
        const oldNotes = requiredElementOfType(oldEditor, 'textarea', HTMLTextAreaElement);
        expect(oldNotes.value).toBe(oldNote);
        input(oldNotes, 'Unsaved note for the previous profile');
        harness.detectChanges();
        const oldSave = button('CYCLE_TRACKING.UPDATE_DAY', oldEditor);
        const request = { method: 'PUT', url: `${environment.apiUrls.cycles}/${replacementId}/days` };

        reload.next(replacement);
        reload.complete();
        expect(oldSave.isConnected).toBe(true);
        expect(oldSave.disabled).toBe(false);
        oldSave.click();
        http.expectNone(request, 'the old calendar form must not save personal notes in the replacement profile');
        await harness.fixture.whenStable();
        harness.detectChanges();
        expect(oldEditor.isConnected).toBe(false);

        const newEditor = openCalendarDayEditor(harness, editedDate);
        const newNotes = requiredElementOfType(newEditor, 'textarea', HTMLTextAreaElement);
        expect(newNotes.value).toBe(replacementNote);
        const savedNote = 'Updated replacement journal note';
        input(newNotes, savedNote);
        harness.detectChanges();
        click('CYCLE_TRACKING.UPDATE_DAY', newEditor);
        const saved = http.expectOne(request);
        expect(saved.request.body).toMatchObject({ date: editedDate, notes: savedNote });
        getCurrent.mockReturnValue(of({ ...replacement, dayNotes: [{ date: editedDate, notes: savedNote }] }));
        saved.flush({
            date: editedDate,
            cycleProfileId: replacementId,
            bleedingEntries: [],
            symptoms: [],
            fertilitySignal: null,
            notes: savedNote,
        });
        await harness.fixture.whenStable();
        harness.detectChanges();
        expect(showJournalEntry(host, savedNote).textContent).toContain(savedNote);
        http.verify();
    });
});

function openCalendarDayEditor(harness: RouterTestingHarness, date: string): HTMLElement {
    const host = cycleRouteHost(harness);
    const calendar = requiredElement(host, 'fd-cycle-calendar-card');
    requiredElementOfType(calendar, `[data-date="${date}"]`, HTMLButtonElement).click();
    harness.detectChanges();
    expect(selectedCalendarDate(host)).toBe(date);
    return dayEditor();
}

describe('Cycle journal date picker', () => {
    it('loads an existing day from the new entry picker without overwriting its unchanged note', async () => {
        const date = calendarDate('2026-08-16');
        const notes = 'Previously recorded';
        getCurrent.mockReturnValue(of(cycleProfile({ dayNotes: [{ date, notes }] })));
        upsertDay.mockReturnValueOnce(of({ date, cycleProfileId: CYCLE_ID, bleedingEntries: [], symptoms: [], fertilitySignal: null }));
        await renderAsync();
        click('CYCLE_HERO.WELLBEING', page);
        await stabilizeAsync();
        const editor = dayEditor();
        await pickDateAsync(requiredElement(editor, 'fd-ui-date-input'), date);
        expect(requiredElementOfType(editor, 'textarea', HTMLTextAreaElement).value).toBe(notes);
        expect(document.querySelector(CONFIRM_DIALOG)).toBeNull();
        click('CYCLE_TRACKING.SYMPTOM_PAIN', editor);
        await stabilizeAsync();
        click('CYCLE_TRACKING.SYMPTOM_IMPACT_9', requiredElement(editor, '[data-symptom="pain"]'));
        click('CYCLE_TRACKING.UPDATE_DAY', editor);
        await stabilizeAsync();
        expect(upsertDay).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, expect.objectContaining({ date, clearNotes: false, notes: undefined }));
        await waitForDialogCloseAsync(DAY_EDITOR);
        expect(showJournalEntry(page, notes).textContent).toContain(notes);
    });

    it('retains the original date and draft when cancelling, and opens the other day only after confirmation', async () => {
        const date = calendarDate('2026-08-16');
        const notes = 'Existing note for yesterday';
        getCurrent.mockReturnValue(of(cycleProfile({ dayNotes: [{ date, notes }] })));
        await renderAsync();
        click('CYCLE_HERO.WELLBEING', page);
        await stabilizeAsync();
        const editor = dayEditor();
        const picker = requiredElement(editor, 'fd-ui-date-input');
        const field = requiredElementOfType(picker, 'input', HTMLInputElement);
        const originalDate = field.value;
        const text = requiredElementOfType(editor, 'textarea', HTMLTextAreaElement);
        input(text, 'Unfinished note');
        await pickDateAsync(picker, date);
        click('COMMON.CANCEL', requiredElement(document.body, CONFIRM_DIALOG));
        await stabilizeAsync();
        expect(field.value).toBe(originalDate);
        expect(text.value).toBe('Unfinished note');

        await pickDateAsync(picker, date);
        click('CYCLE_TRACKING.SWITCH_DAY', requiredElement(document.body, CONFIRM_DIALOG));
        await stabilizeAsync();
        expect(text.value).toBe(notes);
        expect(upsertDay).not.toHaveBeenCalled();
    });

    it('shows a confirmed period without a log as a record to add details to, not a day to clear', async () => {
        const date = calendarDate('2026-08-15');
        getCurrent.mockReturnValue(
            of(
                cycleProfile({
                    menstrualEpisodes: [
                        {
                            id: EPISODE_ID,
                            cycleProfileId: CYCLE_ID,
                            startDate: date,
                            endDate: calendarDate('2026-08-16'),
                            status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
                            excludedFromPredictions: false,
                        },
                    ],
                }),
            ),
        );
        await renderAsync();
        const item = requiredElement(showJournalPanel(page, 'DAYS'), '.cycle-tracking__day');
        expect(item.textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
        expect(item.querySelector('[aria-label="CYCLE_TRACKING.CLEAR_DAY"]')).toBeNull();
        click('CYCLE_TRACKING.LOG_SELECTED_DAY', item);
        await stabilizeAsync();
        const editor = dayEditor();
        expect(editor.textContent).toContain('CYCLE_TRACKING.CONFIRMED_DAY_HINT');
        expect(editor.textContent).toContain('CYCLE_TRACKING.SAVE_DAY');
    });
});

describe('Cycle journal calendar-day ownership', () => {
    it('updates the chosen saved day without allowing its draft to overwrite a neighboring day', async () => {
        const editedDate = calendarDate('2026-08-15');
        const otherDate = calendarDate('2026-08-16');
        const editedNote = 'Journal entry selected in the calendar';
        const otherNote = 'Independent journal entry';
        const updatedNote = 'Corrected journal entry';
        const profile = cycleProfile({
            dayNotes: [
                { date: editedDate, notes: editedNote },
                { date: otherDate, notes: otherNote },
            ],
            bleedingEntries: [editedDate, otherDate].map(date => ({
                id: entityId<'bleeding-entry'>(`entry-${date}`),
                cycleProfileId: CYCLE_ID,
                date,
                type: BLEEDING_TYPE_BLEEDING,
                flow: CYCLE_FLOW_MEDIUM,
            })),
        });
        getCurrent.mockReturnValue(of(profile));
        upsertDay.mockImplementation((_profileId, payload) =>
            of({
                date: payload.date,
                cycleProfileId: CYCLE_ID,
                bleedingEntries: [],
                symptoms: [],
                fertilitySignal: null,
                notes: payload.notes,
            }),
        );
        await renderAsync();
        const calendar = requiredElement(page, 'fd-cycle-calendar-card');
        requiredElementOfType(calendar, `[data-date="${editedDate}"]`, HTMLButtonElement).click();
        await stabilizeAsync();
        expect(selectedCalendarDate(page)).toBe(editedDate);
        const editor = dayEditor();
        const notes = requiredElementOfType(editor, 'textarea', HTMLTextAreaElement);
        expect(notes.value).toBe(editedNote);

        const trigger = requiredElementOfType(editor, 'fd-ui-date-input button[aria-haspopup="dialog"]', HTMLButtonElement);
        trigger.click();
        await stabilizeAsync();
        const picker = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
        picker?.querySelector<HTMLButtonElement>(`[data-date="${otherDate}"]`)?.click();
        await stabilizeAsync();
        click('CYCLE_TRACKING.BLEEDING_NONE', editor);
        input(notes, updatedNote);
        click('CYCLE_TRACKING.UPDATE_DAY', editor);
        await stabilizeAsync();

        expect(upsertDay).toHaveBeenCalledExactlyOnceWith(
            CYCLE_ID,
            expect.objectContaining({ date: editedDate, clearBleeding: true, notes: updatedNote }),
        );
        expect(picker).toBeNull();
        expect(trigger.disabled).toBe(true);
        await waitForDialogCloseAsync(DAY_EDITOR);
        expect(showJournalEntry(page, otherNote).textContent).toContain(otherNote);
    });
});

describe('New cycle journal entries', () => {
    it('lets a new journal entry choose a different calendar date before saving', async () => {
        const chosenDate = calendarDate('2026-08-16');
        const note = 'Note logged for yesterday';
        const refreshed = cycleProfile({ dayNotes: [{ date: chosenDate, notes: note }] });
        getCurrent.mockReturnValueOnce(of(cycleProfile())).mockReturnValueOnce(of(refreshed));
        upsertDay.mockReturnValueOnce(
            of({ date: chosenDate, cycleProfileId: CYCLE_ID, bleedingEntries: [], symptoms: [], fertilitySignal: null, notes: note }),
        );
        await renderAsync();
        click('CYCLE_HERO.WELLBEING', page);
        await stabilizeAsync();
        const editor = dayEditor();
        await pickDateAsync(requiredElement(editor, 'fd-ui-date-input'), chosenDate);
        input(requiredElementOfType(editor, 'textarea', HTMLTextAreaElement), note);
        click('CYCLE_TRACKING.SAVE_DAY', editor);
        await stabilizeAsync();

        expect(upsertDay).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, expect.objectContaining({ date: chosenDate, notes: note }));
        await waitForDialogCloseAsync(DAY_EDITOR);
        expect(showJournalEntry(page, note).textContent).toContain(note);
    });
});

describe('Cycle history refresh after saving a journal day', () => {
    const refreshFailures = ['network error', 'no profile', 'another profile'] as const;

    it.each(refreshFailures)('keeps the saved entry and retries only the read after %s', async failure => {
        const date = calendarDate(TODAY);
        const note = 'Saved before prediction refresh';
        const refreshing = new Subject<CycleResponse | null>();
        const savedDay: CycleLogDay = {
            cycleProfileId: CYCLE_ID,
            date,
            bleedingEntries: [],
            symptoms: [],
            fertilitySignal: null,
            notes: note,
        };
        const refreshedProfile = cycleProfile({ dayNotes: [{ date, notes: note }] });
        upsertDay.mockReturnValueOnce(of(savedDay));
        getCurrent.mockReturnValueOnce(of(cycleProfile())).mockReturnValueOnce(refreshing).mockReturnValueOnce(of(refreshedProfile));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = cycleRouteHost(harness);

        click('CYCLE_HERO.WELLBEING', host);
        harness.detectChanges();
        input(requiredElementOfType(dayEditor(), 'textarea', HTMLTextAreaElement), note);
        harness.detectChanges();
        click('CYCLE_TRACKING.SAVE_DAY');
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(refreshing.observed).toBe(true);
        });
        expect(upsertDay).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, expect.objectContaining({ date, notes: note }));
        expect(getCurrent).toHaveBeenCalledTimes(2);

        if (failure === 'network error') {
            refreshing.error(API_ERROR);
        } else {
            refreshing.next(failure === 'no profile' ? null : cycleProfile({ id: entityId<'cycle-profile'>('replacement-cycle') }));
            refreshing.complete();
        }
        await vi.waitFor(() => {
            harness.detectChanges();
            expectSelectedNote(host, note);
            expectPageLoadToast('CYCLE_TRACKING.DAY_SAVED_REFRESH_FAILED');
            expect(document.querySelector(DAY_EDITOR)).toBeNull();
        });

        retryPageLoad('CYCLE_TRACKING.DAY_SAVED_REFRESH_FAILED');
        harness.detectChanges();
        const readsAfterRetry = 3;
        expect(getCurrent).toHaveBeenCalledTimes(readsAfterRetry);
        expect(upsertDay).toHaveBeenCalledOnce();
        expectNoLoadToast();
        const row = showJournalEntry(host, note);
        expect(row.textContent).toContain(note);

        click('CYCLE_TRACKING.EDIT_DAY', row);
        harness.detectChanges();
        expect(requiredElementOfType(dayEditor(), 'textarea', HTMLTextAreaElement).value).toBe(note);
    });
});

it.each(['write', 'refresh', 'error'] as const)('keeps a replacement journal save independent of an old %s', async outcome => {
    const date = calendarDate(TODAY);
    const removedDate = calendarDate('2026-08-16');
    const oldNote = 'Original profile note';
    const replacedNote = 'Replacement profile note';
    const submittedNote = 'Edit sent to the original profile';
    const removedNote = 'Earlier entry to remove';
    const original = cycleProfile({
        dayNotes: [
            { date, notes: oldNote },
            { date: removedDate, notes: removedNote },
        ],
    });
    const replacement = cycleProfile({
        id: entityId<'cycle-profile'>('replacement-cycle'),
        dayNotes: [{ date, notes: replacedNote }],
    });
    const reload = new Subject<CycleResponse>();
    const refresh = new Subject<CycleResponse | null>();
    const write = new Subject<CycleLogDay>();
    const replacementWrite = new Subject<CycleLogDay>();
    const savedDay = { date, cycleProfileId: CYCLE_ID, bleedingEntries: [], symptoms: [], fertilitySignal: null, notes: submittedNote };
    getCurrent
        .mockReturnValueOnce(of(original))
        .mockReturnValueOnce(of(null))
        .mockReturnValueOnce(reload)
        .mockReturnValue(outcome === 'refresh' ? refresh : of(original));
    clearDay.mockReturnValueOnce(of(void 0));
    upsertDay.mockReturnValueOnce(write).mockReturnValueOnce(replacementWrite);
    const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
    const host = await retryAfterJournalRemovalAsync(harness, removedNote);
    expect(reload.observed).toBe(true);
    harness.detectChanges();
    await submitTodayJournalNoteAsync(harness, host, oldNote, submittedNote);
    await vi.waitFor(() => {
        expect(upsertDay).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, expect.objectContaining({ date, notes: submittedNote }));
        expect(write.observed).toBe(true);
    });

    if (outcome === 'refresh') {
        write.next(savedDay);
        write.complete();
        await vi.waitFor(() => {
            expect(refresh.observed).toBe(true);
        });
    }
    reload.next(replacement);
    reload.complete();
    harness.detectChanges();
    expectSelectedNote(host, replacedNote);
    expect(document.querySelector(DAY_EDITOR)).toBeNull();
    const newNote = 'Edit sent to the replacement profile';
    const newEditor = await submitTodayJournalNoteAsync(harness, host, replacedNote, newNote);
    await vi.waitFor(() => {
        expect(upsertDay).toHaveBeenLastCalledWith(replacement.id, expect.objectContaining({ date, notes: newNote }));
        expect(replacementWrite.observed).toBe(true);
    });
    expect(upsertDay).toHaveBeenCalledTimes(2);

    const readsAfterReload = getCurrent.mock.calls.length;
    settlePreviousJournalSave(outcome, write, refresh, savedDay);
    await waitForAsyncTasksAsync();
    harness.detectChanges();
    expect(replacementWrite.observed).toBe(true);
    expect(button('CYCLE_TRACKING.UPDATE_DAY', newEditor).disabled).toBe(true);
    expectSelectedNote(host, replacedNote);
    expect(host.textContent).not.toContain(submittedNote);
    expectNoLoadToast();
    expect(getCurrent).toHaveBeenCalledTimes(readsAfterReload);

    getCurrent.mockReturnValueOnce(of(replacement));
    replacementWrite.next({ ...savedDay, cycleProfileId: replacement.id, notes: newNote });
    replacementWrite.complete();
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(newEditor.isConnected).toBe(false);
        expectSelectedNote(host, newNote);
    });
});

it.each(['write', 'prediction refresh'] as const)(
    'keeps the replacement journal when the old %s resolves in the same fetch batch',
    async stage => {
        TestBed.configureTestingModule({ providers: [provideHttpClient()] });
        const transport = TestBed.runInInjectionContext(() => new CyclesService());
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
        const date = calendarDate(TODAY);
        const removedDate = calendarDate('2026-08-16');
        const loadedNote = 'Current note in the original journal';
        const removedNote = 'Earlier entry removed before retry';
        const replacementNote = 'Current note in the replacement journal';
        const submittedNote = 'Submitted note for the original journal';
        const original = cycleProfile({
            dayNotes: [
                { date, notes: loadedNote },
                { date: removedDate, notes: removedNote },
            ],
        });
        const replacement = cycleProfile({
            id: entityId<'cycle-profile'>('replacement-fetch-batch'),
            trackingStartDate: date,
            dayNotes: [{ date, notes: replacementNote }],
            menstrualEpisodes: [],
        });
        const savedDay: CycleLogDay = {
            date,
            cycleProfileId: CYCLE_ID,
            notes: submittedNote,
            bleedingEntries: [],
            symptoms: [],
            fertilitySignal: null,
        };
        const refreshed = cycleProfile({
            menstrualEpisodes: [
                {
                    id: EPISODE_ID,
                    cycleProfileId: CYCLE_ID,
                    startDate: date,
                    endDate: null,
                    status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
                    excludedFromPredictions: false,
                },
            ],
        });
        const oldBody = openJournalResponseBody(stage === 'write' ? savedDay : refreshed);
        const replacementBody = openJournalResponseBody(replacement);
        const fetch = stubCycleJournalFetch(
            replacementBody.response,
            stage === 'write' ? oldBody.response : Response.json(savedDay),
            stage === 'prediction refresh' ? oldBody.response : Response.json(refreshed),
        );
        getCurrent
            .mockReturnValueOnce(of(original))
            .mockReturnValueOnce(of(null))
            .mockImplementation(() => transport.getCurrent());
        clearDay.mockReturnValueOnce(of(void 0));
        upsertDay.mockImplementation((profileId, payload) => transport.upsertDay(profileId, payload));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = await retryAfterJournalRemovalAsync(harness, removedNote);
        await submitTodayJournalNoteAsync(harness, host, loadedNote, submittedNote);
        const expectedNetworkCount = 2 + Number(stage === 'prediction refresh');
        await vi.waitFor(() => {
            expect(upsertDay).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, expect.objectContaining({ date, notes: submittedNote }));
            expect(fetch).toHaveBeenCalledTimes(expectedNetworkCount);
        });

        // FetchBackend must have read both JSON bodies before either stream reports EOF.
        await Promise.all([oldBody.primeAsync(), replacementBody.primeAsync()]);
        await Promise.all([oldBody.finishAsync(), replacementBody.finishAsync()]);
        await vi.waitFor(() => {
            harness.detectChanges();
            expectSelectedNote(host, replacementNote);
            expect(document.querySelector(DAY_EDITOR)).toBeNull();
        });
        expect(fetch).toHaveBeenCalledTimes(expectedNetworkCount);
        expect(host.textContent).not.toContain(submittedNote);
        expectNoLoadToast();
        expect(openRoutedEpisodeHistory(harness).textContent).toContain('CYCLE_TRACKING.EPISODE_HISTORY_EMPTY');
    },
);

function openJournalResponseBody(value: CycleLogDay | CycleResponse): {
    response: Response;
    primeAsync: () => Promise<void>;
    finishAsync: () => Promise<void>;
} {
    const stream = new TransformStream<Uint8Array, Uint8Array>();
    const writer = stream.writable.getWriter();
    return {
        response: new Response(stream.readable, { headers: { 'content-type': 'application/json' } }),
        primeAsync: async () => writer.write(new TextEncoder().encode(JSON.stringify(value))),
        finishAsync: async () => writer.close(),
    };
}

function stubCycleJournalFetch(replacement: Response, write: Response, refresh: Response): Mock<typeof globalThis.fetch> {
    const currentResponses = [replacement, refresh];
    const basePath = new URL(environment.apiUrls.cycles).pathname;
    const fetch = vi.fn<typeof globalThis.fetch>(async (resource, init) => {
        if (typeof resource !== 'string') {
            throw new Error('Expected a Cycle Journal request URL.');
        }
        const path = new URL(resource).pathname;
        if (init?.method === 'GET' && path === `${basePath}/current`) {
            const response = currentResponses.shift();
            if (response !== undefined) {
                return new Promise<Response>(resolve => {
                    resolve(response);
                });
            }
        }
        if (init?.method === 'PUT' && path === `${basePath}/${CYCLE_ID}/days`) {
            return new Promise<Response>(resolve => {
                resolve(write);
            });
        }
        throw new Error(`Unexpected Cycle Journal fetch request: ${path}`);
    });
    vi.stubGlobal('fetch', fetch);
    return fetch;
}

async function submitTodayJournalNoteAsync(
    harness: RouterTestingHarness,
    host: HTMLElement,
    loadedNote: string,
    note: string,
): Promise<HTMLElement> {
    click('CYCLE_HERO.WELLBEING', host);
    harness.detectChanges();
    expect(document.querySelector(DAY_EDITOR), 'The current profile journal editor opens on Edit Today').toBeInstanceOf(HTMLElement);
    const editor = dayEditor();
    const notes = requiredElementOfType(editor, 'textarea', HTMLTextAreaElement);
    expect(notes.value).toBe(loadedNote);
    input(notes, note);
    // The fresh submit is a separate native event after any prior form submission unwinds.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    harness.detectChanges();
    click('CYCLE_TRACKING.UPDATE_DAY', editor);
    return editor;
}

function settlePreviousJournalSave(
    outcome: 'write' | 'refresh' | 'error',
    write: Subject<CycleLogDay>,
    refresh: Subject<CycleResponse | null>,
    savedDay: CycleLogDay,
): void {
    if (outcome === 'error') {
        write.error(API_ERROR);
    } else if (outcome === 'write') {
        write.next(savedDay);
        write.complete();
    } else {
        refresh.next(null);
        refresh.complete();
    }
}

async function retryAfterJournalRemovalAsync(harness: RouterTestingHarness, note: string): Promise<HTMLElement> {
    const host = await renderJournalRemovalFailureAsync(harness, note);
    clickJournalRetry();
    closeJournal();
    return host;
}

async function renderJournalRemovalFailureAsync(harness: RouterTestingHarness, note: string): Promise<HTMLElement> {
    const host = cycleRouteHost(harness);
    confirmJournalRemoval(harness, showJournalEntry(host, note));
    await vi.waitFor(() => {
        harness.detectChanges();
        expectJournalLoadToast();
    });
    return host;
}

it('keeps a journal removal confirmation on the profile that opened it', async () => {
    const removedDate = calendarDate('2026-08-16');
    const retainedDate = calendarDate(TODAY);
    const removedNote = 'Earlier entry to remove before retry';
    const originalNote = 'Original profile entry';
    const replacementNote = 'Replacement entry on the same date';
    const original = cycleProfile({
        dayNotes: [
            { date: removedDate, notes: removedNote },
            { date: retainedDate, notes: originalNote },
        ],
    });
    const replacement = cycleProfile({
        id: entityId<'cycle-profile'>('replacement-journal-confirmation'),
        dayNotes: [{ date: retainedDate, notes: replacementNote }],
    });
    const retry = new Subject<CycleResponse>();
    getCurrent
        .mockReturnValueOnce(of(original))
        .mockReturnValueOnce(of(null))
        .mockReturnValueOnce(retry)
        .mockReturnValue(of({ ...replacement, dayNotes: [] }));
    clearDay.mockReturnValue(of(void 0));
    const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
    const host = await renderJournalRemovalFailureAsync(harness, removedNote);

    clickJournalRetry();
    expect(retry.observed).toBe(true);
    click('CYCLE_TRACKING.CLEAR_DAY', showJournalEntry(host, originalNote));
    harness.detectChanges();
    const originalConfirmation = requiredElement(document.body, CONFIRM_DIALOG);
    loadReplacementCycle(retry, replacement, harness);
    expect(document.querySelector(JOURNAL)).toBeNull();
    expectSelectedNote(host, replacementNote);

    click('CYCLE_TRACKING.CLEAR_DAY', originalConfirmation);
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(clearDay.mock.calls).toEqual([[CYCLE_ID, removedDate]]);

    confirmJournalRemoval(harness, showJournalEntry(host, replacementNote));
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(requiredElement(document.body, JOURNAL).textContent).not.toContain(replacementNote);
    });
    expect(clearDay.mock.calls).toEqual([
        [CYCLE_ID, removedDate],
        [replacement.id, retainedDate],
    ]);
});

describe('Cycle history refresh after removal', () => {
    it('keeps the confirmed removal while retrying a refresh that returned no profile', async () => {
        const date = calendarDate('2026-08-16');
        const note = 'Entry to remove';
        getCurrent
            .mockReturnValueOnce(of(cycleProfile({ dayNotes: [{ date, notes: note }] })))
            .mockReturnValueOnce(of(null))
            .mockReturnValueOnce(of(cycleProfile()));
        clearDay.mockReturnValueOnce(of(void 0));
        await renderAsync();
        const journal = openJournal(page);
        const row = requiredElement(journal, 'fd-cycle-day-item');
        expect(row.textContent).toContain(note);

        click('CYCLE_TRACKING.CLEAR_DAY', row);
        await stabilizeAsync();
        click('CYCLE_TRACKING.CLEAR_DAY', requiredElement(document.body, CONFIRM_DIALOG));
        await stabilizeAsync();
        expect(journal.textContent).not.toContain(note);
        expectJournalLoadToast();

        clickJournalRetry();
        await stabilizeAsync();

        expect(clearDay).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, date);
        expectNoLoadToast();
        expect(journal.textContent).not.toContain(note);
    });
});

describe('Cycle journal removal after loading a replacement profile', () => {
    it.each(['removal', 'refresh', 'error'] as const)('keeps a replacement clear independent of an old %s', async stage => {
        const latestDate = calendarDate('2026-08-16');
        const date = calendarDate('2026-08-15');
        const previous = cycleProfile({
            dayNotes: [
                { date: latestDate, notes: 'First journal entry' },
                { date, notes: 'Old journal entry' },
            ],
        });
        const nextNote = 'Journal entry from the new profile';
        const replacement = cycleProfile({
            id: entityId<'cycle-profile'>('replacement-cycle'),
            dayNotes: [{ date, notes: nextNote }],
        });
        const removing = new Subject<void>();
        const refreshing = new Subject<CycleResponse | null>();
        const replacementRemoval = new Subject<void>();
        const pending = stage === 'refresh' ? refreshing : removing;
        clearDay
            .mockReturnValueOnce(of(void 0))
            .mockReturnValueOnce(stage === 'refresh' ? of(void 0) : removing)
            .mockReturnValueOnce(replacementRemoval);
        getCurrent.mockReturnValueOnce(of(previous)).mockReturnValueOnce(of(null));
        if (stage === 'refresh') {
            getCurrent.mockReturnValueOnce(refreshing);
        }
        getCurrent.mockReturnValue(of(replacement));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = await renderJournalRemovalFailureAsync(harness, 'First journal entry');
        const journal = requiredElement(document.body, JOURNAL);
        const row = requiredElement(journal, 'fd-cycle-day-item');
        expect(row.textContent).toContain('Old journal entry');
        confirmJournalRemoval(harness, row);
        await vi.waitFor(() => {
            expect(pending.observed).toBe(true);
        });
        expect(clearDay).toHaveBeenLastCalledWith(CYCLE_ID, date);

        clickJournalRetry();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(journal.isConnected).toBe(false);
        });

        const replacementRow = showJournalEntry(host, nextNote);
        expect(button('CYCLE_TRACKING.CLEAR_DAY', replacementRow).disabled).toBe(false);
        confirmJournalRemoval(harness, replacementRow);
        await vi.waitFor(() => {
            expect(replacementRemoval.observed).toBe(true);
        });
        harness.detectChanges();
        expect(clearDay.mock.calls).toEqual([
            [CYCLE_ID, latestDate],
            [CYCLE_ID, date],
            [replacement.id, date],
        ]);
        expect(button('CYCLE_TRACKING.CLEAR_DAY', replacementRow).disabled).toBe(true);

        const readsAfterRetry = getCurrent.mock.calls.length;
        completePreviousJournalClear(stage, removing, refreshing);
        harness.detectChanges();

        expectNoLoadToast();
        expect(requiredElement(document.body, JOURNAL).textContent).not.toContain('CYCLE_TRACKING.CLEAR_DAY_FAILED');
        expect(replacementRemoval.observed).toBe(true);
        expect(button('CYCLE_TRACKING.CLEAR_DAY', showJournalEntry(host, nextNote)).disabled).toBe(true);
        expect(getCurrent).toHaveBeenCalledTimes(readsAfterRetry);

        getCurrent.mockReturnValueOnce(of({ ...replacement, dayNotes: [] }));
        replacementRemoval.next();
        replacementRemoval.complete();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(requiredElement(document.body, JOURNAL).textContent).not.toContain(nextNote);
        });
        expect(getCurrent).toHaveBeenCalledTimes(readsAfterRetry + 1);
        expectNoLoadToast();
        expect(requiredElement(document.body, JOURNAL).textContent).not.toContain('CYCLE_TRACKING.CLEAR_DAY_FAILED');
    });
});

function completePreviousJournalClear(
    stage: 'removal' | 'refresh' | 'error',
    removing: Subject<void>,
    refreshing: Subject<CycleResponse | null>,
): void {
    if (stage === 'refresh') {
        refreshing.next(null);
        refreshing.complete();
    } else if (stage === 'error') {
        removing.error(API_ERROR);
    } else {
        removing.next();
        removing.complete();
    }
}

function confirmJournalRemoval(harness: RouterTestingHarness, row: HTMLElement): void {
    click('CYCLE_TRACKING.CLEAR_DAY', row);
    harness.detectChanges();
    click('CYCLE_TRACKING.CLEAR_DAY', requiredElement(document.body, CONFIRM_DIALOG));
}

describe('Cycle journal deletion recovery', () => {
    it('blocks day editing during deletion and restores editing on the same rows on failure', async () => {
        const targetDate = calendarDate('2026-08-16');
        const retainedNote = { date: calendarDate('2026-08-15'), notes: 'Retained journal entry' };
        const targetNote = { date: targetDate, notes: 'Journal entry to remove' };
        getCurrent
            .mockReturnValueOnce(of(cycleProfile({ dayNotes: [retainedNote, targetNote], menstrualEpisodes: undefined })))
            .mockReturnValueOnce(of(cycleProfile({ dayNotes: [retainedNote] })));
        const pending = new Subject<void>();
        clearDay.mockReturnValueOnce(pending).mockReturnValueOnce(of(void 0));
        await renderAsync();
        const journal = openJournal(page);
        const target = requiredElement(journal, 'fd-cycle-day-item:first-of-type');
        const retained = requiredElement(journal, 'fd-cycle-day-item:nth-of-type(2)');
        expect(target.textContent).toContain(targetNote.notes);
        expect(retained.textContent).toContain(retainedNote.notes);

        click('CYCLE_TRACKING.CLEAR_DAY', target);
        await stabilizeAsync();
        const competingRemoval = button('CYCLE_TRACKING.CLEAR_DAY', retained);
        click('CYCLE_TRACKING.CLEAR_DAY', requiredElement(document.body, CONFIRM_DIALOG));
        expect(pending.observed).toBe(true);
        expect(competingRemoval.disabled).toBe(false);
        competingRemoval.click();
        await stabilizeAsync();
        expect(document.querySelector(CONFIRM_DIALOG)).toBeNull();
        expect(clearDay).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, targetDate);
        expect(button('CYCLE_TRACKING.CLEAR_DAY', target).disabled).toBe(true);
        expect(button('CYCLE_TRACKING.CLEAR_DAY', retained).disabled).toBe(true);
        expect(button('CYCLE_TRACKING.EDIT_DAY', retained).disabled).toBe(true);

        const hero = requiredElement(page, 'fd-cycle-journal-hero');
        expect(button('CYCLE_HERO.WELLBEING', hero).disabled).toBe(true);
        click('CYCLE_TRACKING.EDIT_DAY', retained);
        await stabilizeAsync();
        expect(selectedCalendarDate(page)).toBe(TODAY);
        expect(document.querySelector(DAY_EDITOR)).toBeNull();
        expect(upsertDay).not.toHaveBeenCalled();

        pending.error(API_ERROR);
        await stabilizeAsync();
        expect(getCurrent).toHaveBeenCalledOnce();
        expect(target.isConnected).toBe(true);
        expect(retained.isConnected).toBe(true);
        expect(journal.textContent).toContain('CYCLE_TRACKING.CLEAR_DAY_FAILED');
        expect(button('CYCLE_TRACKING.CLEAR_DAY', target).disabled).toBe(false);
        expect(button('CYCLE_TRACKING.EDIT_DAY', retained).disabled).toBe(false);

        click('CYCLE_TRACKING.EDIT_DAY', retained);
        await stabilizeAsync();
        expect(document.querySelector(DAY_EDITOR)).toBeInstanceOf(HTMLElement);
        expect(requiredElementOfType(dayEditor(), 'textarea', HTMLTextAreaElement).value).toBe(retainedNote.notes);
        expect(journal.isConnected).toBe(true);
        click('COMMON.CANCEL', dayEditor());
        await stabilizeAsync();
        expect(document.querySelector(DAY_EDITOR)).toBeNull();

        click('CYCLE_TRACKING.CLEAR_DAY', target);
        await stabilizeAsync();
        click('CYCLE_TRACKING.CLEAR_DAY', requiredElement(document.body, CONFIRM_DIALOG));
        await stabilizeAsync();
        expect(clearDay.mock.calls).toEqual([
            [CYCLE_ID, targetDate],
            [CYCLE_ID, targetDate],
        ]);
        expect(getCurrent).toHaveBeenCalledTimes(2);
        expect(target.isConnected).toBe(false);
        expect(retained.isConnected).toBe(true);
        expect(journal.textContent).not.toContain('CYCLE_TRACKING.CLEAR_DAY_FAILED');
    });
});

describe('Cycle calendar while deleting a journal entry', () => {
    it('keeps the selected date and calendar editor locked after leaving the journal while a deletion is pending', async () => {
        const note = 'Removing an entry from the journal';
        getCurrent.mockReturnValue(of(cycleProfile({ dayNotes: [{ date: calendarDate('2026-08-16'), notes: note }] })));
        const pending = new Subject<void>();
        clearDay.mockReturnValue(pending);
        await renderAsync();
        click('CYCLE_TRACKING.CLEAR_DAY', showJournalEntry(page, note));
        await stabilizeAsync();
        click('CYCLE_TRACKING.CLEAR_DAY', requiredElement(document.body, CONFIRM_DIALOG));
        await stabilizeAsync();
        closeJournal();

        const hero = requiredElement(page, 'fd-cycle-journal-hero');
        click('CYCLE_HERO.WELLBEING', hero);
        requiredElementOfType(page, 'fd-cycle-calendar-card [data-date="2026-08-16"]', HTMLButtonElement).click();
        await stabilizeAsync();
        expect(selectedCalendarDate(page)).toBe(TODAY);
        expect(document.querySelector(DAY_EDITOR)).toBeNull();
        expect(upsertDay).not.toHaveBeenCalled();

        pending.error(API_ERROR);
        await stabilizeAsync();
        click('CYCLE_HERO.WELLBEING', hero);
        await stabilizeAsync();
        expect(document.querySelector(DAY_EDITOR)).toBeInstanceOf(HTMLElement);
    });
});

describe('Cycle episode calendar dates', () => {
    it('shows the newest episode first and keeps both date ranges when the history language changes', async () => {
        const start = calendarDate(TRACKING_START);
        const end = calendarDate('2026-08-05');
        const laterStart = calendarDate('2026-08-10');
        const laterEnd = calendarDate('2026-08-13');
        const episode = {
            id: EPISODE_ID,
            cycleProfileId: CYCLE_ID,
            startDate: calendarDate(`${start}T00:00:00Z`),
            endDate: calendarDate(`${end}T00:00:00Z`),
            status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
            excludedFromPredictions: false,
        };
        getCurrent.mockReturnValue(
            of(
                cycleProfile({
                    menstrualEpisodes: [
                        episode,
                        {
                            ...episode,
                            id: entityId<'menstrual-episode'>('later-episode'),
                            startDate: laterStart,
                            endDate: laterEnd,
                        },
                    ],
                }),
            ),
        );
        const translate = TestBed.inject(TranslateService);
        const dateRange = { CYCLE_TRACKING: { EPISODE_DATE_RANGE: '{{ start }} — {{ end }}' } };
        translate.setTranslation('en', dateRange);
        translate.setTranslation('ru', dateRange);
        await firstValueFrom(translate.use('en'));
        await renderAsync();
        click('CYCLE_INSIGHTS.ALL_DATES', requiredElement(page, 'fd-cycle-history-card'));
        await stabilizeAsync();
        const dialog = requiredElement(document.body, JOURNAL);
        const history = requiredElement(dialog, JOURNAL_PANELS.PERIODS);
        expect(history.closest('[hidden]')).toBeNull();
        expect(requiredElement(dialog, JOURNAL_PANELS.DAYS).closest('[hidden]')).not.toBeNull();
        const displayedRanges = Array.from(history.querySelectorAll('.cycle-tracking__episode strong'));
        expect(displayedRanges.map(range => range.textContent.trim())).toEqual([
            cycleEpisodeRange('en-US', laterStart, laterEnd),
            cycleEpisodeRange('en-US', start, end),
        ]);

        await firstValueFrom(translate.use('ru'));
        await stabilizeAsync();

        expect(displayedRanges.map(range => range.textContent.trim())).toEqual([
            cycleEpisodeRange('ru-RU', laterStart, laterEnd),
            cycleEpisodeRange('ru-RU', start, end),
        ]);
    });
});

describe('Cycle history period confirmation', () => {
    it('keeps the inferred day on failure and confirms the same calendar date on retry', async () => {
        const date = calendarDate('2026-08-16');
        const wireDate = calendarDate(`${date}T00:00:00Z`);
        const episode = {
            id: EPISODE_ID,
            cycleProfileId: CYCLE_ID,
            startDate: wireDate,
            endDate: null,
            status: MENSTRUAL_EPISODE_STATUS_INFERRED,
            excludedFromPredictions: false,
        };
        const inferred = cycleProfile({
            menstrualEpisodes: [episode],
            bleedingEntries: [
                {
                    id: entityId<'bleeding-entry'>('bleeding'),
                    cycleProfileId: CYCLE_ID,
                    date: wireDate,
                    type: BLEEDING_TYPE_BLEEDING,
                    flow: CYCLE_FLOW_MEDIUM,
                },
            ],
        });
        const confirmed = { ...inferred, menstrualEpisodes: [{ ...episode, status: MENSTRUAL_EPISODE_STATUS_CONFIRMED }] };
        const pending = new Subject<CycleResponse>();
        getCurrent.mockReturnValue(of(inferred));
        confirmPeriodStart.mockReturnValueOnce(pending).mockReturnValueOnce(of(confirmed));
        await renderAsync();
        const journal = openJournal(page);
        const row = requiredElement(journal, 'fd-cycle-day-item');
        expect(row.textContent).toContain('CYCLE_TRACKING.PERIOD_START_INFERRED');

        click('CYCLE_TRACKING.CONFIRM_PERIOD_START', row);
        fixture.detectChanges();
        expect(button('CYCLE_TRACKING.EDIT_DAY', row).disabled).toBe(true);
        expect(button('CYCLE_TRACKING.CLEAR_DAY', row).disabled).toBe(true);
        expect(confirmPeriodStart).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, date);

        pending.error(API_ERROR);
        await stabilizeAsync();
        expect(journal.textContent).toContain('CYCLE_TRACKING.CONFIRM_PERIOD_START_FAILED');
        expect(row.textContent).toContain('CYCLE_TRACKING.PERIOD_START_INFERRED');
        await waitAndClickAsync('CYCLE_TRACKING.CONFIRM_PERIOD_START', row);
        await stabilizeAsync();

        expect(confirmPeriodStart).toHaveBeenLastCalledWith(CYCLE_ID, date);
        expect(confirmPeriodStart).toHaveBeenCalledTimes(2);
        expect(row.textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
        expect(journal.textContent).not.toContain('CYCLE_TRACKING.CONFIRM_PERIOD_START_FAILED');
    });
});

describe('Cycle period confirmation after loading a replacement profile', () => {
    it.each(['success', 'failure'] as const)('keeps a replacement period confirmation independent of an old %s', async outcome => {
        const date = calendarDate('2026-08-16');
        const replacementNote = 'Journal entry from the replacement profile';
        const { original, replacement, episode, replacementEpisode } = periodConfirmationProfiles(date, replacementNote);
        const pending = new Subject<CycleResponse>();
        const replacementConfirmation = new Subject<CycleResponse>();
        getCurrent.mockReturnValueOnce(of(original)).mockReturnValueOnce(of(null)).mockReturnValueOnce(of(replacement));
        clearDay.mockReturnValueOnce(of(void 0));
        confirmPeriodStart.mockReturnValueOnce(pending).mockReturnValueOnce(replacementConfirmation);
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = cycleRouteHost(harness);

        const journal = openJournal(host);
        confirmJournalRemoval(harness, requiredElement(journal, 'fd-cycle-day-item:first-of-type'));
        await vi.waitFor(() => {
            harness.detectChanges();
            expectJournalLoadToast();
        });
        click('CYCLE_TRACKING.CONFIRM_PERIOD_START', requiredElement(journal, 'fd-cycle-day-item'));
        harness.detectChanges();
        expect(confirmPeriodStart).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, date);

        clickJournalRetry();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(journal.isConnected).toBe(false);
        });

        const row = showJournalEntry(host, replacementNote);
        const replacementButton = button('CYCLE_TRACKING.CONFIRM_PERIOD_START', row);
        expect(replacementButton.disabled).toBe(false);
        replacementButton.click();
        harness.detectChanges();
        expect(replacementConfirmation.observed).toBe(true);
        expect(confirmPeriodStart.mock.calls).toEqual([
            [CYCLE_ID, date],
            [replacement.id, date],
        ]);

        if (outcome === 'success') {
            pending.next({ ...original, menstrualEpisodes: [{ ...episode, status: MENSTRUAL_EPISODE_STATUS_CONFIRMED }] });
            pending.complete();
        } else {
            pending.error(API_ERROR);
        }
        harness.detectChanges();

        expect(replacementConfirmation.observed).toBe(true);
        expect(replacementButton.disabled).toBe(true);
        expect(row.textContent).not.toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
        expect(requiredElement(document.body, JOURNAL).textContent).not.toContain('CYCLE_TRACKING.CONFIRM_PERIOD_START_FAILED');
        replacementConfirmation.next({
            ...replacement,
            menstrualEpisodes: [{ ...replacementEpisode, status: MENSTRUAL_EPISODE_STATUS_CONFIRMED }],
        });
        replacementConfirmation.complete();
        harness.detectChanges();
        const updated = showJournalEntry(host, replacementNote);
        expect(updated.textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
        expect(button('CYCLE_TRACKING.EDIT_DAY', updated).disabled).toBe(false);
    });
});

function periodConfirmationProfiles(
    date: CalendarDate,
    replacementNote: string,
): {
    original: CycleResponse;
    replacement: CycleResponse;
    episode: MenstrualEpisode;
    replacementEpisode: MenstrualEpisode;
} {
    const episode: MenstrualEpisode = {
        id: EPISODE_ID,
        cycleProfileId: CYCLE_ID,
        startDate: date,
        endDate: null,
        status: MENSTRUAL_EPISODE_STATUS_INFERRED,
        excludedFromPredictions: false,
    };
    const original = cycleProfile({
        dayNotes: [{ date: calendarDate(TODAY), notes: 'Journal entry to remove' }],
        menstrualEpisodes: [episode],
        bleedingEntries: [
            {
                id: entityId<'bleeding-entry'>('inferred-bleeding'),
                cycleProfileId: CYCLE_ID,
                date,
                type: BLEEDING_TYPE_BLEEDING,
                flow: CYCLE_FLOW_MEDIUM,
            },
        ],
    });
    const replacementId = entityId<'cycle-profile'>('replacement-cycle');
    const replacementEpisode = {
        ...episode,
        id: entityId<'menstrual-episode'>('replacement-episode'),
        cycleProfileId: replacementId,
    };
    const replacement = cycleProfile({
        id: replacementId,
        dayNotes: [{ date, notes: replacementNote }],
        menstrualEpisodes: [replacementEpisode],
        bleedingEntries: original.bleedingEntries.map(entry => ({ ...entry, cycleProfileId: replacementId })),
    });
    return { original, replacement, episode, replacementEpisode };
}

const currentCycleRead = { method: 'GET', url: `${environment.apiUrls.cycles}/current` };
const sameProfilePeriodNote = 'The cycle start shown in history';

describe('Cycle period confirmation and factor persistence', () => {
    it('retains an edited factor until period confirmation finishes and then saves both changes', async () => {
        const { initial, factor, episode, factorRequest, periodRequest } = cyclePeriodAndFactorFixture();
        const { harness, host, http } = await mountCycleMutationsOverHttpAsync(initial);
        const card = showJournalPanel(host, 'FACTORS');
        click('CYCLE_TRACKING.EDIT_FACTOR', card);
        harness.detectChanges();
        const draft = requiredElementOfType(card, 'textarea', HTMLTextAreaElement);
        const updatedNote = 'Edited factor note';
        input(draft, updatedNote);

        const form = requiredElementOfType(card, 'form', HTMLFormElement);
        const submitted = vi.fn();
        form.addEventListener('submit', submitted);
        const save = button('CYCLE_TRACKING.UPDATE_FACTOR', card);
        const row = showJournalEntry(host, sameProfilePeriodNote);
        click('CYCLE_TRACKING.CONFIRM_PERIOD_START', row);
        const confirmation = http.expectOne(periodRequest);
        expect(confirmation.request.body).toEqual({ date: episode.startDate });
        // Exercise an already queued submit in the same turn, before the pending state is rendered.
        expect(save.disabled).toBe(false);
        form.requestSubmit();
        expect(submitted).toHaveBeenCalledOnce();

        await harness.fixture.whenStable();
        harness.detectChanges();
        showJournalPanel(host, 'FACTORS');
        const end = button('CYCLE_TRACKING.END_FACTOR', card);
        expect(save.disabled).toBe(true);
        expect(end.disabled).toBe(true);
        save.click();
        end.click();
        expect(submitted).toHaveBeenCalledOnce();
        http.expectNone(factorRequest);
        expect(draft.value).toBe(updatedNote);

        const confirmed = { ...initial, menstrualEpisodes: [episode] };
        confirmation.flush(confirmed);
        harness.detectChanges();
        expect(save.disabled).toBe(false);
        expect(draft.value).toBe(updatedNote);
        save.click();
        const factorSave = await vi.waitFor(() => http.expectOne(factorRequest));
        expect(factorSave.request.body).toMatchObject({ factorId: factor.id, notes: updatedNote });
        factorSave.flush({ ...confirmed, factors: [{ ...factor, notes: updatedNote }] });
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(button('CYCLE_TRACKING.EDIT_FACTOR', card).disabled).toBe(false);
        });
        click('CYCLE_TRACKING.EDIT_FACTOR', card);
        harness.detectChanges();
        expect(showJournalEntry(host, sameProfilePeriodNote).textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
        expect(requiredElementOfType(card, 'textarea', HTMLTextAreaElement).value).toBe(updatedNote);
    });

    it('waits for the factor end before confirming the same period start', async () => {
        const { initial, factor, episode, factorRequest, periodRequest } = cyclePeriodAndFactorFixture();
        const { harness, host, http } = await mountCycleMutationsOverHttpAsync(initial);
        const card = showJournalPanel(host, 'FACTORS');

        click('CYCLE_TRACKING.END_FACTOR', card);
        const end = http.expectOne(factorRequest);
        expect(end.request.body).toMatchObject({ factorId: factor.id, endDate: TODAY });
        harness.detectChanges();
        const row = showJournalEntry(host, sameProfilePeriodNote);
        const confirm = button('CYCLE_TRACKING.CONFIRM_PERIOD_START', row);
        expect(confirm.disabled).toBe(true);
        confirm.click();
        http.expectNone(periodRequest);
        expect(row.textContent).toContain('CYCLE_TRACKING.PERIOD_START_INFERRED');

        const ended = { ...initial, factors: [{ ...factor, endDate: calendarDate(TODAY) }] };
        end.flush(ended);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(confirm.disabled).toBe(false);
        });
        confirm.click();
        const confirmation = http.expectOne(periodRequest);
        expect(confirmation.request.body).toEqual({ date: episode.startDate });
        confirmation.flush({ ...ended, menstrualEpisodes: [episode] });
        harness.detectChanges();

        expect(showJournalPanel(host, 'FACTORS').textContent).toContain('CYCLE_TRACKING.FACTOR_ENDS_TODAY');
        expect(showJournalEntry(host, sameProfilePeriodNote).textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
    });
});

it('keeps a fertility revocation draft while a factor saves and persists it afterward', async () => {
    const { initial, factor, factorRequest, episode } = cyclePeriodAndFactorFixture();
    const tracking = cycleConsent('tracking', CYCLE_CONSENT_PURPOSE_CYCLE_TRACKING);
    const fertility = cycleConsent('fertility', CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS);
    const profile: CycleResponse = {
        ...initial,
        consents: [tracking, fertility],
        fertilitySignals: [
            {
                id: entityId<'fertility-signal'>('a26904be-8cfd-4fe1-9bb9-51faa12066ff'),
                cycleProfileId: initial.id,
                date: episode.startDate,
                basalBodyTemperatureCelsius: 36.66,
                ovulationTestResult: OVULATION_TEST_RESULT_UNKNOWN,
            },
        ],
    };
    const factorSaved = { ...profile, factors: [{ ...factor, endDate: calendarDate(TODAY) }] };
    const consentRevoked = {
        ...factorSaved,
        consents: [tracking, { ...fertility, isActive: false, revokedAtUtc: utcInstant('2026-08-17T12:00:00Z') }],
        fertilitySignals: [],
    };
    const { harness, host, http } = await mountCycleMutationsOverHttpAsync(profile);
    const transport = TestBed.runInInjectionContext(() => new CyclesService());
    updateConsent.mockImplementation((profileId, purpose, payload) => transport.updateConsent(profileId, purpose, payload));
    const journal = (): HTMLElement => showJournalEntry(host, sameProfilePeriodNote);
    expect(journal().textContent).toContain('CYCLE_TRACKING.BBT_SUMMARY');
    const card = showJournalPanel(host, 'FACTORS');

    click('CYCLE_TRACKING.END_FACTOR', card);
    const factorEnd = http.expectOne(factorRequest);
    expect(factorEnd.request.body).toMatchObject({ factorId: factor.id, endDate: TODAY });
    harness.detectChanges();
    expect(button('CYCLE_TRACKING.EDIT_FACTOR', card).disabled).toBe(true);

    closeJournal();
    click('CYCLE_TRACKING.SETTINGS_TITLE', host);
    harness.detectChanges();
    const dialog = settingsDialog();
    const permission = permissionCheckbox(dialog, 'CYCLE_TRACKING.CONSENT_FERTILITY');
    expect(permission.checked).toBe(true);
    permission.click();
    harness.detectChanges();
    confirmRemovalIfRequested(dialog, harness);
    const save = button('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
    const consentRequest = {
        method: 'PUT',
        url: `${environment.apiUrls.cycles}/${initial.id}/consents/${CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS}`,
    };
    expect(save.disabled).toBe(true);
    expect(button('COMMON.CANCEL', dialog).disabled).toBe(false);
    save.click();
    http.expectNone(consentRequest);
    expect(factorEnd.cancelled).toBe(false);

    factorEnd.flush(factorSaved);
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(save.disabled).toBe(false);
    });
    expect(permission.checked).toBe(false);
    save.click();
    const revoke = await vi.waitFor(() => http.expectOne(consentRequest));
    expect(revoke.request.body).toEqual({ granted: false });
    revoke.flush(consentRevoked);
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(document.querySelector(SETTINGS_DIALOG)).toBeNull();
    });
    expect(showJournalPanel(host, 'FACTORS').textContent).toContain('CYCLE_TRACKING.FACTOR_ENDS_TODAY');
    const fertilityReadingVisible = journal().textContent.includes('CYCLE_TRACKING.BBT_SUMMARY');
    closeJournal();
    click('CYCLE_TRACKING.SETTINGS_TITLE', host);
    harness.detectChanges();
    const reopened = settingsDialog();
    expect({
        consent: permissionCheckbox(reopened, 'CYCLE_TRACKING.CONSENT_FERTILITY').checked,
        fertilityReadingVisible,
    }).toEqual({ consent: false, fertilityReadingVisible: false });
});

it('clears the episode editor when the user confirms deletion from the still-rendered row', async () => {
    const { initial, episode } = cyclePeriodAndFactorFixture();
    const profile = { ...initial, menstrualEpisodes: [episode] };
    const { harness, http } = await mountCycleMutationsOverHttpAsync(profile);
    const transport = TestBed.runInInjectionContext(() => new CyclesService());
    deleteMenstrualEpisode.mockImplementation((profileId, episodeId) => transport.deleteMenstrualEpisode(profileId, episodeId));
    const history = openRoutedEpisodeHistory(harness);
    const edit = button('CYCLE_TRACKING.EDIT_EPISODE', history);
    const remove = button('CYCLE_TRACKING.DELETE_EPISODE', history);
    const deleteRequest = episodeDeletionRequest(profile.id, episode.id);
    expect(edit.disabled).toBe(false);
    expect(remove.disabled).toBe(false);

    edit.click();
    expect(remove.isConnected).toBe(true);
    expect(remove.disabled).toBe(false);
    remove.click();
    harness.detectChanges();
    expect(history.querySelector('form')).not.toBeNull();
    expect(history.contains(remove)).toBe(false);
    http.expectNone(deleteRequest);

    const confirmation = requiredElement(document.body, CONFIRM_DIALOG);
    click('CYCLE_TRACKING.DELETE_EPISODE', confirmation);
    const pending = await vi.waitFor(() => http.expectOne(deleteRequest));
    harness.detectChanges();
    expect(button('CYCLE_TRACKING.SAVE_EPISODE', history).disabled).toBe(true);

    pending.flush({ ...profile, menstrualEpisodes: [] });
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(history.textContent).toContain('CYCLE_TRACKING.EPISODE_HISTORY_EMPTY');
        expect(history.querySelector('form')).toBeNull();
    });
});

it('keeps an episode date edit when another episode update starts before the submit button redraws', async () => {
    const editedEpisode: MenstrualEpisode = {
        id: EPISODE_ID,
        cycleProfileId: CYCLE_ID,
        startDate: calendarDate('2026-08-10'),
        endDate: calendarDate('2026-08-13'),
        status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
        excludedFromPredictions: false,
    };
    const earlierEpisode: MenstrualEpisode = {
        ...editedEpisode,
        id: entityId<'menstrual-episode'>('00000000-0000-4000-8000-000000000031'),
        startDate: calendarDate(TRACKING_START),
        endDate: calendarDate('2026-08-04'),
    };
    const profile = cycleProfile({ menstrualEpisodes: [editedEpisode, earlierEpisode] });
    const { harness, http } = await mountCycleMutationsOverHttpAsync(profile);
    const transport = TestBed.runInInjectionContext(() => new CyclesService());
    updateMenstrualEpisode.mockImplementation((profileId, episodeId, update) =>
        transport.updateMenstrualEpisode(profileId, episodeId, update),
    );
    const history = openRoutedEpisodeHistory(harness);
    click('CYCLE_TRACKING.EDIT_EPISODE', history);
    harness.detectChanges();
    click('CYCLE_TRACKING.CLEAR_EPISODE_END_DATE', history);
    harness.detectChanges();

    const form = requiredElementOfType(history, 'form', HTMLFormElement);
    const submitted = vi.fn();
    form.addEventListener('submit', submitted);
    const save = button('CYCLE_TRACKING.SAVE_EPISODE', form);
    const exclude = button('CYCLE_TRACKING.EXCLUDE_EPISODE', history);
    const editRequest = episodeUpdateRequest(profile.id, editedEpisode.id);
    expect(save.disabled).toBe(false);
    expect(exclude.disabled).toBe(false);

    exclude.click();
    const pending = http.expectOne(episodeUpdateRequest(profile.id, earlierEpisode.id));
    expect(pending.request.body).toMatchObject({ excludedFromPredictions: true });
    expect(save.isConnected).toBe(true);
    expect(save.disabled).toBe(false);
    save.click();
    expect(submitted).toHaveBeenCalledOnce();
    http.expectNone(editRequest);

    harness.detectChanges();
    expect(save.disabled).toBe(true);
    save.click();
    expect(submitted).toHaveBeenCalledOnce();
    http.expectNone(editRequest);

    const excludedEpisode = { ...earlierEpisode, excludedFromPredictions: true };
    pending.flush({ ...profile, menstrualEpisodes: [editedEpisode, excludedEpisode] });
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(save.disabled).toBe(false);
    });
    save.click();
    const edit = http.expectOne(editRequest);
    expect(edit.request.body).toEqual({ startDate: editedEpisode.startDate, endDate: null });
    edit.flush({ ...profile, menstrualEpisodes: [{ ...editedEpisode, endDate: null }, excludedEpisode] });
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(history.querySelector('form')).toBeNull();
        expect(button('CYCLE_TRACKING.INCLUDE_EPISODE', history).disabled).toBe(false);
    });
});

describe('Cycle factor and episode write admission', () => {
    it.each(['factor', 'episode'] as const)('retains the other action while %s is saving and then saves both updates', async first => {
        const { initial, factor, episode, factorRequest } = cyclePeriodAndFactorFixture();
        const profile = { ...initial, menstrualEpisodes: [episode] };
        const { harness, host, http } = await mountCycleMutationsOverHttpAsync(profile);
        const transport = TestBed.runInInjectionContext(() => new CyclesService());
        updateMenstrualEpisode.mockImplementation((profileId, episodeId, update) =>
            transport.updateMenstrualEpisode(profileId, episodeId, update),
        );
        const history = openRoutedEpisodeHistory(harness);
        const factors = showJournalPanel(host, 'FACTORS');
        click('CYCLE_TRACKING.EDIT_FACTOR', factors);
        harness.detectChanges();
        const draft = requiredElementOfType(factors, 'textarea', HTMLTextAreaElement);
        const edited = 'Keep the factor editor note';
        input(draft, edited);
        const saveFactor = button('CYCLE_TRACKING.UPDATE_FACTOR', factors);
        const excludeEpisode = button('CYCLE_TRACKING.EXCLUDE_EPISODE', history);
        const saves = {
            factor: { control: saveFactor, request: factorRequest, body: { factorId: factor.id, notes: edited } },
            episode: {
                control: excludeEpisode,
                request: episodeUpdateRequest(profile.id, episode.id),
                body: { excludedFromPredictions: true },
            },
        };
        const [firstSave, secondSave] = first === 'factor' ? [saves.factor, saves.episode] : [saves.episode, saves.factor];
        const changedFactor = { factors: [{ ...factor, notes: edited }] };
        const changedEpisode = { menstrualEpisodes: [{ ...episode, excludedFromPredictions: true }] };
        const firstResult = { ...profile, ...(first === 'factor' ? changedFactor : changedEpisode) };

        showJournalPanel(host, first === 'factor' ? 'FACTORS' : 'PERIODS');
        firstSave.control.click();
        const firstRequest = await vi.waitFor(() => http.expectOne(firstSave.request));
        expect(firstRequest.request.body).toMatchObject(firstSave.body);
        harness.detectChanges();
        showJournalPanel(host, first === 'factor' ? 'PERIODS' : 'FACTORS');
        expect(secondSave.control.disabled).toBe(true);
        secondSave.control.click();
        http.expectNone(secondSave.request);
        expect(draft.value).toBe(edited);

        firstRequest.flush(firstResult);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(secondSave.control.disabled).toBe(false);
        });
        secondSave.control.click();
        const secondRequest = await vi.waitFor(() => http.expectOne(secondSave.request));
        expect(secondRequest.request.body).toMatchObject(secondSave.body);
        secondRequest.flush({ ...profile, ...changedFactor, ...changedEpisode });

        await vi.waitFor(() => {
            harness.detectChanges();
            expect(history.textContent).toContain('CYCLE_TRACKING.EPISODE_EXCLUDED');
            expect(button('CYCLE_TRACKING.EDIT_FACTOR', factors).disabled).toBe(false);
        });
        showJournalPanel(host, 'FACTORS');
        click('CYCLE_TRACKING.EDIT_FACTOR', factors);
        harness.detectChanges();
        expect(requiredElementOfType(factors, 'textarea', HTMLTextAreaElement).value).toBe(edited);
    });
});

it('retains an ended factor when an earlier journal retry returns its old active state', async () => {
    const cycle = sameProfileOrderingFixture();
    const { factor, factorRequest } = cyclePeriodAndFactorFixture();
    const initial = { ...cycle.initial, factors: [factor] };
    const beforeEnd = { ...cycle.afterFirstClear, factors: [factor] };
    const ended = { ...beforeEnd, factors: [{ ...factor, endDate: calendarDate(TODAY) }] };
    const { harness, host, http } = await openCycleWithFailedJournalRefreshAsync({ ...cycle, initial });
    const transport = TestBed.runInInjectionContext(() => new CyclesService());
    upsertFactor.mockImplementation((profileId, payload) => transport.upsertFactor(profileId, payload));
    const factors = showJournalPanel(host, 'FACTORS');
    click('CYCLE_TRACKING.END_FACTOR', factors);
    const pendingSave = http.expectOne(factorRequest);
    expect(pendingSave.request.body).toMatchObject({ factorId: factor.id, endDate: TODAY });

    clickJournalRetry();
    const staleRead = http.expectOne(currentCycleRead);
    pendingSave.flush(ended);
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(factors.textContent).toContain('CYCLE_TRACKING.FACTOR_ENDS_TODAY');
    });

    staleRead.flush(beforeEnd);
    http.expectOne(currentCycleRead).flush(ended);
    harness.detectChanges();
    expect(factors.textContent).toContain('CYCLE_TRACKING.FACTOR_ENDS_TODAY');
    expect(showJournalPanel(host, 'DAYS').textContent).not.toContain(cycle.firstNote.notes);
});

function cyclePeriodAndFactorFixture(): {
    initial: CycleResponse;
    factor: CycleFactor;
    episode: MenstrualEpisode;
    factorRequest: { method: string; url: string };
    periodRequest: { method: string; url: string };
} {
    const cycle = sameProfileOrderingFixture();
    const factor: CycleFactor = {
        id: entityId<'cycle-factor'>('871702ce-cd0b-4877-a586-c42f6331415f'),
        cycleProfileId: cycle.initial.id,
        type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
        startDate: calendarDate(TRACKING_START),
        endDate: null,
        notes: 'Original factor note',
    };
    const profileUrl = `${environment.apiUrls.cycles}/${cycle.initial.id}`;
    return {
        initial: { ...cycle.initial, factors: [factor] },
        factor,
        episode: cycle.confirmedEpisode,
        factorRequest: { method: 'PUT', url: `${profileUrl}/factors` },
        periodRequest: { method: 'PUT', url: `${profileUrl}/period-start` },
    };
}

async function mountCycleMutationsOverHttpAsync(initial: CycleResponse, withNutritionSummary = false): Promise<CycleOrderingRoute> {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const transport = TestBed.runInInjectionContext(() => new CyclesService());
    getCurrent.mockImplementation(() => transport.getCurrent());
    confirmPeriodStart.mockImplementation((profileId, date) => transport.confirmPeriodStart(profileId, date));
    upsertFactor.mockImplementation((profileId, payload) => transport.upsertFactor(profileId, payload));
    if (withNutritionSummary) {
        getNutritionSummary.mockImplementation((from, to) => transport.getNutritionSummary(from, to));
    }
    const http = TestBed.inject(HttpTestingController);
    onTestFinished(() => {
        http.verify();
    });

    const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
    http.expectOne(currentCycleRead).flush(initial);
    harness.detectChanges();
    return { harness, host: cycleRouteHost(harness), http };
}

describe('Same-profile cycle reads after journal changes', () => {
    it('preserves the latest confirmed episode when an earlier journal clearance refresh returns', async () => {
        const cycle = sameProfileOrderingFixture();
        const route = await openCycleWithFailedJournalRefreshAsync(cycle);
        const { harness, host, http } = route;
        const olderRefresh = await clearJournalNoteOverHttpAsync(route, cycle.initial.id, cycle.secondNote);
        const previous = showJournalEntry(host, sameProfilePeriodNote);
        expect(previous.textContent).toContain('CYCLE_TRACKING.PERIOD_START_INFERRED');

        clickJournalRetry();
        const latest = http.expectOne(currentCycleRead);
        latest.flush({
            ...cycle.afterSecondClear,
            menstrualEpisodes: [cycle.confirmedEpisode],
        });
        harness.detectChanges();
        expect(showJournalEntry(host, sameProfilePeriodNote).textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');

        if (!olderRefresh.cancelled) {
            olderRefresh.flush(cycle.afterSecondClear);
        }
        harness.detectChanges();

        const current = showJournalEntry(host, sameProfilePeriodNote);
        expect(current.textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
        expect(showJournalPanel(host, 'DAYS').textContent).not.toContain(cycle.secondNote.notes);
    });

    it('keeps a confirmed episode after Retry returns a snapshot taken before its confirmation', async () => {
        const cycle = sameProfileOrderingFixture();
        const { harness, host, http } = await openCycleWithFailedJournalRefreshAsync(cycle);
        const row = showJournalEntry(host, sameProfilePeriodNote);
        expect(row.textContent).toContain('CYCLE_TRACKING.PERIOD_START_INFERRED');
        const confirm = button('CYCLE_TRACKING.CONFIRM_PERIOD_START', row);
        expect(confirm.disabled).toBe(false);
        confirm.click();
        const change = http.expectOne({ method: 'PUT', url: `${environment.apiUrls.cycles}/${cycle.initial.id}/period-start` });
        expect(change.request.body).toEqual({ date: cycle.confirmedEpisode.startDate });
        harness.detectChanges();

        clickJournalRetry();
        const olderRefresh = http.expectOne(currentCycleRead);
        harness.detectChanges();
        expect(showJournalEntry(host, sameProfilePeriodNote)).toBe(row);
        expect(button('CYCLE_TRACKING.CONFIRM_PERIOD_START', row).disabled).toBe(true);
        expect(host.querySelector('fd-page-skeleton')).toBeNull();

        const acknowledged = { ...cycle.afterFirstClear, menstrualEpisodes: [cycle.confirmedEpisode] };
        change.flush(acknowledged);

        if (!olderRefresh.cancelled) {
            olderRefresh.flush(cycle.afterFirstClear);
        }
        const followUp = http.match(currentCycleRead);
        expect(followUp.length).toBeLessThanOrEqual(1);
        for (const request of followUp) {
            request.flush(acknowledged);
        }
        harness.detectChanges();

        const current = showJournalEntry(host, sameProfilePeriodNote);
        expect(current.textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
        expect(showJournalPanel(host, 'DAYS').textContent).not.toContain(cycle.firstNote.notes);
    });
});

describe('Superseded cycle journal refreshes', () => {
    it('keeps the accepted retry and unlocks history when the older clear refresh fails', async () => {
        const cycle = sameProfileOrderingFixture();
        const route = await openCycleWithFailedJournalRefreshAsync(cycle);
        const { harness, host, http } = route;
        const lateRefresh = await clearJournalNoteOverHttpAsync(route, cycle.initial.id, cycle.secondNote);
        const attempt = retryVisibleCycleRead(route);
        attempt.flush({ ...cycle.afterSecondClear, menstrualEpisodes: [cycle.confirmedEpisode] });
        harness.detectChanges();
        const row = showJournalEntry(host, sameProfilePeriodNote);
        expect(button('CYCLE_TRACKING.EDIT_DAY', row).disabled).toBe(true);

        lateRefresh.flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service Unavailable' });
        harness.detectChanges();

        expect(row.textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
        expect(showJournalPanel(host, 'DAYS').textContent).not.toContain(cycle.secondNote.notes);
        expect(button('CYCLE_TRACKING.EDIT_DAY', row).disabled).toBe(false);
        expectNoLoadToast();
        http.expectNone(currentCycleRead);
    });

    it.each(['older snapshot', 'service unavailable'] as const)(
        'keeps the saved note and confirmed episode after a superseded save refresh returns %s',
        async outcome => {
            const cycle = sameProfileOrderingFixture();
            const route = await openCycleWithFailedJournalRefreshAsync(cycle);
            const { harness, host, http } = route;
            const preSaveRead = retryVisibleCycleRead(route);
            closeJournal();
            harness.detectChanges();
            const note = { date: calendarDate(TODAY), notes: 'A journal note saved while the retry was pending' };
            const lateRefresh = await saveJournalNoteOverHttpAsync(route, cycle.initial.id, note);
            const savedSnapshot = { ...cycle.afterFirstClear, dayNotes: [...(cycle.afterFirstClear.dayNotes ?? []), note] };

            preSaveRead.flush(cycle.afterFirstClear);
            const authoritativeRead = http.expectOne(currentCycleRead);
            authoritativeRead.flush({ ...savedSnapshot, menstrualEpisodes: [cycle.confirmedEpisode] });
            harness.detectChanges();
            const facade = harness.routeDebugElement?.injector.get(CycleTrackingFacade);
            expect(facade?.cycle()?.menstrualEpisodes).toContainEqual(cycle.confirmedEpisode);

            if (outcome === 'older snapshot') {
                lateRefresh.flush(savedSnapshot);
            } else {
                lateRefresh.flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service Unavailable' });
            }
            await waitForDialogCloseAsync(DAY_EDITOR);

            const current = showJournalEntry(host, sameProfilePeriodNote);
            expect(current.textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
            expect(showJournalEntry(host, note.notes).textContent).toContain(note.notes);
            expectNoLoadToast();
            http.expectNone(currentCycleRead);
        },
    );
});

function retryVisibleCycleRead({ http }: CycleOrderingRoute): TestRequest {
    clickJournalRetry();
    return http.expectOne(currentCycleRead);
}

async function saveJournalNoteOverHttpAsync(
    { harness, host, http }: CycleOrderingRoute,
    profileId: CycleResponse['id'],
    note: { date: CalendarDate; notes: string },
): Promise<TestRequest> {
    const log = button('CYCLE_HERO.WELLBEING', host);
    expect(log.disabled).toBe(false);
    log.click();
    harness.detectChanges();
    const editor = dayEditor();
    input(requiredElementOfType(editor, 'textarea', HTMLTextAreaElement), note.notes);
    harness.detectChanges();
    click('CYCLE_TRACKING.SAVE_DAY', editor);

    const saved = await vi.waitFor(() => http.expectOne({ method: 'PUT', url: `${environment.apiUrls.cycles}/${profileId}/days` }));
    expect(saved.request.body).toMatchObject(note);
    saved.flush({ cycleProfileId: profileId, ...note, bleedingEntries: [], symptoms: [], fertilitySignal: null } satisfies CycleLogDay);
    return vi.waitFor(() => http.expectOne(currentCycleRead));
}

function sameProfileOrderingFixture(): {
    initial: CycleResponse;
    afterFirstClear: CycleResponse;
    afterSecondClear: CycleResponse;
    firstNote: { date: CalendarDate; notes: string };
    secondNote: { date: CalendarDate; notes: string };
    confirmedEpisode: MenstrualEpisode;
} {
    const profileId = entityId<'cycle-profile'>('d2833145-1289-4b1f-8424-7818547003c7');
    const firstNote = { date: calendarDate('2026-08-13'), notes: 'Earlier journal note with a failed refresh after clearing' };
    const secondNote = { date: calendarDate('2026-08-14'), notes: 'Another journal note to clear' };
    const period = { date: calendarDate('2026-08-16'), notes: sameProfilePeriodNote };
    const inferredEpisode: MenstrualEpisode = {
        id: entityId<'menstrual-episode'>('c4c2ac24-3d2d-4a62-96df-50763ca2d41b'),
        cycleProfileId: profileId,
        startDate: period.date,
        endDate: null,
        status: MENSTRUAL_EPISODE_STATUS_INFERRED,
        excludedFromPredictions: false,
    };
    const initial = cycleProfile({
        id: profileId,
        userId: entityId<'user'>('f7c74ff2-3f8c-4c4b-b66d-65af20906eb4'),
        dayNotes: [firstNote, secondNote, period],
        menstrualEpisodes: [inferredEpisode],
        bleedingEntries: [
            {
                id: entityId<'bleeding-entry'>('9bf7c4c4-e1b3-4eab-a010-c8d37746b7d8'),
                cycleProfileId: profileId,
                date: period.date,
                type: BLEEDING_TYPE_BLEEDING,
                flow: CYCLE_FLOW_MEDIUM,
            },
        ],
    });
    return {
        initial,
        afterFirstClear: { ...initial, dayNotes: [secondNote, period] },
        afterSecondClear: { ...initial, dayNotes: [period] },
        firstNote,
        secondNote,
        confirmedEpisode: { ...inferredEpisode, status: MENSTRUAL_EPISODE_STATUS_CONFIRMED },
    };
}

type CycleOrderingRoute = { harness: RouterTestingHarness; host: HTMLElement; http: HttpTestingController };

async function openCycleWithFailedJournalRefreshAsync(cycle: ReturnType<typeof sameProfileOrderingFixture>): Promise<CycleOrderingRoute> {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const transport = TestBed.runInInjectionContext(() => new CyclesService());
    getCurrent.mockImplementation(() => transport.getCurrent());
    clearDay.mockImplementation((profileId, date) => transport.clearDay(profileId, date));
    upsertDay.mockImplementation((profileId, payload) => transport.upsertDay(profileId, payload));
    confirmPeriodStart.mockImplementation((profileId, date) => transport.confirmPeriodStart(profileId, date));
    const http = TestBed.inject(HttpTestingController);
    onTestFinished(() => {
        http.verify();
    });

    const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
    http.expectOne(currentCycleRead).flush(cycle.initial);
    harness.detectChanges();
    const host = cycleRouteHost(harness);
    const route = { harness, host, http };
    const refresh = await clearJournalNoteOverHttpAsync(route, cycle.initial.id, cycle.firstNote);
    refresh.flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service Unavailable' });
    harness.detectChanges();
    expectJournalLoadToast();
    expect(showJournalPanel(host, 'DAYS').textContent).not.toContain(cycle.firstNote.notes);
    return route;
}

async function clearJournalNoteOverHttpAsync(
    { harness, host, http }: CycleOrderingRoute,
    profileId: CycleResponse['id'],
    note: { date: CalendarDate; notes: string },
): Promise<TestRequest> {
    confirmJournalRemoval(harness, showJournalEntry(host, note.notes));
    const cleared = await vi.waitFor(() =>
        http.expectOne(request => request.method === 'DELETE' && request.url === `${environment.apiUrls.cycles}/${profileId}/days`),
    );
    expect(cleared.request.params.get('date')).toBe(note.date);
    cleared.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
    return http.expectOne(currentCycleRead);
}

describe('Cycle actions from a journal row rendered for the previous profile', () => {
    it('requires a fresh period-confirmation click after a journal retry replaces the profile', async () => {
        const action = 'CYCLE_TRACKING.CONFIRM_PERIOD_START';
        const { harness, host, http, retry, replacement, replacementEpisode, note, staleAction } =
            await openJournalReplacementAsync(action);
        const request = { method: 'PUT', url: `${environment.apiUrls.cycles}/${replacement.id}/period-start` };

        retry.flush(replacement);
        expect(staleAction).toMatchObject({ isConnected: true, disabled: false });
        staleAction.click();
        http.expectNone(request);

        harness.detectChanges();
        expect(document.querySelector(JOURNAL)).toBeNull();
        const row = showJournalEntry(host, note.notes);
        expect(row.textContent).toContain('CYCLE_TRACKING.PERIOD_START_INFERRED');
        click(action, row);
        const confirmation = http.expectOne(request);
        expect(confirmation.request.body).toEqual({ date: note.date });
        confirmation.flush({
            ...replacement,
            menstrualEpisodes: [{ ...replacementEpisode, status: MENSTRUAL_EPISODE_STATUS_CONFIRMED }],
        });

        harness.detectChanges();
        expect(showJournalEntry(host, note.notes).textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
    });

    it('does not open a clear confirmation from the previous profile after a journal retry', async () => {
        const { harness, host, http, retry, replacement, note, staleAction } =
            await openJournalReplacementAsync('CYCLE_TRACKING.CLEAR_DAY');

        retry.flush(replacement);
        expect(staleAction).toMatchObject({ isConnected: true, disabled: false });
        staleAction.click();
        harness.detectChanges();
        expect(document.querySelector(JOURNAL)).toBeNull();
        expect(document.querySelector(CONFIRM_DIALOG)).toBeNull();
        http.expectNone({ method: 'DELETE', url: `${environment.apiUrls.cycles}/${replacement.id}/days` });
        expect(showJournalEntry(host, note.notes).isConnected).toBe(true);

        const refresh = await clearJournalNoteOverHttpAsync({ harness, host, http }, replacement.id, note);
        refresh.flush({ ...replacement, dayNotes: [], menstrualEpisodes: [], bleedingEntries: [] });
        harness.detectChanges();
        expect(showJournalPanel(host, 'DAYS').textContent).not.toContain(note.notes);
    });
});

async function openJournalReplacementAsync(action: string): Promise<
    CycleOrderingRoute & {
        retry: TestRequest;
        replacement: CycleResponse;
        replacementEpisode: MenstrualEpisode;
        note: { date: CalendarDate; notes: string };
        staleAction: HTMLButtonElement;
    }
> {
    const cycle = sameProfileOrderingFixture();
    const route = await openCycleWithFailedJournalRefreshAsync(cycle);
    const id = entityId<'cycle-profile'>('c30c3e27-31da-4f5c-bd28-99e8fcaba223');
    const note = { date: cycle.confirmedEpisode.startDate, notes: 'Journal entry owned by the replacement profile' };
    const replacementEpisode: MenstrualEpisode = {
        ...cycle.confirmedEpisode,
        id: entityId<'menstrual-episode'>('6cffd951-191a-4a75-ac81-86f1a7edb647'),
        cycleProfileId: id,
        status: MENSTRUAL_EPISODE_STATUS_INFERRED,
    };
    const replacement = {
        ...cycle.initial,
        id,
        dayNotes: [note],
        menstrualEpisodes: [replacementEpisode],
        bleedingEntries: cycle.initial.bleedingEntries.map(entry => ({
            ...entry,
            id: entityId<'bleeding-entry'>('41a1ccf5-03aa-4357-9cb5-c96acaee26d1'),
            cycleProfileId: id,
        })),
    };
    const staleAction = button(action, showJournalEntry(route.host, sameProfilePeriodNote));
    expect(document.querySelector(CONFIRM_DIALOG)).toBeNull();
    clickJournalRetry();
    return { ...route, retry: route.http.expectOne(currentCycleRead), replacement, replacementEpisode, note, staleAction };
}

describe('Cycle settings duration validation', () => {
    it('announces an empty duration and only saves after correcting it', async () => {
        const averageCycleLength = 30;
        getCurrent.mockReturnValueOnce(of(cycleProfile()));
        updateSettings.mockReturnValueOnce(of(cycleProfile({ averageCycleLength })));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        click('CYCLE_TRACKING.SETTINGS_TITLE', cycleRouteHost(harness));
        harness.detectChanges();
        const dialog = settingsDialog();
        const length = settingsLength(dialog);

        input(length, '');
        harness.detectChanges();
        click('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
        await harness.fixture.whenStable();
        harness.detectChanges();

        const error = requiredElement(dialog, 'fd-ui-input [role="alert"]');
        expect(error.textContent).toContain('CYCLE_TRACKING.AVG_LENGTH_ERROR');
        expect(length.getAttribute('aria-invalid')).toBe('true');
        expect(length.getAttribute('aria-describedby')).toContain(error.id);
        expect(updateSettings).not.toHaveBeenCalled();
        expect(updateConsent).not.toHaveBeenCalled();

        input(length, String(averageCycleLength));
        harness.detectChanges();
        expect(length.getAttribute('aria-invalid')).toBeNull();
        click('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(document.querySelector(SETTINGS_DIALOG)).toBeNull();
        });
        expect(updateSettings).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, expect.objectContaining({ averageCycleLength }));
        expect(updateConsent).not.toHaveBeenCalled();
    });
});

describe('Cycle settings draft during same-profile Retry', () => {
    it('keeps unsaved settings while Retry refreshes the same profile', async () => {
        const removedDate = calendarDate('2026-08-16');
        const removedNote = 'Earlier entry to remove before refreshing settings';
        const original = cycleProfile({ dayNotes: [{ date: removedDate, notes: removedNote }] });
        const savedLength = 32;
        const draftLength = 31;
        const refreshed = { ...original, dayNotes: [], averageCycleLength: savedLength };
        const reload = new Subject<CycleResponse>();
        getCurrent.mockReturnValueOnce(of(original)).mockReturnValueOnce(of(null)).mockReturnValueOnce(reload);
        clearDay.mockReturnValueOnce(of(void 0));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = await retryAfterJournalRemovalAsync(harness, removedNote);
        expect(reload.observed).toBe(true);
        click('CYCLE_TRACKING.SETTINGS_TITLE', host);
        harness.detectChanges();
        const dialog = settingsDialog();
        input(settingsLength(dialog), String(draftLength));
        harness.detectChanges();
        expect(settingsLength(dialog).value).toBe(String(draftLength));

        reload.next(refreshed);
        reload.complete();
        await harness.fixture.whenStable();
        harness.detectChanges();

        expect(dialog.isConnected).toBe(true);
        expect(settingsLength(dialog).value).toBe(String(draftLength));
        expect(updateSettings).not.toHaveBeenCalled();
        click('COMMON.CANCEL', dialog);
        harness.detectChanges();
        click('CYCLE_TRACKING.SETTINGS_TITLE', host);
        harness.detectChanges();
        expect(settingsLength(settingsDialog()).value).toBe(String(savedLength));
    });
});

describe('Cycle settings after Retry changes profiles', () => {
    it.each(['settings', 'consent', 'failure'] as const)('does not apply a late %s result to the replacement profile', async outcome => {
        const state = await submitSettingsWhileRetryPendingAsync();
        const { harness, host, dialog, reload, settings, attempted, replacement, replacementNote, nutrition } = state;
        if (outcome === 'consent') {
            updateConsent.mockReturnValueOnce(nutrition);
            settings.next(attempted);
            settings.complete();
            await vi.waitFor(() => {
                expect(nutrition.observed).toBe(true);
                expect(updateConsent).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS, {
                    granted: true,
                });
            });
        }
        loadReplacementCycle(reload, replacement, harness);
        expectSelectedNote(host, replacementNote);
        const oldDialogClosed = !dialog.isConnected;
        const permissionsAfterReload = updateConsent.mock.calls.length;
        const readsAfterReload = getNutritionSummary.mock.calls.length;

        if (outcome === 'failure') {
            settings.error(API_ERROR);
        } else if (outcome === 'settings') {
            settings.next(attempted);
            settings.complete();
        } else {
            nutrition.next({
                ...attempted,
                consents: [...(attempted.consents ?? []), cycleConsent('nutrition', CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS)],
            });
            nutrition.complete();
        }
        const saving = harness.routeDebugElement?.injector.get(CycleTrackingFacade).isSavingSettings;
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(saving?.()).toBe(false);
        });

        expectSelectedNote(host, replacementNote);
        expect(document.body.textContent).not.toContain('CYCLE_TRACKING.SAVE_SETTINGS_FAILED');
        expect(updateConsent).toHaveBeenCalledTimes(permissionsAfterReload);
        expect(getNutritionSummary).toHaveBeenCalledTimes(readsAfterReload);
        expect(oldDialogClosed).toBe(true);
        click('CYCLE_TRACKING.SETTINGS_TITLE', host);
        harness.detectChanges();
        const currentDialog = settingsDialog();
        expect(settingsLength(currentDialog).value).toBe(String(replacement.averageCycleLength));
        expect(permissionCheckbox(currentDialog, 'CYCLE_TRACKING.CONSENT_NUTRITION').checked).toBe(false);
        expect(permissionCheckbox(currentDialog, 'CYCLE_TRACKING.CONSENT_FERTILITY').checked).toBe(false);
    });
});

it('keeps the replacement nutrition range when Retry commits just after the settings acknowledgements', async () => {
    const { harness, host, dialog, reload, settings, attempted, replacement, replacementNote } =
        await submitSettingsWhileRetryPendingAsync();
    const fertility = cycleConsent('fertility', CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS);
    const nutrition = cycleConsent('nutrition', CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS);
    const afterNutrition = { ...attempted, consents: [fertility, nutrition] };
    const afterFertility = {
        ...afterNutrition,
        consents: [{ ...fertility, isActive: false, revokedAtUtc: utcInstant(`${TODAY}T12:00:00Z`) }, nutrition],
    };
    updateConsent.mockReturnValueOnce(of(afterNutrition)).mockReturnValueOnce(of(afterFertility));
    const readsBeforeReplacement = getNutritionSummary.mock.calls.length;
    settings.next(attempted);
    settings.complete();
    expect(updateConsent.mock.calls).toEqual([
        [CYCLE_ID, CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS, { granted: true }],
        [CYCLE_ID, CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS, { granted: false }],
    ]);
    const replacementStart = calendarDate('2026-08-08');
    loadReplacementCycle(reload, { ...replacement, trackingStartDate: replacementStart }, harness);
    await waitForAsyncTasksAsync();
    harness.detectChanges();

    expect(getNutritionSummary).toHaveBeenCalledTimes(readsBeforeReplacement + 1);
    expect(getNutritionSummary).toHaveBeenLastCalledWith(replacementStart, TODAY);
    expectSelectedNote(host, replacementNote);
    expect(dialog.isConnected).toBe(false);
    click('CYCLE_TRACKING.SETTINGS_TITLE', host);
    harness.detectChanges();
    expect(settingsLength(settingsDialog()).value).toBe(String(replacement.averageCycleLength));
});

describe('Cycle settings after Retry changes profiles during a pending request', () => {
    it('opens and saves replacement settings before the previous request responds', async () => {
        const { harness, host, dialog, reload, settings, attempted, replacement, replacementNote } =
            await submitSettingsWhileRetryPendingAsync();
        const nextSave = new Subject<CycleResponse>();
        updateSettings.mockReturnValueOnce(nextSave);
        const replacementLength = 33;

        loadReplacementCycle(reload, replacement, harness);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(dialog.isConnected).toBe(false);
            expect(settings.observed).toBe(false);
        });
        await harness.fixture.whenStable();
        click('CYCLE_TRACKING.SETTINGS_TITLE', host);
        harness.detectChanges();
        const currentDialog = settingsDialog();
        const length = settingsLength(currentDialog);
        expect(length.value).toBe(String(replacement.averageCycleLength));
        expect(length.disabled).toBe(false);
        input(length, String(replacementLength));
        await harness.fixture.whenStable();
        harness.detectChanges();
        expect(button('CYCLE_TRACKING.SAVE_SETTINGS', currentDialog).disabled).toBe(false);
        click('CYCLE_TRACKING.SAVE_SETTINGS', currentDialog);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(updateSettings).toHaveBeenLastCalledWith(
                replacement.id,
                expect.objectContaining({ averageCycleLength: replacementLength }),
            );
            expect(nextSave.observed).toBe(true);
        });

        expect(settings.observed).toBe(false);
        settings.next(attempted);
        settings.complete();
        harness.detectChanges();
        expect(button('CYCLE_TRACKING.SAVE_SETTINGS', currentDialog).disabled).toBe(true);
        expectSelectedNote(host, replacementNote);
        expect(updateConsent).not.toHaveBeenCalled();

        nextSave.next({ ...replacement, averageCycleLength: replacementLength });
        nextSave.complete();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(currentDialog.isConnected).toBe(false);
        });
        click('CYCLE_TRACKING.SETTINGS_TITLE', host);
        harness.detectChanges();
        expect(settingsLength(settingsDialog()).value).toBe(String(replacementLength));
    });
});

async function submitSettingsWhileRetryPendingAsync(): Promise<{
    harness: RouterTestingHarness;
    host: HTMLElement;
    dialog: HTMLElement;
    reload: Subject<CycleResponse>;
    settings: Subject<CycleResponse>;
    attempted: CycleResponse;
    replacement: CycleResponse;
    replacementNote: string;
    nutrition: Subject<CycleResponse>;
}> {
    const date = calendarDate(TODAY);
    const removedDate = calendarDate('2026-08-16');
    const removedNote = 'Earlier entry to remove before changing settings';
    const replacementNote = 'Replacement profile journal';
    const original = cycleProfile({
        dayNotes: [{ date: removedDate, notes: removedNote }],
        consents: [cycleConsent('fertility', CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS)],
    });
    const replacement = cycleProfile({
        id: entityId<'cycle-profile'>('replacement-settings-cycle'),
        averageCycleLength: 32,
        dayNotes: [{ date, notes: replacementNote }],
    });
    const attempted = { ...original, averageCycleLength: 30, dayNotes: [] };
    const reload = new Subject<CycleResponse>();
    const settings = new Subject<CycleResponse>();
    const nutrition = new Subject<CycleResponse>();
    getCurrent.mockReturnValueOnce(of(original)).mockReturnValueOnce(of(null)).mockReturnValueOnce(reload);
    clearDay.mockReturnValueOnce(of(void 0));
    updateSettings.mockReturnValueOnce(settings);
    updateConsent.mockReturnValue(of(attempted));
    const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
    const host = await retryAfterJournalRemovalAsync(harness, removedNote);
    expect(reload.observed).toBe(true);
    click('CYCLE_TRACKING.SETTINGS_TITLE', host);
    harness.detectChanges();
    const dialog = settingsDialog();
    input(settingsLength(dialog), String(attempted.averageCycleLength));
    permissionCheckbox(dialog, 'CYCLE_TRACKING.CONSENT_NUTRITION').click();
    permissionCheckbox(dialog, 'CYCLE_TRACKING.CONSENT_FERTILITY').click();
    harness.detectChanges();
    confirmRemovalIfRequested(dialog, harness);
    click('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
    await vi.waitFor(() => {
        expect(settings.observed).toBe(true);
        expect(updateSettings).toHaveBeenCalledExactlyOnceWith(
            CYCLE_ID,
            expect.objectContaining({ averageCycleLength: attempted.averageCycleLength }),
        );
    });
    return { harness, host, dialog, reload, settings, attempted, replacement, replacementNote, nutrition };
}

function loadReplacementCycle(reload: Subject<CycleResponse>, replacement: CycleResponse, harness: RouterTestingHarness): void {
    reload.next(replacement);
    reload.complete();
    harness.detectChanges();
}

function settingsLength(dialog: HTMLElement): HTMLInputElement {
    return requiredElementOfType(dialog, 'input[aria-label="CYCLE_TRACKING.AVG_LENGTH"]', HTMLInputElement);
}

describe('Rendered Cycle Settings controls after the profile disappears', () => {
    it.each([
        { action: 'Save', label: 'CYCLE_TRACKING.SAVE_SETTINGS' },
        { action: 'Cancel', label: 'COMMON.CANCEL' },
    ])('ignores stale Cycle Settings $action before redrawing onboarding', async ({ label }) => {
        const removedNote = 'Journal entry removed before the settings refresh';
        const original = cycleProfile({ dayNotes: [{ date: calendarDate('2026-08-16'), notes: removedNote }] });
        const reload = new Subject<CycleResponse | null>();
        getCurrent.mockReturnValueOnce(of(original)).mockReturnValueOnce(of(null)).mockReturnValueOnce(reload);
        clearDay.mockReturnValueOnce(of(void 0));
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        const host = await retryAfterJournalRemovalAsync(harness, removedNote);
        expect(reload.observed).toBe(true);

        click('CYCLE_TRACKING.SETTINGS_TITLE', host);
        harness.detectChanges();
        const dialog = settingsDialog();
        input(settingsLength(dialog), String(original.averageCycleLength + 1));
        harness.detectChanges();
        const control = button(label, dialog);

        reload.next(null);
        reload.complete();
        expect(control.isConnected).toBe(true);
        expect(control.disabled).toBe(false);
        control.click();
        await harness.fixture.whenStable();
        harness.detectChanges();

        expect(updateSettings).not.toHaveBeenCalled();
        expect(updateConsent).not.toHaveBeenCalled();
        expect(dialog.isConnected).toBe(false);
        expect(host.querySelector('fd-cycle-journal-hero')).toBeNull();
        expect(requiredElement(host, '.cycle-tracking__setup-card').hidden).toBe(false);
    });
});

it('ignores a stale Log Today click when Journal Retry returns no profile', async () => {
    const removedNote = 'Earlier entry cleared before checking the journal again';
    const original = cycleProfile({ dayNotes: [{ date: calendarDate('2026-08-16'), notes: removedNote }] });
    const retry = new Subject<CycleResponse | null>();
    getCurrent.mockReturnValueOnce(of(original)).mockReturnValueOnce(of(null)).mockReturnValueOnce(retry);
    clearDay.mockReturnValueOnce(of(void 0));
    const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
    const host = await retryAfterJournalRemovalAsync(harness, removedNote);
    expect(retry.observed).toBe(true);
    const staleLog = button('CYCLE_HERO.WELLBEING', host);

    retry.next(null);
    retry.complete();
    expect(staleLog.isConnected).toBe(true);
    expect(staleLog.disabled).toBe(false);
    staleLog.click();
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(requiredElement(host, '.cycle-tracking__setup-card').hidden).toBe(false);
    expect(staleLog.isConnected).toBe(false);
    expect(host.querySelector('[data-tour-id="cycle-tracking-day-log"]')).toBeNull();
    expect(upsertDay).not.toHaveBeenCalled();

    await replaceDeletedCycleAsync(harness, cycleProfile({ id: entityId<'cycle-profile'>('cycle-created-after-stale-log-click') }));
    click('CYCLE_HERO.WELLBEING', host);
    harness.detectChanges();
    expect(host.querySelector('[data-tour-id="cycle-tracking-day-log"]')).not.toBeNull();
    expect(button('CYCLE_TRACKING.SAVE_DAY', dayEditor()).isConnected).toBe(true);
});

describe('Cycle settings after a stale same-profile read', () => {
    it('rereads the confirmed duration and retries only the permission that failed', async () => {
        const { harness, dialog, duration, freshRequested } = await prepareCycleSettingsRereadAsync(false);
        const persistedDuration = harness.routeDebugElement?.injector.get(CycleTrackingFacade).cycle()?.averageCycleLength;
        expect(settingsLength(dialog).value).toBe(String(duration));
        expect(button('CYCLE_TRACKING.SAVE_SETTINGS', dialog).disabled).toBe(false);
        click('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(document.querySelector(SETTINGS_DIALOG)).toBeNull();
        });

        expect({
            persistedDuration,
            settingsWrites: updateSettings.mock.calls.length,
            repeatedPermissions: updateConsent.mock.calls.slice(2),
            freshRequested,
            reads: getCurrent.mock.calls.length,
        }).toEqual({
            persistedDuration: duration,
            settingsWrites: 1,
            repeatedPermissions: [[CYCLE_ID, CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS, { granted: false }]],
            freshRequested: true,
            reads: 4,
        });
    });

    it('shows the remote revocation from the fresh read when reopening settings', async () => {
        const { harness, host, dialog, duration, freshRequested } = await prepareCycleSettingsRereadAsync(true);
        click('COMMON.CANCEL', dialog);
        harness.detectChanges();
        click('CYCLE_TRACKING.SETTINGS_TITLE', host);
        harness.detectChanges();
        const reopened = settingsDialog();

        expect({
            duration: settingsLength(reopened).value,
            nutritionAllowed: permissionCheckbox(reopened, 'CYCLE_TRACKING.CONSENT_NUTRITION').checked,
            freshRequested,
            reads: getCurrent.mock.calls.length,
        }).toEqual({ duration: String(duration), nutritionAllowed: false, freshRequested: true, reads: 4 });
        expect(updateSettings).toHaveBeenCalledOnce();
        expect(updateConsent).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS, { granted: false });
    });

    it('keeps the confirmed duration when the fresh read fails and allows a new Retry', async () => {
        const { harness, host, dialog, duration, freshRequested } = await prepareCycleSettingsRereadAsync(false, API_ERROR);
        expect(freshRequested).toBe(true);
        expectPageLoadToast('CYCLE_TRACKING.LOAD_FAILED');
        click('COMMON.CANCEL', dialog);
        harness.detectChanges();
        click('CYCLE_TRACKING.SETTINGS_TITLE', host);
        harness.detectChanges();
        const reopened = settingsDialog();
        expect(settingsLength(reopened).value).toBe(String(duration));

        click('COMMON.CANCEL', reopened);
        harness.detectChanges();
        const readsBeforeRetry = getCurrent.mock.calls.length;
        retryPageLoad('CYCLE_TRACKING.LOAD_FAILED');
        await harness.fixture.whenStable();
        harness.detectChanges();
        expectNoLoadToast();
        expect(getCurrent).toHaveBeenCalledTimes(readsBeforeRetry + 1);
        expect(updateSettings).toHaveBeenCalledOnce();
    });
});

type CycleSettingsRereadFixture = {
    harness: RouterTestingHarness;
    host: HTMLElement;
    dialog: HTMLElement;
    duration: number;
    freshRequested: boolean;
};

function mockSettingsReread(
    original: CycleResponse,
    older: Subject<CycleResponse>,
    fresh: Subject<CycleResponse>,
    fallback: CycleResponse,
): void {
    getCurrent
        .mockReturnValueOnce(of(original))
        .mockReturnValueOnce(of(null))
        .mockReturnValueOnce(older)
        .mockReturnValueOnce(fresh)
        .mockReturnValue(of(fallback));
}

async function prepareCycleSettingsRereadAsync(
    nutritionRevokedElsewhere: boolean,
    freshReadError?: Error,
): Promise<CycleSettingsRereadFixture> {
    const removedNote = 'Earlier journal entry to remove before settings retry';
    const tracking = cycleConsent('tracking', CYCLE_CONSENT_PURPOSE_CYCLE_TRACKING);
    const fertility = cycleConsent('fertility', CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS);
    const nutrition = cycleConsent('nutrition', CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS);
    const original = cycleProfile({
        consents: nutritionRevokedElsewhere ? [tracking, fertility, nutrition] : [tracking, fertility],
        dayNotes: [{ date: calendarDate('2026-08-16'), notes: removedNote }],
    });
    const olderSnapshot = { ...original, dayNotes: [] };
    const duration = 30;
    const updated = { ...olderSnapshot, averageCycleLength: duration };
    const withNutrition = { ...updated, consents: [tracking, fertility, nutrition] };
    const freshSnapshot = nutritionRevokedElsewhere
        ? {
              ...withNutrition,
              consents: [tracking, fertility, { ...nutrition, isActive: false, revokedAtUtc: utcInstant('2026-08-17T11:00:00Z') }],
          }
        : withNutrition;
    const completed = { ...withNutrition, consents: [tracking, { ...fertility, isActive: false }, nutrition] };
    const olderRead = new Subject<CycleResponse>();
    const freshRead = new Subject<CycleResponse>();
    const settings = new Subject<CycleResponse>();
    const permission = new Subject<CycleResponse>();
    mockSettingsReread(original, olderRead, freshRead, freshSnapshot);
    clearDay.mockReturnValueOnce(of(void 0));
    updateSettings.mockReturnValueOnce(settings).mockReturnValue(of(withNutrition));
    if (!nutritionRevokedElsewhere) {
        updateConsent.mockReturnValueOnce(of(withNutrition));
    }
    updateConsent.mockReturnValueOnce(permission).mockReturnValueOnce(of(completed));
    const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
    const host = await retryAfterJournalRemovalAsync(harness, removedNote);
    expect(olderRead.observed).toBe(true);
    click('CYCLE_TRACKING.SETTINGS_TITLE', host);
    harness.detectChanges();
    const dialog = settingsDialog();
    input(settingsLength(dialog), String(duration));
    if (!nutritionRevokedElsewhere) {
        permissionCheckbox(dialog, 'CYCLE_TRACKING.CONSENT_NUTRITION').click();
    }
    permissionCheckbox(dialog, 'CYCLE_TRACKING.CONSENT_FERTILITY').click();
    harness.detectChanges();
    confirmRemovalIfRequested(dialog, harness);
    click('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(settings.observed).toBe(true);
    });

    settings.next(updated);
    settings.complete();
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(permission.observed).toBe(true);
    });
    expect(updateSettings).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, expect.objectContaining({ averageCycleLength: duration }));
    expect(updateConsent).toHaveBeenLastCalledWith(CYCLE_ID, CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS, { granted: false });

    olderRead.next(olderSnapshot);
    olderRead.complete();
    permission.error(new HttpErrorResponse({ status: HttpStatusCode.ServiceUnavailable }));
    await waitForAsyncTasksAsync();
    harness.detectChanges();
    expect(settingsDialog()).toBe(dialog);
    expect(dialog.querySelector('fd-ui-form-error [role="alert"]')?.textContent.trim()).toBe('CYCLE_TRACKING.SAVE_SETTINGS_FAILED');
    const freshRequested = freshRead.observed;
    if (freshRequested) {
        const result = freshReadError === undefined ? of(freshSnapshot) : throwError(() => freshReadError);
        result.subscribe(freshRead);
        await harness.fixture.whenStable();
        harness.detectChanges();
    }
    return { harness, host, dialog, duration, freshRequested };
}

describe('Cycle nutrition summary recovery', () => {
    it('retries a failed nutrition summary without replacing the current cycle', async () => {
        const { harness, host, http } = await mountCycleMutationsOverHttpAsync(cycleProfile(), true);
        const summaryRequest = (request: { method: string; url: string }): boolean =>
            request.method === 'GET' && request.url === `${environment.apiUrls.cycles}/current/nutrition-summary`;
        const failed = http.expectOne(summaryRequest);
        failed.flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service Unavailable' });
        harness.detectChanges();

        const card = showJournalPanel(host, 'NUTRITION');
        expect(card.querySelector('[role="alert"]')?.textContent ?? '').toContain('CYCLE_TRACKING.NUTRITION_SUMMARY_LOAD_ERROR');
        expect(card.textContent).not.toContain('CYCLE_TRACKING.NUTRITION_SUMMARY_EMPTY');
        expect(host.querySelector('fd-cycle-journal-hero')).not.toBeNull();

        click('CYCLE_TRACKING.RETRY_LOAD', card);
        harness.detectChanges();
        const retry = http.expectOne(summaryRequest);
        expect(retry.request.params.toString()).toBe(failed.request.params.toString());
        http.expectNone(currentCycleRead);
        retry.flush(null);
        harness.detectChanges();

        expect(card.querySelector('[role="alert"]')).toBeNull();
        expect(card.textContent).toContain('CYCLE_TRACKING.NUTRITION_SUMMARY_EMPTY');
    });
});

describe('Cycle nutrition consent acknowledged by period confirmation', () => {
    it.each(['already rendered', 'still in flight'] as const)(
        'removes the summary that is %s after a same-profile confirmation',
        async phase => {
            const { initial, confirmedEpisode } = sameProfileOrderingFixture();
            const tracking = cycleConsent('tracking', CYCLE_CONSENT_PURPOSE_CYCLE_TRACKING);
            const nutrition = cycleConsent('nutrition', CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS);
            const { harness, host, http } = await mountCycleMutationsOverHttpAsync({ ...initial, consents: [tracking, nutrition] }, true);
            const summary = http.expectOne(
                request => request.method === 'GET' && request.url === `${environment.apiUrls.cycles}/current/nutrition-summary`,
            );
            const privateSummary: CycleNutritionSummary = {
                dateFrom: calendarDate(TRACKING_START),
                dateTo: calendarDate(TODAY),
                loggedCycleDays: 31,
                daysWithMeals: 4,
                bleedingDays: 2,
                averageCaloriesOnBleedingDays: 2100,
                averageCaloriesOnNonBleedingCycleDays: 1800,
                averageFiberOnBleedingDays: 18,
                averageFiberOnNonBleedingCycleDays: 28,
                averagePainImpactOnDaysWithMeals: 6,
                hasEnoughNutritionData: true,
            };
            const card = showJournalPanel(host, 'NUTRITION');
            const loggedDays = (): string | undefined => card.querySelector('.cycle-tracking__nutrition-metric strong')?.textContent.trim();
            if (phase === 'already rendered') {
                summary.flush(privateSummary);
                harness.detectChanges();
                expect(loggedDays()).toBe(String(privateSummary.loggedCycleDays));
            } else {
                expect(card.textContent).toContain('CYCLE_TRACKING.LOADING');
            }

            click('CYCLE_TRACKING.CONFIRM_PERIOD_START', showJournalEntry(host, sameProfilePeriodNote));
            const confirm = http.expectOne({ method: 'PUT', url: `${environment.apiUrls.cycles}/${initial.id}/period-start` });
            expect(confirm.request.body).toEqual({ date: confirmedEpisode.startDate });
            confirm.flush({
                ...initial,
                consents: [tracking, { ...nutrition, isActive: false, revokedAtUtc: utcInstant(`${TODAY}T12:00:00Z`) }],
                menstrualEpisodes: [confirmedEpisode],
            });
            const obsoleteReadWasCancelled = phase === 'already rendered' || summary.cancelled;
            if (!obsoleteReadWasCancelled) {
                summary.flush(privateSummary);
            }
            harness.detectChanges();

            expect(showJournalEntry(host, sameProfilePeriodNote).textContent).toContain('CYCLE_TRACKING.PERIOD_START_CONFIRMED');
            showJournalPanel(host, 'NUTRITION');
            expect(card.textContent).not.toContain('CYCLE_TRACKING.LOADING');
            expect({ obsoleteReadWasCancelled, loggedDays: loggedDays() }).toEqual({
                obsoleteReadWasCancelled: true,
                loggedDays: undefined,
            });
        },
    );
});

describe('Cycle nutrition during settings revocation', () => {
    it.each(['already rendered', 'still in flight'] as const)(
        'hides a summary that is %s when nutrition consent is revoked while fertility is still saving',
        async phase => {
            const tracking = cycleConsent('tracking', CYCLE_CONSENT_PURPOSE_CYCLE_TRACKING);
            const fertility = cycleConsent('fertility', CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS);
            const nutrition = cycleConsent('nutrition', CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS);
            const initial = cycleProfile({ consents: [tracking, fertility, nutrition] });
            const nutritionRevoked = { ...initial, consents: [tracking, fertility, { ...nutrition, isActive: false }] };
            const oldSummary = new Subject<CycleNutritionSummary>();
            const pendingFertility = new Subject<CycleResponse>();
            const previous: CycleNutritionSummary = {
                dateFrom: calendarDate(TRACKING_START),
                dateTo: calendarDate(TODAY),
                loggedCycleDays: 31,
                daysWithMeals: 4,
                bleedingDays: 2,
                averageCaloriesOnBleedingDays: 2100,
                averageCaloriesOnNonBleedingCycleDays: 1800,
                averageFiberOnBleedingDays: 18,
                averageFiberOnNonBleedingCycleDays: 28,
                averagePainImpactOnDaysWithMeals: 6,
                hasEnoughNutritionData: true,
            };
            getCurrent.mockReturnValueOnce(of(initial));
            getNutritionSummary.mockReturnValueOnce(phase === 'already rendered' ? of(previous) : oldSummary);
            updateConsent.mockReturnValueOnce(of(nutritionRevoked)).mockReturnValueOnce(pendingFertility);
            const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
            const host = cycleRouteHost(harness);
            const card = showJournalPanel(host, 'NUTRITION');
            const loggedDays = (): string | undefined => card.querySelector('.cycle-tracking__nutrition-metric strong')?.textContent.trim();
            if (phase === 'already rendered') {
                expect(loggedDays()).toBe(String(previous.loggedCycleDays));
            } else {
                expect(oldSummary.observed).toBe(true);
                expect(card.textContent).toContain('CYCLE_TRACKING.LOADING');
            }

            const facade = harness.routeDebugElement?.injector.get(CycleTrackingFacade);
            closeJournal();
            click('CYCLE_TRACKING.SETTINGS_TITLE', host);
            harness.detectChanges();
            const dialog = settingsDialog();
            permissionCheckbox(dialog, 'CYCLE_TRACKING.CONSENT_NUTRITION').click();
            permissionCheckbox(dialog, 'CYCLE_TRACKING.CONSENT_FERTILITY').click();
            harness.detectChanges();
            confirmRemovalIfRequested(dialog, harness);
            click('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
            await vi.waitFor(() => {
                harness.detectChanges();
                expect(pendingFertility.observed).toBe(true);
            });
            expect(updateConsent.mock.calls).toEqual([
                [CYCLE_ID, CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS, { granted: false }],
                [CYCLE_ID, CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS, { granted: false }],
            ]);

            const obsoleteReadWasStillObserved = oldSummary.observed;
            oldSummary.next(previous);
            oldSummary.complete();
            harness.detectChanges();
            expect(facade?.nutritionSummary()).toBeNull();
            expect(obsoleteReadWasStillObserved).toBe(false);

            pendingFertility.error(API_ERROR);
            await vi.waitFor(() => {
                harness.detectChanges();
                expect(dialog.textContent).toContain('CYCLE_TRACKING.SAVE_SETTINGS_FAILED');
            });
            expect(facade?.nutritionSummary()).toBeNull();
            click('COMMON.CANCEL', dialog);
            await harness.fixture.whenStable();
            harness.detectChanges();
            expect(showJournalPanel(host, 'NUTRITION').querySelector('.cycle-tracking__nutrition-metric')).toBeNull();
        },
    );
});

describe('Cycle settings permission recovery', () => {
    it.each(['permissions only', 'duration and permissions', 'reproductive state and permissions'] as const)(
        'retries only the failed permission after editing %s',
        verifySettingsConsentRetryAsync,
    );
});

async function verifySettingsConsentRetryAsync(
    scope: 'permissions only' | 'duration and permissions' | 'reproductive state and permissions',
): Promise<void> {
    const tracking = cycleConsent('tracking', CYCLE_CONSENT_PURPOSE_CYCLE_TRACKING);
    const fertility = cycleConsent('fertility', CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS);
    const nutrition = cycleConsent('nutrition', CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS);
    const initial = cycleProfile({ consents: [tracking, fertility] });
    const updatedLength = 30;
    const changesLength = scope === 'duration and permissions';
    const changesState = scope === 'reproductive state and permissions';
    const changesSettings = changesState || changesLength;
    const settingsSaved = {
        ...initial,
        averageCycleLength: changesLength ? updatedLength : initial.averageCycleLength,
        reproductiveState: changesState ? CYCLE_REPRODUCTIVE_STATE_POSTPARTUM : initial.reproductiveState,
        mode: changesState ? CYCLE_TRACKING_MODE_POSTPARTUM_LACTATION : initial.mode,
    };
    const partial = { ...settingsSaved, consents: [tracking, fertility, nutrition] };
    const completed = { ...settingsSaved, consents: [tracking, { ...fertility, isActive: false }, nutrition] };
    getCurrent.mockReturnValue(of(initial));
    updateSettings.mockReturnValue(throwError(() => new Error('Settings endpoint unavailable')));
    if (changesSettings) {
        updateSettings.mockReturnValueOnce(of(settingsSaved));
    }
    updateConsent
        .mockReturnValueOnce(of(partial))
        .mockReturnValueOnce(throwError(() => API_ERROR))
        .mockReturnValueOnce(of(completed));
    await renderAsync();
    getNutritionSummary.mockClear();

    click('CYCLE_TRACKING.SETTINGS_TITLE', page);
    await stabilizeAsync();
    const dialog = settingsDialog();
    await setCycleSettingsForConsentRetryAsync(dialog, settingsSaved, initial);
    const nutritionChoice = permissionCheckbox(dialog, 'CYCLE_TRACKING.CONSENT_NUTRITION');
    const fertilityChoice = permissionCheckbox(dialog, 'CYCLE_TRACKING.CONSENT_FERTILITY');
    expect(nutritionChoice.checked).toBe(false);
    expect(fertilityChoice.checked).toBe(true);
    nutritionChoice.click();
    await stabilizeAsync();
    fertilityChoice.click();
    await stabilizeAsync();
    expect(nutritionChoice.checked).toBe(true);
    expect(fertilityChoice.checked).toBe(false);
    expect(button('CYCLE_TRACKING.SAVE_SETTINGS', dialog).disabled).toBe(true);
    expect(updateConsent).not.toHaveBeenCalled();
    permissionCheckbox(dialog, 'CYCLE_TRACKING.CONFIRM_FERTILITY_REMOVAL').click();
    await stabilizeAsync();
    click('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
    const firstConsentWrites = [
        [CYCLE_ID, CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS, { granted: true }],
        [CYCLE_ID, CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS, { granted: false }],
    ];
    await vi.waitFor(() => {
        fixture.detectChanges();
        expect(updateConsent.mock.calls).toEqual(firstConsentWrites);
        expect(dialog.textContent).toContain('CYCLE_TRACKING.SAVE_SETTINGS_FAILED');
    });
    expect(nutritionChoice.checked).toBe(true);
    expect(fertilityChoice.checked).toBe(false);
    expect(getNutritionSummary).toHaveBeenCalled();
    const plannedSettingsWrites = changesSettings ? 1 : 0;
    expect(updateSettings).toHaveBeenCalledTimes(plannedSettingsWrites);

    await waitAndClickAsync('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
    await stabilizeAsync();
    await vi.waitFor(() => {
        fixture.detectChanges();
        expect(updateConsent).toHaveBeenCalledTimes(firstConsentWrites.length + 1);
    });
    await waitForDialogCloseAsync(SETTINGS_DIALOG);
    expect(updateConsent).toHaveBeenLastCalledWith(CYCLE_ID, CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS, { granted: false });
    expect(updateSettings).toHaveBeenCalledTimes(plannedSettingsWrites);
    await verifySavedSettingsAfterConsentRetryAsync(settingsSaved, changesState);
}

async function verifySavedSettingsAfterConsentRetryAsync(settingsSaved: CycleResponse, changesState: boolean): Promise<void> {
    click('CYCLE_TRACKING.SETTINGS_TITLE', page);
    await stabilizeAsync();
    const reopened = settingsDialog();
    expect(permissionCheckbox(reopened, 'CYCLE_TRACKING.CONSENT_NUTRITION').checked).toBe(true);
    expect(permissionCheckbox(reopened, 'CYCLE_TRACKING.CONSENT_FERTILITY').checked).toBe(false);
    expect(requiredElementOfType(reopened, 'input[aria-label="CYCLE_TRACKING.AVG_LENGTH"]', HTMLInputElement).value).toBe(
        String(settingsSaved.averageCycleLength),
    );
    if (changesState) {
        expect(cyclePreferenceControl(reopened, 'CYCLE_TRACKING.REPRODUCTIVE_STATE').textContent).toContain(
            'CYCLE_TRACKING.STATE_POSTPARTUM',
        );
    }
    click('COMMON.CLOSE', requiredElement(reopened, '.fd-ui-dialog__header'));
    await waitForDialogCloseAsync(SETTINGS_DIALOG);
}

async function setCycleSettingsForConsentRetryAsync(dialog: HTMLElement, draft: CycleResponse, initial: CycleResponse): Promise<void> {
    if (draft.averageCycleLength !== initial.averageCycleLength) {
        const length = requiredElementOfType(dialog, 'input[aria-label="CYCLE_TRACKING.AVG_LENGTH"]', HTMLInputElement);
        editField(length, String(draft.averageCycleLength));
        await stabilizeAsync();
    }
    if (draft.reproductiveState !== initial.reproductiveState) {
        await selectCyclePreferenceAsync(dialog, 'CYCLE_TRACKING.REPRODUCTIVE_STATE', 'CYCLE_TRACKING.STATE_POSTPARTUM');
    }
}

describe('Cycle settings validation and selections', () => {
    it.each([
        { field: 'PERIOD_LENGTH', invalid: '0', corrected: 7, expected: { averagePeriodLength: 7 } },
        { field: 'LUTEAL_LENGTH', invalid: '13.5', corrected: 15, expected: { lutealLength: 15 } },
    ])('announces the $field error and saves the corrected value', async ({ field, invalid, corrected, expected }) => {
        updateSettings.mockReturnValue(of(cycleProfile(expected)));
        await renderAsync();
        click('CYCLE_TRACKING.SETTINGS_TITLE', page);
        await stabilizeAsync();
        const dialog = settingsDialog();
        const control = requiredElementOfType(dialog, `input[aria-label="CYCLE_TRACKING.${field}"]`, HTMLInputElement);
        editField(control, invalid);
        await stabilizeAsync();
        click('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
        await stabilizeAsync();

        const alert = requiredElement(dialog, '.fd-ui-input__error[role="alert"]');
        expect(alert.textContent).toContain(`CYCLE_TRACKING.${field}_ERROR`);
        expect(control.getAttribute('aria-invalid')).toBe('true');
        expect(control.getAttribute('aria-describedby')).toContain(alert.id);
        expect(updateSettings).not.toHaveBeenCalled();

        editField(control, String(corrected));
        await stabilizeAsync();
        expect(alert.isConnected).toBe(false);
        expect(control.hasAttribute('aria-invalid')).toBe(false);
        click('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
        await waitForDialogCloseAsync(SETTINGS_DIALOG);
        expect(updateSettings).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, expect.objectContaining(expected));
    });

    it('renders and persists the chosen goal and reproductive state', async () => {
        const goal = CYCLE_TRACKING_GOAL_TRYING_TO_CONCEIVE;
        const reproductiveState = CYCLE_REPRODUCTIVE_STATE_POSTPARTUM;
        updateSettings.mockReturnValue(of(cycleProfile({ goal, reproductiveState, mode: CYCLE_TRACKING_MODE_POSTPARTUM_LACTATION })));
        await renderAsync();
        click('CYCLE_TRACKING.SETTINGS_TITLE', page);
        await stabilizeAsync();
        const dialog = settingsDialog();
        const goalOption = 'CYCLE_TRACKING.GOAL_TRYING_TO_CONCEIVE';
        const reproductiveStateOption = 'CYCLE_TRACKING.STATE_POSTPARTUM';
        await selectCyclePreferenceAsync(dialog, 'CYCLE_TRACKING.GOAL', goalOption);
        await selectCyclePreferenceAsync(dialog, 'CYCLE_TRACKING.REPRODUCTIVE_STATE', reproductiveStateOption);
        click('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
        await waitForDialogCloseAsync(SETTINGS_DIALOG);
        expect(updateSettings).toHaveBeenCalledExactlyOnceWith(
            CYCLE_ID,
            expect.objectContaining({ mode: CYCLE_TRACKING_MODE_PERIOD_TRACKING, goal, reproductiveState }),
        );
        expect(updateConsent).not.toHaveBeenCalled();

        click('CYCLE_TRACKING.SETTINGS_TITLE', page);
        await stabilizeAsync();
        const reopened = settingsDialog();
        expect(cyclePreferenceControl(reopened, 'CYCLE_TRACKING.GOAL').textContent).toContain(goalOption);
        expect(cyclePreferenceControl(reopened, 'CYCLE_TRACKING.REPRODUCTIVE_STATE').textContent).toContain(reproductiveStateOption);
    });
});

describe('Cycle settings request ownership', () => {
    it('locks the dialog during the first consent update and drops the second update when leaving the page', async () => {
        const pendingConsent = new Subject<CycleResponse>();
        const grant = cycleConsent('consented-later', CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS);
        updateSettings.mockReturnValue(of(cycleProfile()));
        updateConsent.mockReturnValue(pendingConsent);
        const harness = await RouterTestingHarness.create(CYCLE_ROUTE);
        click('CYCLE_TRACKING.SETTINGS_TITLE', cycleRouteHost(harness));
        harness.detectChanges();
        const dialog = settingsDialog();
        permissionCheckbox(dialog, 'CYCLE_TRACKING.CONSENT_NUTRITION').click();
        permissionCheckbox(dialog, 'CYCLE_TRACKING.CONSENT_FERTILITY').click();
        harness.detectChanges();
        confirmRemovalIfRequested(dialog, harness);
        click('CYCLE_TRACKING.SAVE_SETTINGS', dialog);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(pendingConsent.observed).toBe(true);
            expect(dialog.querySelector('form')?.getAttribute('aria-busy')).toBe('true');
        });
        expect(updateConsent).toHaveBeenCalledExactlyOnceWith(CYCLE_ID, CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS, { granted: true });
        expect(button('COMMON.CANCEL', dialog).disabled).toBe(true);
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- CDK Dialog uses keyCode to handle Escape.
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
        harness.detectChanges();
        expect(dialog.isConnected).toBe(true);

        await harness.navigateByUrl(OTHER_ROUTE, CycleOtherRouteComponent);
        expect(cycleRouteHost(harness).textContent).toContain('Another page');
        expect(dialog.isConnected).toBe(false);
        expect(pendingConsent.observed).toBe(false);
        pendingConsent.next(cycleProfile({ consents: [grant] }));
        pendingConsent.complete();
        harness.detectChanges();
        expect(updateConsent).toHaveBeenCalledTimes(1);
    });
});

describe('Cycle settings draft registration', () => {
    it('blocks WebMCP navigation with edited settings and closes a clean dialog before navigation', async () => {
        const screens = new WebmcpScreenRegistry<DevelopmentScreen>();
        TestBed.configureTestingModule({ providers: [{ provide: DEVELOPMENT_SCREENS, useValue: screens }] });
        await renderAsync();
        expect(screens.current()?.kind).toBe('cycle-tracking');

        click('CYCLE_TRACKING.SETTINGS_TITLE', page);
        await stabilizeAsync();
        const dialog = settingsDialog();
        expect(screens.current()?.kind).toBe('cycle-settings');
        input(requiredElementOfType(dialog, 'input[type="number"]', HTMLInputElement), '32');
        await stabilizeAsync();
        expect(() => {
            screens.prepareNavigation(true);
        }).toThrow('Unsaved draft exists.');
        expect(dialog.isConnected).toBe(true);

        click('COMMON.CANCEL', dialog);
        await waitForDialogCloseAsync(SETTINGS_DIALOG);
        click('CYCLE_TRACKING.SETTINGS_TITLE', page);
        await stabilizeAsync();
        screens.prepareNavigation(true);
        await waitForDialogCloseAsync(SETTINGS_DIALOG);
        expect(screens.current()?.kind).toBe('cycle-tracking');
        expect(updateSettings).not.toHaveBeenCalled();
        expect(updateConsent).not.toHaveBeenCalled();
    });

    it('declines the settings action when the profile does not exist and detaches with the page', async () => {
        getCurrent.mockReturnValue(of(null));
        const { attach, detach } = registerCycleScreen();
        await renderAsync();
        const screen = attachedCycleScreen(attach);

        expect(screen.read()).toEqual({ loading: false, error: null, hasCycle: false, settingsOpen: false, settings: null });
        expect(() => {
            screen.openDraft();
        }).toThrow('An idle existing cycle is required to open its settings.');
        expect(document.querySelector(SETTINGS_DIALOG)).toBeNull();
        fixture.destroy();
        expect(detach).toHaveBeenCalledOnce();
    });

    it('reports a native settings edit as dirty until the draft is cancelled', async () => {
        const { attach } = registerCycleScreen();
        await renderAsync();
        const screen = attachedCycleScreen(attach);
        expect(screen.read()).toMatchObject({ hasCycle: true, settingsOpen: false, settings: { averageCycleLength: 28 } });
        expect(screen.isDirty()).toBe(false);

        screen.openDraft();
        await stabilizeAsync();
        expect(screen.read()).toMatchObject({ settingsOpen: true });
        const dialog = settingsDialog();
        input(requiredElementOfType(dialog, 'input[type="number"]', HTMLInputElement), '32');
        await stabilizeAsync();
        expect(screen.isDirty()).toBe(true);

        click('COMMON.CANCEL', dialog);
        await waitForDialogCloseAsync(SETTINGS_DIALOG);
        expect(screen.isDirty()).toBe(false);
        expect(screen.read()).toMatchObject({ settingsOpen: false });
    });
});

function cycleEpisodeRange(locale: string, start: string, end: string): string {
    const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    return `${format.format(new Date(`${start}T00:00:00Z`))} — ${format.format(new Date(`${end}T00:00:00Z`))}`;
}

function cycleConsent(id: string, purpose: CycleConsentPurpose): CycleConsent {
    return { id: entityId<'cycle-consent'>(id), purpose, isActive: true, grantedAtUtc: utcInstant('2026-08-01T10:00:00Z') };
}

function cyclePreferenceControl(dialog: HTMLElement, label: string): HTMLButtonElement {
    const control = Array.from(dialog.querySelectorAll<HTMLElement>('fd-ui-select')).find(
        item => item.querySelector('.fd-ui-select__label-text')?.textContent.trim() === label,
    );
    if (control === undefined) {
        throw new Error(`Could not find the ${label} cycle preference.`);
    }
    return requiredElementOfType(control, 'button[aria-haspopup="listbox"]', HTMLButtonElement);
}

async function selectCyclePreferenceAsync(dialog: HTMLElement, label: string, option: string): Promise<void> {
    if (Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView') === undefined) {
        Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
        onTestFinished(() => {
            Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
        });
    }
    const control = cyclePreferenceControl(dialog, label);
    control.click();
    await stabilizeAsync();
    const listbox = requiredElement(document.body, '[role="listbox"]');
    click(option, listbox);
    await stabilizeAsync();
    expect(control.textContent).toContain(option);
}

function confirmRemovalIfRequested(dialog: HTMLElement, harness: RouterTestingHarness): void {
    if (dialog.textContent.includes('CYCLE_TRACKING.CONFIRM_FERTILITY_REMOVAL')) {
        permissionCheckbox(dialog, 'CYCLE_TRACKING.CONFIRM_FERTILITY_REMOVAL').click();
        harness.detectChanges();
    }
}

function permissionCheckbox(dialog: HTMLElement, label: string): HTMLInputElement {
    const control = Array.from(dialog.querySelectorAll<HTMLElement>('fd-ui-checkbox')).find(
        item => item.querySelector('.fd-ui-checkbox__label-text')?.textContent.trim() === label,
    );
    if (control === undefined) {
        throw new Error(`Could not find the ${label} preference.`);
    }
    return requiredElementOfType(control, 'input[type="checkbox"]', HTMLInputElement);
}

function registerCycleScreen(): {
    attach: ReturnType<typeof vi.fn<(screen: DevelopmentScreen) => () => void>>;
    detach: ReturnType<typeof vi.fn>;
} {
    const detach = vi.fn();
    const attach = vi.fn<(screen: DevelopmentScreen) => () => void>().mockReturnValue(detach);
    TestBed.configureTestingModule({ providers: [{ provide: DEVELOPMENT_SCREENS, useValue: { attach } }] });
    return { attach, detach };
}

function attachedCycleScreen(
    attach: ReturnType<typeof vi.fn<(screen: DevelopmentScreen) => () => void>>,
): Omit<DevelopmentScreen, 'openDraft' | 'isDirty'> & { openDraft: () => void; isDirty: () => boolean } {
    const screen = attach.mock.lastCall?.[0];
    if (screen?.openDraft === undefined || screen.isDirty === undefined) {
        throw new Error('Cycle settings draft action was not registered.');
    }
    return { ...screen, openDraft: screen.openDraft, isDirty: screen.isDirty };
}

function editField(control: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    input(control, value);
    control.dispatchEvent(new FocusEvent('blur'));
}

function expectRequiredDatePicker(host: HTMLElement): void {
    const field = requiredElementOfType(host, 'input', HTMLInputElement);
    expect(field.readOnly).toBe(true);
    expect(field.getAttribute('aria-required')).toBe('true');
    expect(host.querySelector('button:not([aria-haspopup="dialog"])')).toBeNull();
}

async function pickDateAsync(host: HTMLElement, date: string): Promise<void> {
    const trigger = requiredElementOfType(host, 'button[aria-haspopup="dialog"]', HTMLButtonElement);
    const popupId = trigger.getAttribute('aria-controls');
    if (popupId === null) {
        throw new Error('Date picker trigger has no popup');
    }
    trigger.click();
    await stabilizeAsync();
    const popup = document.getElementById(popupId);
    if (popup === null) {
        throw new Error('Date picker did not open');
    }
    const day = requiredElementOfType(popup, `[data-date="${date}"]`, HTMLButtonElement);
    expect(day.disabled).toBe(false);
    day.click();
    await stabilizeAsync();
}

async function renderAsync(): Promise<void> {
    fixture = TestBed.createComponent(CycleTrackingPageComponent);
    page = fixture.nativeElement as HTMLElement;
    await stabilizeAsync();
}

async function stabilizeAsync(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

function requiredElement(root: HTMLElement, selector: string): HTMLElement {
    return requiredElementOfType(root, selector, HTMLElement);
}

function requiredElementOfType<T extends HTMLElement>(root: HTMLElement, selector: string, type: abstract new () => T): T {
    const element = root.querySelector(selector);
    if (!(element instanceof type)) {
        throw new Error(`Could not find ${selector}.`);
    }
    return element;
}

function button(label: string, root: HTMLElement = document.body): HTMLButtonElement {
    const match = Array.from(root.querySelectorAll('button')).find(
        candidate => candidate.getAttribute('aria-label') === label || candidate.textContent.trim().endsWith(label),
    );
    if (match === undefined) {
        throw new Error(`Could not find the ${label} button.`);
    }
    return match;
}

function click(label: string, root: HTMLElement = document.body): void {
    button(label, root).click();
}

async function waitAndClickAsync(label: string, root: HTMLElement = document.body): Promise<void> {
    await vi.waitFor(() => {
        fixture.detectChanges();
        expect(button(label, root).disabled).toBe(false);
    });
    click(label, root);
}

async function waitForDialogCloseAsync(selector: string): Promise<void> {
    await vi.waitFor(() => {
        fixture.detectChanges();
        expect(document.querySelector(selector)).toBeNull();
    });
}

function input(control: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    control.value = value;
    control.dispatchEvent(new Event('input', { bubbles: true }));
}

function cycleProfile(overrides: Partial<CycleResponse> = {}): CycleResponse {
    return {
        id: CYCLE_ID,
        userId: entityId<'user'>('user-1'),
        mode: CYCLE_TRACKING_MODE_PERIOD_TRACKING,
        goal: CYCLE_TRACKING_GOAL_PERIOD_AWARENESS,
        reproductiveState: CYCLE_REPRODUCTIVE_STATE_CYCLING,
        hideFromDashboard: false,
        confidence: 1,
        trackingStartDate: calendarDate(TRACKING_START),
        averageCycleLength: 28,
        averagePeriodLength: 5,
        lutealLength: 14,
        isRegular: true,
        isOnboardingComplete: true,
        showFertilityEstimates: false,
        discreetNotifications: true,
        bleedingEntries: [],
        symptoms: [],
        factors: [],
        fertilitySignals: [],
        menstrualEpisodes: [],
        predictions: null,
        ...overrides,
    };
}

function activePageLoadToasts(): FdUiToastInstance[] {
    return TestBed.inject(FdUiToastService)
        .toasts()
        .filter(toast => !toast.leaving && toast.action === RETRY_LOAD);
}

function expectPageLoadToast(message: string): FdUiToastInstance {
    const toasts = activePageLoadToasts();
    expect(toasts).toHaveLength(1);
    const toast = requiredItem(toasts, 0);
    expect(toast).toMatchObject({ message, appearance: 'negative' });
    return toast;
}

function retryPageLoad(message: string): void {
    const toast = expectPageLoadToast(message);
    TestBed.inject(FdUiToastService).triggerAction(toast.id);
    TestBed.tick();
}

function expectJournalLoadToast(): HTMLElement {
    const toast = requiredElement(document.body, JOURNAL_LOAD_TOAST);
    expect(toast.getAttribute('role')).toBe('alert');
    expect(toast.textContent).toContain('CYCLE_TRACKING.DAY_CLEARED_REFRESH_FAILED');
    expect(activePageLoadToasts()).toHaveLength(0);
    return toast;
}

function clickJournalRetry(): void {
    const retry = button(RETRY_LOAD, expectJournalLoadToast());
    expect(retry.disabled).toBe(false);
    retry.click();
    TestBed.tick();
}

function expectNoLoadToast(): void {
    expect(activePageLoadToasts()).toHaveLength(0);
    expect(document.querySelector(JOURNAL_LOAD_TOAST)).toBeNull();
}
