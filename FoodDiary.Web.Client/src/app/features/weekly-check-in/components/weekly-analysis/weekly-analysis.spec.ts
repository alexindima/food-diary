import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, type ParamMap, provideRouter, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { type CalendarDate, calendarDate } from '../../../../shared/models/semantics/date-value';
import { ASSISTANT_AVAILABLE } from '../../../nutrition-assistant/contracts/assistant-availability';
import { analysisHistoryFromSdk, analysisReportFromSdk } from '../../api/weekly-analysis.mapper';
import { WeeklyAnalysisService } from '../../api/weekly-analysis.service';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
import { WeeklyCheckInFacade } from '../../lib/weekly-check-in.facade';
import type { AnalysisHistory, AnalysisReport } from '../../models/weekly-analysis.data';
import { AnalysisReportComponent } from './analysis-report';
import { AnalysisTrialComponent } from './analysis-trial';
import { WeeklyAnalysisComponent } from './weekly-analysis';

const period = {
    id: 'first',
    status: 'ready',
    startUtc: '2026-03-16T10:00:00Z',
    endUtc: '2026-03-23T10:00:00Z',
    localStart: '2026-03-16',
    localEnd: '2026-03-23',
    timeZoneId: 'UTC',
    trial: false,
    viewed: false,
};
const report = analysisReportFromSdk({
    period,
    loggedDays: 5,
    comparableDays: 3,
    diaryChanged: true,
    limited: false,
    summary: '<strong>First</strong>',
    focus: { title: 'One focus' },
    strengths: [],
    observations: [],
    recommendations: [{ title: 'Try', suggestedFoods: ['Pear'] }],
    comparisons: [{ metric: 'kcal', recorded: 1500, goal: 1700, days: 3 }],
});
const HALF_COMPLETE = 50;
const RECENT_WEEKS = 5;
function clickButton(host: ParentNode, selector: string): void {
    const button = host.querySelector(selector);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Button not found: ${selector}`);
    }
    button.click();
}

function setup(
    history: AnalysisHistory = analysisHistoryFromSdk({ selected: period, weeks: [period] }),
    assistantAvailable = false,
): {
    fixture: ComponentFixture<WeeklyAnalysisComponent>;
    host: HTMLElement;
    week: WritableSignal<CalendarDate>;
    route: BehaviorSubject<ParamMap>;
    selectedWeek: WritableSignal<Date>;
    past: WritableSignal<boolean>;
    api: {
        history: Mock<() => Observable<AnalysisHistory>>;
        report: Mock<(id: string) => Observable<AnalysisReport>>;
        remove: Mock<() => Observable<undefined>>;
        markViewed: Mock<() => Observable<undefined>>;
    };
} {
    const api = {
        remove: vi.fn(() => of(undefined)),
        history: vi.fn(() => of(history)),
        report: vi.fn<(id: string) => Observable<AnalysisReport>>(() => of(report)),
        markViewed: vi.fn(() => of(undefined)),
    };
    const past = signal(true);
    const week = signal(calendarDate(period.localStart));
    const selectedWeek = signal(new Date('2026-03-23T00:00:00'));
    const route = new BehaviorSubject(convertToParamMap({}));
    TestBed.configureTestingModule({
        imports: [WeeklyAnalysisComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            { provide: AuthService, useValue: { isPremium: signal(false) } },
            { provide: ASSISTANT_AVAILABLE, useValue: signal(assistantAvailable) },
            WeeklyAnalysisFacade,
            { provide: ActivatedRoute, useValue: { queryParamMap: route } },
            {
                provide: WeeklyCheckInFacade,
                useValue: {
                    selectedWeek,
                    selectedWeekStartIso: week,
                    isSelectedWeekPast: past,
                    currentWeekStart: signal(new Date('2026-03-23T00:00:00')),
                    thisWeek: signal({ daysLogged: 2 }),
                },
            },
            { provide: WeeklyAnalysisService, useValue: api },
        ],
    });
    const fixture = TestBed.createComponent(WeeklyAnalysisComponent);
    const host: unknown = fixture.nativeElement;
    if (!(host instanceof HTMLElement)) {
        throw new Error('Expected a rendered weekly analysis component');
    }
    return { fixture, api, host, week, route, selectedWeek, past };
}
describe('Weekly report links', () => {
    const id = '00000000-0000-4000-8000-000000000721';
    it.each([true, false])('uses the exact linked report outside the history page, trial=%s', async trial => {
        const { api, host, fixture, route, selectedWeek } = setup(analysisHistoryFromSdk({ weeks: [] }));
        route.next(convertToParamMap({ analysisId: id }));
        api.report.mockReturnValueOnce(of(analysisReportFromSdk({ ...report, period: { ...period, id, trial } })));
        await fixture.whenStable();
        expect(api.report).toHaveBeenCalledExactlyOnceWith(id);
        expect(api.markViewed).toHaveBeenCalledExactlyOnceWith(id);
        expect(host.textContent).toContain('One focus');
        expect(selectedWeek()).toEqual(new Date(trial ? '2026-03-23T00:00:00' : '2026-03-16T00:00:00'));
    });
    it('offers a retry for a temporary link failure', async () => {
        const { api, host, fixture, route } = setup();
        route.next(convertToParamMap({ analysisId: id }));
        api.report.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 503 })));
        await fixture.whenStable();
        expect(host.textContent).toContain('RETRY');
        expect(host.textContent).not.toContain('STATUS.link');
    });

    it('never substitutes another ready report for a deleted, foreign or malformed ID', async () => {
        const { api, host, fixture, route } = setup();
        route.next(convertToParamMap({ analysisId: id }));
        api.report.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 404 })));
        await fixture.whenStable();
        expect(host.textContent).toContain('STATUS.link');
        route.next(convertToParamMap({ analysisId: '../another' }));
        await fixture.whenStable();
        expect(api.report).toHaveBeenCalledTimes(1);
        expect(host.querySelector('.insight__read')).toBeNull();
        expect(api.markViewed).not.toHaveBeenCalled();
    });
    it('ignores the old ID when another notification opens on the same route', async () => {
        const { fixture, api, route, host } = setup();
        const pending = new Subject<AnalysisReport>();
        api.report.mockReturnValueOnce(pending);
        route.next(convertToParamMap({ analysisId: id }));
        fixture.detectChanges();
        await vi.waitFor(() => {
            expect(api.report).toHaveBeenCalledWith(id);
        });
        const next = '00000000-0000-4000-8000-000000000722';
        api.report.mockReturnValueOnce(of(analysisReportFromSdk({ ...report, summary: 'Later', period: { ...period, id: next } })));
        route.next(convertToParamMap({ analysisId: next }));
        fixture.detectChanges();
        pending.next(analysisReportFromSdk({ ...report, period: { ...period, id } }));
        pending.complete();
        await fixture.whenStable();
        expect(host.textContent).toContain('Later');
        expect(api.markViewed).toHaveBeenCalledExactlyOnceWith(next);
    });
});
function renderedElement(parent: ParentNode, selector: string): HTMLElement {
    const element = parent.querySelector(selector);
    if (!(element instanceof HTMLElement)) {
        throw new Error(`Missing ${selector}`);
    }
    return element;
}

describe('Weekly report preview', () => {
    it.each([
        { enabled: true, changed: false, expected: '/nutrition-assistant?report=first' },
        { enabled: false, changed: false, expected: null },
        { enabled: true, changed: true, expected: null },
    ])('links to chat only for an available, unchanged report ($enabled, $changed)', async ({ enabled, changed, expected }) => {
        const { api, fixture, host } = setup(undefined, enabled);
        api.report.mockReturnValue(of({ ...report, diaryChanged: changed }));
        await fixture.whenStable();
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        const reader = renderedElement(document, 'fd-analysis-report');
        expect(reader.querySelector('.assistant-link')?.getAttribute('href') ?? null).toBe(expected);
    });

    it('shows one complete sentence, keeping decimal values intact and the full summary in the reader', async () => {
        const { api, fixture, host } = setup();
        const first = 'Your average was 12.5 g per meal.';
        const summary = `${first} Lunch contributed the most.`;
        api.report.mockReturnValue(of({ ...report, summary }));
        await fixture.whenStable();
        expect(renderedElement(host, '.insight__summary').textContent.trim()).toBe(first);
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        expect(renderedElement(document, 'fd-analysis-report .summary').textContent).toContain(summary);
    });

    it('uses a complete observation when no summary exists and keeps logged foods out of suggested additions', async () => {
        const { api, fixture, host } = setup();
        const first = 'В дневнике есть записи за шесть дней.';
        api.report.mockReturnValue(
            of({
                ...report,
                summary: null,
                observations: [{ title: 'Дневник', description: `${first} На прошлой неделе было четыре дня с записями.` }],
                focus: { title: 'Повторите завтрак вторника', suggestedFoods: ['Яблоко'] },
            }),
        );
        await fixture.whenStable();
        expect(renderedElement(host, '.insight__summary').textContent.trim()).toBe(first);
        expect(renderedElement(host, '.insight__idea').textContent).toContain('Повторите завтрак вторника');
        expect(host.textContent).not.toContain('Яблоко');
    });
});

describe('Weekly diet quality', () => {
    it('leads with meal ideas, distinguishes new ingredients and shows coverage and units for each nutrient', async () => {
        const { api, host, fixture } = setup();
        const translations = TestBed.inject(TranslateService);
        translations.setTranslation('en', {
            WEEKLY_CHECK_IN: { ANALYSIS: { NUTRIENTS: { DAYS: '{{count}} of {{total}} days', MG: 'mg', MCG: 'mcg' } } },
        });
        translations.use('en');
        api.report.mockReturnValue(
            of(
                analysisReportFromSdk({
                    ...report,
                    quality: {
                        ideas: [
                            {
                                title: 'Add vegetables to noodles',
                                description: 'Try these with dinner.',
                                suggestedFoods: ['Peppers', 'Broccoli'],
                            },
                        ],
                        nutrients: [
                            { metric: 'vitamin_b12_ug', days: 5, average: 1.56, reference: 2.4 },
                            { metric: 'sodium_mg', days: 4, average: 2100, reference: 2300 },
                        ],
                    },
                }),
            ),
        );
        await fixture.whenStable();
        expect(renderedElement(host, '.insight__idea').textContent).toContain('Add vegetables to noodles');
        expect(renderedElement(host, '.insight__idea').textContent).toContain('Peppers, Broccoli');
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        const reader = renderedElement(document, 'fd-analysis-report');
        const first = renderedElement(reader, 'fd-analysis-advice section');
        expect(first.dataset['kind']).toBe('QUALITY');
        expect(first.textContent).toContain('ANALYSIS.ADDITIONS');
        expect(first.textContent).toContain('Peppers, Broccoli');
        expect(first.textContent).not.toContain('ANALYSIS.FOODS');
        expect(renderedElement(reader, '[data-kind="RECOMMENDATIONS"]').textContent).toContain('ANALYSIS.FOODS');
        const b12 = renderedElement(reader, '[data-nutrient="vitamin_b12_ug"]');
        expect(b12.textContent).toContain('5 of 5 days');
        expect(b12.textContent).toMatch(/1\.56\s+mcg/u);
        expect(b12.textContent).toContain('NUTRIENTS.REFERENCE');
        const sodium = renderedElement(reader, '[data-nutrient="sodium_mg"]');
        expect(sodium.textContent).toContain('4 of 5 days');
        expect(sodium.textContent).toContain('NUTRIENTS.LIMIT');
        expect(sodium.textContent).toContain('mg');
    });

    it('explains missing nutrient coverage without inventing zeroes or changing legacy reviews', async () => {
        const { api, fixture, host } = setup();
        api.report.mockReturnValue(of(analysisReportFromSdk({ ...report, quality: { ideas: [], nutrients: [] } })));
        await fixture.whenStable();
        expect(host.textContent).toContain('One focus');
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        const reader = renderedElement(document, 'fd-analysis-report');
        expect(reader.textContent).toContain('NUTRIENTS.EMPTY');
        expect(reader.querySelector('[data-nutrient]')).toBeNull();
        expect(reader.querySelector('[data-kind="QUALITY"]')).toBeNull();
        api.report.mockReturnValue(of(report));
        TestBed.inject(WeeklyAnalysisFacade).refresh();
        await fixture.whenStable();
        expect(reader.querySelector('fd-analysis-nutrients section')).toBeNull();
        expect(reader.textContent).toContain('One focus');
    });
});

const sampleWeight = {
    latestValue: 74,
    latestDate: '2026-03-22',
    samples: 5,
    firstWeekStart: '2026-02-24',
    lastWeekStart: '2026-03-17',
    firstWeekAverage: 75,
    lastWeekAverage: 74.25,
    firstWeekSamples: 2,
    lastWeekSamples: 3,
    change: -0.75,
    target: 70,
};
const sampleTrend = { localStart: '2026-02-24', localEnd: '2026-03-23', weight: sampleWeight, waist: null };

describe('Weekly measurement feedback', () => {
    it.each([
        { changes: { latestDate: '2026-03-04' }, note: 'BODY_EARLIER' },
        { changes: { target: 80 }, note: 'BODY_FARTHER' },
        { changes: { target: null }, note: null },
        { changes: { lastWeekAverage: 75, change: 0 }, note: null },
    ])('uses a meaningful note only for a current, measurable change ($changes)', async ({ changes, note }) => {
        const { fixture, api, host } = setup();
        const bodyTrend = { ...sampleTrend, weight: { ...sampleWeight, ...changes } };
        api.report.mockReturnValueOnce(of(analysisReportFromSdk({ ...report, bodyTrend })));
        await fixture.whenStable();
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        const weight = renderedElement(document, '[data-measurement="WEIGHT"]');
        if (note === null) {
            expect(weight.textContent).not.toMatch(/BODY_(?:NEARER|FARTHER|EARLIER|SPARSE)/u);
        } else {
            expect(weight.textContent).toContain(note);
        }
    });

    it('omits an empty body section and suppresses dates and rows for invalid calendar values', async () => {
        expect(analysisReportFromSdk({ ...report, bodyTrend: { ...sampleTrend, weight: null } }).bodyTrend).toBeNull();
        const { fixture, api, host } = setup();
        const bodyTrend = { ...sampleTrend, localEnd: 'not-a-date' };
        api.report.mockReturnValueOnce(of(analysisReportFromSdk({ ...report, bodyTrend })));
        await fixture.whenStable();
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        const body = renderedElement(document, 'fd-analysis-body-trend');
        expect(body.querySelector('header > span')?.textContent).toBe('');
        expect(body.querySelector('[data-measurement]')).toBeNull();
    });
});

it('shows the diary meal first and compares local measurements in profile units', async () => {
    const { api, host, fixture } = setup();
    const weight = sampleWeight;
    const bodyTrend = sampleTrend;
    api.report.mockReturnValue(
        of(
            analysisReportFromSdk({
                ...report,
                diaryChanged: false,
                bodyTrend,
                strengths: [{ title: 'Daily goal' }],
                recommendations: [],
                focus: { title: 'Repeat breakfast', suggestedFoods: ['Yogurt', 'Berries'] },
            }),
        ),
    );
    await fixture.whenStable();
    clickButton(host, '.insight__read button');
    await fixture.whenStable();
    const reader = renderedElement(document, 'fd-analysis-report');
    expect(reader.querySelector('fd-analysis-advice section')?.textContent).toContain('Yogurt, Berries');
    expect(reader.querySelector('footer')?.textContent).toContain('ANALYSIS.DISCLAIMER');
    const body = renderedElement(reader, 'fd-analysis-body-trend');
    expect(body.textContent).toContain('BODY_NEARER');
    expect(body.textContent).toContain('GENERAL.UNITS.KG');
    expect(body.querySelector('[data-measurement="WAIST"]')).toBeNull();
    TestBed.inject(MeasurementSystemService).setSystem('imperial');
    await fixture.whenStable();
    expect(body.textContent).toContain('GENERAL.UNITS.LB');
    expect(body.textContent).toContain('163');
    api.report.mockReturnValue(
        of(
            analysisReportFromSdk({
                ...report,
                bodyTrend: {
                    ...bodyTrend,
                    weight: null,
                    waist: {
                        ...weight,
                        samples: 1,
                        firstWeekStart: weight.lastWeekStart,
                        firstWeekSamples: 1,
                        lastWeekSamples: 1,
                        change: null,
                        target: null,
                    },
                },
            }),
        ),
    );
    TestBed.inject(WeeklyAnalysisFacade).refresh();
    await fixture.whenStable();
    const refreshed = renderedElement(reader, 'fd-analysis-body-trend');
    expect(refreshed.textContent).toContain('BODY_SPARSE');
    expect(refreshed.textContent).toContain('GENERAL.UNITS.IN');
    expect(refreshed.querySelector('.comparison')).toBeNull();
    expect(refreshed.querySelector('[data-measurement="WEIGHT"]')).toBeNull();
    api.report.mockReturnValue(of(report));
    TestBed.inject(WeeklyAnalysisFacade).refresh();
    await fixture.whenStable();
    expect(reader.querySelector('fd-analysis-body-trend')).toBeNull();
});

describe('Weekly analysis', () => {
    it('updates a waiting review on return without changing the selected date', async () => {
        const { api, fixture, host } = setup(analysisHistoryFromSdk({ selected: { ...period, status: 'pending' }, weeks: [] }));
        await fixture.whenStable();
        expect(host.textContent).toContain('REFRESH');
        api.history.mockReturnValueOnce(of(analysisHistoryFromSdk({ selected: period, weeks: [] })));
        document.dispatchEvent(new Event('visibilitychange'));
        await fixture.whenStable();
        expect(host.textContent).toContain('One focus');
    });

    it('requires confirmation and clears the deleted report', async () => {
        const { api, fixture, host } = setup();
        await fixture.whenStable();
        const vm = TestBed.inject(WeeklyAnalysisFacade);
        vm.remove();
        expect(api.remove).not.toHaveBeenCalled();
        vm.confirming.set(true);
        api.history.mockReturnValueOnce(of(analysisHistoryFromSdk({ weeks: [] })));
        vm.remove();
        await fixture.whenStable();
        expect(api.remove).toHaveBeenCalledExactlyOnceWith(period.id);
        expect(host.textContent).not.toContain('One focus');
    });

    it('renders text, app facts, changes, only populated sections and the disclaimer before marking viewed', async () => {
        const { fixture, api, host } = setup();
        api.markViewed.mockImplementation(() => {
            expect(document.querySelector('fd-analysis-report footer')).toBeInstanceOf(HTMLElement);
            return throwError(() => new Error('view receipt failed'));
        });
        await fixture.whenStable();
        expect(host.textContent).toContain('<strong>First</strong>');
        expect(api.markViewed).not.toHaveBeenCalled();
        expect(host.textContent).not.toContain('Pear');
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        const reader = document.querySelector('fd-analysis-report');
        expect(reader?.textContent).toContain('<strong>First</strong>');
        expect(reader?.textContent).toContain('ANALYSIS.CHANGED');
        expect(reader?.textContent).toContain('Pear');
        expect(reader?.textContent).toContain('One focus');
        expect(reader?.textContent).not.toContain('ANALYSIS.STRENGTHS');
        expect(reader?.textContent).toContain('ANALYSIS.METRICS.kcal');
        expect(api.markViewed).toHaveBeenCalledWith(period.id);
    });
});
describe('Weekly analysis freshness and coverage', () => {
    it('polls a linked pending report until it becomes readable and records a single view', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        try {
            const { fixture, api, route } = setup(analysisHistoryFromSdk({ weeks: [] }));
            route.next(convertToParamMap({ analysisId: linkedId }));
            const requested = { ...period, id: linkedId };
            api.report
                .mockReturnValueOnce(of(analysisReportFromSdk({ ...report, period: { ...requested, status: 'pending' } })))
                .mockReturnValueOnce(of(analysisReportFromSdk({ ...report, period: requested })));
            await fixture.whenStable();
            expect(api.markViewed).not.toHaveBeenCalled();
            const minute = 60_000;
            vi.advanceTimersByTime(minute);
            await fixture.whenStable();
            expect(api.report).toHaveBeenCalledTimes(2);
            expect(api.report).toHaveBeenLastCalledWith(linkedId);
            expect(api.markViewed).toHaveBeenCalledExactlyOnceWith(linkedId);
        } finally {
            vi.useRealTimers();
        }
    });

    it('polls before the scheduler creates the row and stops once a report arrives', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        try {
            const { fixture, api, host } = setup(analysisHistoryFromSdk({ expectingReport: true, weeks: [] }));
            await fixture.whenStable();
            expect(host.textContent).toContain('STATUS.scheduled');
            expect(api.report).not.toHaveBeenCalled();
            api.history.mockReturnValue(of(analysisHistoryFromSdk({ selected: period, weeks: [period] })));
            const minute = 60_000;
            vi.advanceTimersByTime(minute);
            await fixture.whenStable();
            expect(host.textContent).toContain('One focus');
            vi.advanceTimersByTime(minute);
            await fixture.whenStable();
            expect(api.history).toHaveBeenCalledTimes(2);
            expect(api.report).toHaveBeenCalledOnce();
            expect(api.markViewed).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it('refreshes the same ready report on resume, including its changed and limited flags', async () => {
        const { fixture, api, host } = setup();
        api.report.mockReturnValueOnce(of({ ...report, diaryChanged: false }));
        await fixture.whenStable();
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        expect(host.textContent).not.toContain('CHANGED_SHORT');
        api.report.mockReturnValue(of({ ...report, limited: true }));
        document.dispatchEvent(new Event('visibilitychange'));
        await fixture.whenStable();
        expect(host.textContent).toContain('CHANGED_SHORT');
        expect(host.textContent).toContain('LIMITED_SHORT');
        expect(document.querySelector('fd-analysis-report article')?.textContent).toContain('ANALYSIS.CHANGED');
        expect(api.markViewed).toHaveBeenCalledOnce();
    });

    it('removes the archive content and export option when access was lost', async () => {
        const { fixture, api } = setup();
        const vm = TestBed.inject(WeeklyAnalysisFacade);
        await fixture.whenStable();
        const older = analysisReportFromSdk({ ...report, period: { ...period, id: 'archived' } });
        api.report.mockImplementation(id => of(id === older.period.id ? older : report));
        vm.browsing.set(older.period);
        await fixture.whenStable();
        expect(vm.reading()?.period.id).toBe('archived');
        api.report.mockImplementation(id =>
            id === older.period.id ? throwError(() => new HttpErrorResponse({ status: 404 })) : of(report),
        );
        document.dispatchEvent(new Event('visibilitychange'));
        await fixture.whenStable();
        expect(vm.reading()).toBeNull();
        expect(vm.readingError()).toBe(false);
        expect(vm.report()).toBe(report);
    });
});

describe('Weekly status actions', () => {
    it.each([
        ['premium_required', '/premium'],
        ['consent_required', '/privacy-settings'],
    ])('takes a reader with %s to the relevant page', async (availability, destination) => {
        const { fixture, host } = setup(analysisHistoryFromSdk({ availability, weeks: [] }));
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
        await fixture.whenStable();
        clickButton(host, 'fd-analysis-status button');
        expect(navigate).toHaveBeenCalledExactlyOnceWith(destination);
    });

    it.each([true, false])('opens the previous week when the current one is incomplete, previous report ready=%s', async ready => {
        const selected = ready ? { ...period, localStart: '2026-03-09' } : null;
        const { past, fixture, host } = setup(analysisHistoryFromSdk({ selected, weeks: [] }));
        const choose = vi.fn();
        past.set(false);
        fixture.componentInstance.chooseWeek.subscribe(choose);
        await fixture.whenStable();
        expect(host.textContent).toContain(ready ? 'ANALYSIS.PREVIOUS' : 'ANALYSIS.LAST_WEEK');
        clickButton(host, 'fd-analysis-status button');
        expect(choose).toHaveBeenCalledExactlyOnceWith('2026-03-09');
    });

    it('reloads after a pending result and never borrows another week’s report when the selected ID differs', async () => {
        const { fixture, api, host } = setup(analysisHistoryFromSdk({ selected: { ...period, status: 'pending' }, weeks: [] }));
        await fixture.whenStable();
        expect(host.textContent).toContain('ANALYSIS.REFRESH');
        expect(fixture.componentInstance['preview']()).toBeUndefined();
        api.history.mockReturnValueOnce(of(analysisHistoryFromSdk({ selected: period, weeks: [] })));
        api.report.mockReturnValueOnce(of(analysisReportFromSdk({ ...report, period: { ...period, id: 'wrong-week' } })));
        clickButton(host, 'fd-analysis-status button');
        await fixture.whenStable();
        expect(api.history).toHaveBeenCalledTimes(2);
        expect(host.textContent).toContain('STATUS.unavailable');
        expect(host.querySelector('.insight__read')).toBeNull();
        expect(api.markViewed).not.toHaveBeenCalled();
        clickButton(host, 'fd-analysis-status button');
        await fixture.whenStable();
        expect(document.querySelector('fd-analysis-history')).toBeInstanceOf(HTMLElement);
    });

    it('does not reuse diary counts for a trial with no sample counts', async () => {
        const selected = { ...period, trial: true, status: 'insufficient' };
        const { fixture, host } = setup(analysisHistoryFromSdk({ selected, weeks: [] }));
        await fixture.whenStable();
        expect(host.textContent).toContain('STATUS.insufficient');
        expect(host.querySelector('[role="progressbar"]')).toBeNull();
    });

    it('shows insufficient days before making a comparison with the previous week', async () => {
        const selected = { ...period, status: 'insufficient', loggedDays: 2, comparableDays: 2 };
        const { fixture, host } = setup(analysisHistoryFromSdk({ selected, weeks: [] }));
        await fixture.whenStable();
        expect(host.textContent).toContain('MISSING_DAYS');
        expect(host.textContent).not.toContain('MISSING_COMPARISONS');
    });
});

describe('Weekly analysis data requirements', () => {
    const oneDayShort = 3;
    it.each([0, 1, oneDayShort])('shows %i logged days from the report snapshot towards the minimum', async loggedDays => {
        const selected = { ...period, status: 'insufficient', loggedDays };
        const { fixture, host } = setup(analysisHistoryFromSdk({ selected, weeks: [] }));
        await fixture.whenStable();
        const progress = host.querySelector('fd-analysis-status [role="progressbar"]');
        expect(progress?.getAttribute('aria-valuenow')).toBe(String(loggedDays));
        expect(progress?.getAttribute('aria-valuemax')).toBe('4');
        expect(progress?.querySelectorAll('.logged')).toHaveLength(loggedDays);
    });

    it('explains the eligible sample from the snapshot even after the diary changes', async () => {
        const selected = { ...period, status: 'insufficient', loggedDays: 6, comparableDays: 2 };
        const { fixture, host } = setup(analysisHistoryFromSdk({ selected, weeks: [] }));
        await fixture.whenStable();
        expect(host.textContent).toContain('MISSING_COMPARISONS');
        expect(host.textContent).not.toContain('MISSING_DAYS');
    });

    it.each(['input_limit', 'failed'])('does not offer to refresh after a terminal %s failure', async failureReason => {
        const selected = { ...period, status: 'unavailable', failureReason };
        const { fixture, host } = setup(analysisHistoryFromSdk({ selected, weeks: [] }));
        await fixture.whenStable();
        expect(host.textContent).toContain(failureReason === 'input_limit' ? 'HELP.input_limit' : 'HELP.unavailable');
        expect(host.textContent).toContain('ANALYSIS.HISTORY');
        expect(host.textContent).not.toContain('ANALYSIS.REFRESH');
    });
});

describe('Analysis preview transitions', () => {
    it('keeps the preview skeleton until the selected report arrives', async () => {
        const { fixture, api, host } = setup();
        const pending = new Subject<AnalysisReport>();
        api.report.mockReturnValueOnce(pending);
        fixture.detectChanges();
        await vi.waitFor(() => {
            expect(api.report).toHaveBeenCalledExactlyOnceWith(period.id);
        });
        fixture.detectChanges();
        expect(host.querySelector('[aria-busy="true"] [inert] fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('fd-analysis-status')).toBeNull();
        expect(host.querySelector('.insight__read')).toBeNull();

        pending.next(report);
        pending.complete();
        await fixture.whenStable();
        expect(host.querySelector('.insight__placeholder')).toBeNull();
        expect(host.querySelector('.insight__read button')).toBeInstanceOf(HTMLButtonElement);
        expect(api.markViewed).not.toHaveBeenCalled();
    });

    it('preserves the report and focused reader button while the same week is revalidated', async () => {
        const { fixture, api, host } = setup();
        await fixture.whenStable();
        const read = host.querySelector('.insight__read button');
        if (!(read instanceof HTMLButtonElement)) {
            throw new Error('Missing report action');
        }
        read.focus();
        const request = new Subject<AnalysisReport>();
        api.report.mockReturnValueOnce(request);
        TestBed.inject(WeeklyAnalysisFacade).refresh();
        fixture.detectChanges();
        expect(host.querySelector('.insight__placeholder')).toBeNull();
        expect(host.querySelector('fd-ui-loader')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('.insight__read button')).toBe(read);
        expect(document.activeElement).toBe(read);
        request.next(report);
        request.complete();
        await fixture.whenStable();
        expect(host.querySelector('fd-ui-loader')).toBeNull();
        expect(host.querySelector('.insight__read button')).toBe(read);
        expect(document.activeElement).toBe(read);
    });
});

describe('Analysis preview changes of week', () => {
    it('drops a pending response and clears the previous period immediately', async () => {
        const { fixture, api, host, week } = setup();
        const pending = new Subject<AnalysisReport>();
        api.report.mockReturnValueOnce(pending);
        fixture.detectChanges();
        await vi.waitFor(() => {
            expect(api.report).toHaveBeenCalled();
        });
        api.history.mockReturnValue(of(analysisHistoryFromSdk({ weeks: [], selected: { ...period, id: 'second', status: 'processing' } })));
        week.set(calendarDate('2026-03-09'));
        fixture.detectChanges();
        pending.next(report);
        pending.complete();
        await fixture.whenStable();
        expect(host.textContent).toContain('STATUS.processing');
        expect(host.querySelector('.insight__read')).toBeNull();
        expect(api.markViewed).not.toHaveBeenCalled();
    });
    it('removes a rendered report while the next week is still loading', async () => {
        const { fixture, host, api, week } = setup();
        await fixture.whenStable();
        expect(host.querySelector('.insight__read')).toBeInstanceOf(HTMLElement);
        const delayed = new Subject<AnalysisHistory>();
        api.history.mockReturnValueOnce(delayed);
        week.set(calendarDate('2026-03-09'));
        fixture.detectChanges();
        expect(host.querySelector('.insight__read')).toBeNull();
        expect(host.querySelector('.insight__placeholder')).toBeInstanceOf(HTMLElement);
        delayed.next(analysisHistoryFromSdk({ weeks: [] }));
        delayed.complete();
        await fixture.whenStable();
        expect(host.querySelector('.insight__placeholder')).toBeNull();
        expect(host.querySelector('fd-analysis-status')).toBeInstanceOf(HTMLElement);
        expect(host.textContent).not.toContain('One focus');
    });
    it('opens a linked trial exactly once and keeps the viewed record readable', async () => {
        const trial = { ...period, trial: true, viewed: true };
        const { fixture, host, api } = setup(analysisHistoryFromSdk({ selected: trial, trial, trialLoggedDays: 8, weeks: [] }));
        api.report.mockReturnValueOnce(of(analysisReportFromSdk({ ...report, period: trial })));
        await fixture.whenStable();
        expect(api.report).toHaveBeenCalledTimes(1);
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        expect(document.querySelectorAll('fd-analysis-report footer')).toHaveLength(1);
        expect(api.report).toHaveBeenCalledTimes(1);
        expect(api.markViewed).not.toHaveBeenCalled();
    });
});
describe('Weekly trial and retry states', () => {
    it('counts eight local dates independently of elapsed trial time', async () => {
        const start = Date.parse(period.startUtc);
        const end = Date.parse(period.endUtc);
        const clock = vi.spyOn(Date, 'now').mockReturnValue((start + end) / 2);
        try {
            const { fixture, host, api } = setup(
                analysisHistoryFromSdk({ trial: { ...period, trial: true, status: 'pending' }, trialLoggedDays: 8, weeks: [] }),
            );
            await fixture.whenStable();
            expect(host.querySelector('progress')?.value).toBe(HALF_COMPLETE);
            expect(host.textContent).not.toContain('8 / 7');
            expect(api.report).not.toHaveBeenCalled();
        } finally {
            clock.mockRestore();
        }
    });
    it('shows progress once if a selected week points to a pending trial', async () => {
        const trial = { ...period, trial: true, status: 'pending' };
        const { fixture, host, api } = setup(analysisHistoryFromSdk({ availability: 'trial', selected: trial, trial, weeks: [] }));
        await fixture.whenStable();
        expect(host.querySelectorAll('progress')).toHaveLength(1);
        expect(host.querySelector('fd-analysis-status')).toBeNull();
        expect(api.report).not.toHaveBeenCalled();
    });
    it.each(['insufficient', 'processing', 'pending', 'input_changed', 'unavailable'])('reads only metadata for %s', async status => {
        const { fixture, host, api } = setup(analysisHistoryFromSdk({ selected: { ...period, status }, weeks: [] }));
        await fixture.whenStable();
        expect(host.textContent).toContain(`STATUS.${status}`);
        expect(api.report).not.toHaveBeenCalled();
        expect(api.markViewed).not.toHaveBeenCalled();
    });
    it.each([
        ['disabled', 'disabled'],
        ['consent_required', 'consent_required'],
        ['premium_required', 'premium_required'],
        ['trial', 'trial'],
        ['available', 'missing'],
    ])('shows an explicit state for account availability %s when there is no report', async (availability, status) => {
        const { fixture, host, api } = setup(analysisHistoryFromSdk({ availability, weeks: [] }));
        await fixture.whenStable();
        expect(host.textContent).toContain(`STATUS.${status}`);
        expect(api.report).not.toHaveBeenCalled();
        expect(api.markViewed).not.toHaveBeenCalled();
    });
    it('allows retry after a read failure without a view receipt', async () => {
        const { fixture, host, api } = setup();
        api.report.mockReturnValueOnce(throwError(() => new Error('offline')));
        await fixture.whenStable();
        expect(host.textContent).toContain('ANALYSIS.RETRY');
        expect(api.markViewed).not.toHaveBeenCalled();
        clickButton(host, 'fd-analysis-status button');
        await fixture.whenStable();
        expect(host.textContent).toContain('One focus');
    });
});

const linkedId = '00000000-0000-4000-8000-000000000722';

describe('Weekly history navigation', () => {
    it('queries the previous completed week, pages backward and resets the cursor on date change', async () => {
        const { fixture, week, api, past } = setup();
        past.set(false);
        await fixture.whenStable();
        const vm = TestBed.inject(WeeklyAnalysisFacade);
        expect(vm.previousReady()).toBe(true);
        expect(vm.lookup()).toBe('2026-03-09');
        const older = analysisHistoryFromSdk({ weeks: [] });
        api.history.mockReturnValueOnce(of(older));
        vm.before.set(calendarDate(period.localStart));
        await fixture.whenStable();
        expect(vm.page()).toBe(older);
        week.set(calendarDate('bad-date'));
        expect(vm.before()).toBeUndefined();
        expect(vm.lookup()).toBe('bad-date');
    });
    it('offers recent weeks without AI records and opens their normal summaries without acknowledging a report', async () => {
        const { fixture, api } = setup(analysisHistoryFromSdk({ weeks: [] }));
        const selected = vi.fn();
        fixture.componentInstance.chooseWeek.subscribe(selected);
        await fixture.whenStable();
        TestBed.inject(WeeklyAnalysisFacade).openHistory();
        await fixture.whenStable();
        expect(document.querySelectorAll('fd-analysis-history button')).toHaveLength(RECENT_WEEKS);
        clickButton(document, 'fd-analysis-history button');
        await fixture.whenStable();
        expect(selected).toHaveBeenCalledExactlyOnceWith('2026-03-23');
        expect(api.markViewed).not.toHaveBeenCalled();
    });
    it('keeps the selected week for an invalid report date and clears the deep link on demand', async () => {
        const { fixture, route, api, selectedWeek } = setup();
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        route.next(convertToParamMap({ analysisId: linkedId }));
        api.report.mockReturnValueOnce(of(analysisReportFromSdk({ ...report, period: { ...period, id: linkedId, localStart: 'bad' } })));
        const original = selectedWeek();
        await fixture.whenStable();
        const vm = TestBed.inject(WeeklyAnalysisFacade);
        expect(selectedWeek()).toBe(original);
        vm.clearLink();
        expect(navigate).toHaveBeenCalledWith(
            [],
            expect.objectContaining({ queryParams: { analysisId: null, weekStart: period.localStart } }),
        );
    });
    it('retries a linked report and removes the link only after a confirmed deletion', async () => {
        const { fixture, route, api } = setup();
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        route.next(convertToParamMap({ analysisId: linkedId }));
        api.report
            .mockReturnValueOnce(throwError(() => new Error('offline')))
            .mockReturnValue(of(analysisReportFromSdk({ ...report, period: { ...period, id: linkedId }, focus: null, summary: null })));
        const vm = TestBed.inject(WeeklyAnalysisFacade);
        await fixture.whenStable();
        expect(vm.sections()).toEqual([]);
        vm.refresh();
        await fixture.whenStable();
        expect(vm.ready()).toBe(true);
        expect(vm.sections().some(row => row.key === 'FOCUS')).toBe(false);
        vm.refresh();
        await fixture.whenStable();
        api.remove.mockReturnValueOnce(throwError(() => new Error('offline')));
        vm.confirming.set(true);
        vm.remove();
        expect(vm.deleteFailed()).toBe(true);
        expect(navigate).not.toHaveBeenCalled();
        vm.remove();
        expect(navigate).toHaveBeenCalledWith(
            [],
            expect.objectContaining({ queryParams: { analysisId: null, weekStart: period.localStart } }),
        );
    });
});

function selectHistoryAction(action: string): void {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('fd-analysis-history button')];
    const match = buttons.find(button => button.textContent.trim().endsWith(`ANALYSIS.${action}`));
    if (match === undefined || match.disabled) {
        throw new Error(`Expected enabled history action ${action}`);
    }
    match.click();
}

describe('Weekly report history context', () => {
    it('loads the selected week without a deep link outside the router', () => {
        const history = vi.fn(() => of(analysisHistoryFromSdk({ weeks: [] })));
        TestBed.configureTestingModule({
            providers: [
                WeeklyAnalysisFacade,
                { provide: WeeklyAnalysisService, useValue: { history } },
                {
                    provide: WeeklyCheckInFacade,
                    useValue: {
                        selectedWeekStartIso: signal(calendarDate(period.localStart)),
                        isSelectedWeekPast: signal(true),
                        currentWeekStart: signal(new Date('2026-03-23T00:00:00')),
                    },
                },
            ],
        });
        const vm = TestBed.inject(WeeklyAnalysisFacade);
        TestBed.tick();
        expect(vm.linked()).toBe(false);
        expect(vm.linkProblem()).toBe(false);
        expect(history).toHaveBeenCalledExactlyOnceWith(period.localStart);
    });

    it('does not fetch an older page when a refresh removed the cursor before the click was delivered', async () => {
        const { fixture, api } = setup(analysisHistoryFromSdk({ weeks: [], nextBefore: '2026-02-23' }));
        await fixture.whenStable();
        const vm = TestBed.inject(WeeklyAnalysisFacade);
        vm.openHistory();
        await fixture.whenStable();
        vm.history.set(analysisHistoryFromSdk({ weeks: [] }));
        selectHistoryAction('OLDER');
        await fixture.whenStable();
        expect(vm.before()).toBeUndefined();
        expect(api.history).toHaveBeenCalledOnce();
        expect(document.querySelector('fd-analysis-history')?.textContent).not.toContain('ANALYSIS.OLDER');
    });
});

describe('Weekly report history pagination', () => {
    it('retries each page in place, then returns to the original weeks without losing the selection', async () => {
        const cursor = '2026-02-23';
        const older = { ...period, id: 'old', localStart: '2026-02-16', localEnd: '2026-02-22' };
        const { fixture, api, week } = setup(analysisHistoryFromSdk({ weeks: [], nextBefore: cursor }));
        const pending = new Subject<AnalysisHistory>();
        api.history.mockReturnValueOnce(throwError(() => new Error('first page unavailable')));
        await fixture.whenStable();
        const vm = TestBed.inject(WeeklyAnalysisFacade);
        vm.openHistory();
        await fixture.whenStable();
        selectHistoryAction('RETRY');
        await fixture.whenStable();
        api.history.mockReturnValueOnce(pending);
        selectHistoryAction('OLDER');
        TestBed.tick();
        expect(document.querySelector('fd-analysis-history fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(api.history).toHaveBeenLastCalledWith(period.localStart, cursor);
        pending.error(new Error('older page unavailable'));
        await fixture.whenStable();
        api.history.mockReturnValueOnce(of(analysisHistoryFromSdk({ weeks: [older] })));
        selectHistoryAction('RETRY');
        await fixture.whenStable();
        expect(api.history).toHaveBeenLastCalledWith(period.localStart, cursor);
        expect(document.querySelectorAll('fd-analysis-history .row')).toHaveLength(1);
        selectHistoryAction('RECENT');
        await fixture.whenStable();
        expect(vm.before()).toBeUndefined();
        expect(document.querySelectorAll('fd-analysis-history .row')).toHaveLength(RECENT_WEEKS);
        expect(week()).toBe(period.localStart);
        expect(api.markViewed).not.toHaveBeenCalled();
    });

    it('opens the archive, filters unfinished reports and reopens the selected report without a second fetch', async () => {
        const pending = { ...period, status: 'pending', id: 'pending', localStart: '2026-03-09' };
        const { fixture, host, api } = setup(analysisHistoryFromSdk({ selected: period, weeks: [period, pending] }));
        await fixture.whenStable();
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        clickButton(document, 'fd-analysis-dialog .archive button');
        await fixture.whenStable();
        expect(document.querySelector('fd-analysis-report')).toBeNull();
        expect(document.querySelector('fd-analysis-dialog')?.textContent).toContain('ANALYSIS.ARCHIVE');
        expect(document.querySelectorAll('fd-analysis-history .row')).toHaveLength(1);
        clickButton(document, 'fd-analysis-history button');
        await fixture.whenStable();
        expect(document.querySelector('fd-analysis-report')?.textContent).toContain('One focus');
        expect(api.report).toHaveBeenCalledOnce();
    });
});

describe('Weekly report removal', () => {
    it('blocks refresh during confirmed deletion and closes the reader when removal completes', async () => {
        const { fixture, api, host } = setup();
        const pending = new Subject<undefined>();
        api.remove.mockReturnValueOnce(pending);
        await fixture.whenStable();
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        clickButton(document, 'fd-analysis-removal button');
        await fixture.whenStable();
        clickButton(document, 'fd-analysis-removal fd-ui-button:last-child button');
        const vm = TestBed.inject(WeeklyAnalysisFacade);
        expect(vm.deleting()).toBe(true);
        vm.refresh();
        TestBed.tick();
        expect(api.history).toHaveBeenCalledOnce();
        expect(api.report).toHaveBeenCalledOnce();
        api.history.mockReturnValueOnce(of(analysisHistoryFromSdk({ weeks: [] })));
        pending.next(undefined);
        pending.complete();
        await fixture.whenStable();
        expect(vm.erased()).toBe(period.id);
        expect(document.querySelector('fd-analysis-dialog')).toBeNull();
        expect(host.querySelector('.insight__read')).toBeNull();
    });
});

describe('Weekly report recovery in an open reader', () => {
    it('uses the first recommendation with suggested foods when the report has no focus item', async () => {
        const { fixture, api, host } = setup();
        api.report.mockReturnValueOnce(
            of({ ...report, focus: null, recommendations: [{ title: 'General habit' }, ...report.recommendations] }),
        );
        await fixture.whenStable();
        expect(host.querySelector('.insight__idea')?.textContent).toContain('Try');
        expect(host.querySelector('.insight__idea')?.textContent).not.toContain('General habit');
    });

    it.each([false, true])('retries the failing report only, browsing archive=%s', async archived => {
        const older = { ...period, id: 'other', localStart: '2026-03-09', localEnd: '2026-03-15' };
        const { fixture, host, api } = setup(analysisHistoryFromSdk({ selected: period, weeks: [period, older] }));
        await fixture.whenStable();
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        api.report.mockReturnValueOnce(throwError(() => new Error('offline')));
        if (archived) {
            clickButton(document, 'fd-analysis-history fd-ui-button:nth-child(2) button');
        } else {
            TestBed.inject(WeeklyAnalysisFacade).refresh();
        }
        await fixture.whenStable();
        expect(document.querySelector('fd-analysis-report')?.textContent).toContain('ANALYSIS.RETRY');
        expect(document.querySelector('fd-analysis-report article')).toBeNull();
        const requested = archived ? older : period;
        api.report.mockReturnValueOnce(of(analysisReportFromSdk({ ...report, period: requested, summary: 'Recovered report' })));
        clickButton(document, 'fd-analysis-report button');
        await fixture.whenStable();
        expect(api.report).toHaveBeenLastCalledWith(requested.id);
        expect(document.querySelector('fd-analysis-report')?.textContent).toContain('Recovered report');
    });

    it('reuses the existing dialog when a trial report opens and prevents printing a stale selection', async () => {
        const trial = { ...period, id: 'trial', trial: true };
        const { fixture, api, host } = setup(analysisHistoryFromSdk({ selected: period, trial, weeks: [period] }));
        const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
        try {
            await fixture.whenStable();
            clickButton(host, '.insight__read button');
            await fixture.whenStable();
            const button = renderedElement(document, 'button[aria-label="WEEKLY_CHECK_IN.ANALYSIS.PRINT"]');
            button.click();
            expect(print).toHaveBeenCalledOnce();
            api.report.mockReturnValueOnce(of(analysisReportFromSdk({ ...report, period: trial, summary: 'Trial report' })));
            clickButton(host, 'fd-analysis-trial button');
            button.click();
            await fixture.whenStable();
            expect(print).toHaveBeenCalledOnce();
            expect(document.querySelectorAll('fd-analysis-dialog')).toHaveLength(1);
            expect(document.querySelector('fd-analysis-report')?.textContent).toContain('Trial report');
        } finally {
            print.mockRestore();
        }
    });

    it('leaves an unavailable report undated and never sends its read receipt', async () => {
        const { fixture, api } = setup(analysisHistoryFromSdk({ weeks: [] }));
        await fixture.whenStable();
        const reader = TestBed.createComponent(AnalysisReportComponent);
        reader.detectChanges();
        expect(reader.componentInstance['dates']()).toBe('');
        expect((reader.nativeElement as HTMLElement).textContent).toContain('ANALYSIS.UNAVAILABLE_LINK');
        expect(api.markViewed).not.toHaveBeenCalled();
    });
});

describe('Reading other weeks', () => {
    it('keeps the main week intact while switching to another report inside the reader', async () => {
        const older = { ...period, id: 'other', localStart: '2026-03-09', localEnd: '2026-03-15' };
        const { fixture, api, host, week } = setup(analysisHistoryFromSdk({ selected: period, weeks: [period, older] }));
        await fixture.whenStable();
        clickButton(host, '.insight__read button');
        await fixture.whenStable();
        expect(api.markViewed).toHaveBeenCalledExactlyOnceWith(period.id);
        api.report.mockReturnValueOnce(of(analysisReportFromSdk({ ...report, period: older, summary: 'Earlier review' })));
        clickButton(document, 'fd-analysis-history fd-ui-button:nth-child(2) button');
        await fixture.whenStable();
        expect(document.querySelector('fd-analysis-report')?.textContent).toContain('Earlier review');
        expect(week()).toBe(period.localStart);
        expect(host.textContent).toContain('<strong>First</strong>');
        expect(api.markViewed).toHaveBeenLastCalledWith(older.id);
    });
});

describe('Report lifecycle', () => {
    it('exports only a loaded report and releases its download URL', async () => {
        const { fixture } = setup();
        const create = vi.fn(() => 'blob:local');
        const revoke = vi.fn();
        class DownloadURL extends URL {
            public static override createObjectURL = create;
            public static override revokeObjectURL = revoke;
        }
        vi.stubGlobal('URL', DownloadURL);
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
        try {
            const view = TestBed.inject(WeeklyAnalysisFacade);
            view.download();
            expect(create).not.toHaveBeenCalled();
            await fixture.whenStable();
            view.download();
            expect(click).toHaveBeenCalledOnce();
            expect(create).toHaveBeenCalledWith(expect.any(Blob));
            expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:local');
        } finally {
            vi.unstubAllGlobals();
            click.mockRestore();
        }
    });
    it('keeps the timer idle while hidden and falls back to UTC for an unavailable trial zone', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        try {
            const trial = { ...period, status: 'pending', trial: true, timeZoneId: 'Invalid/City' };
            const { fixture, api } = setup(analysisHistoryFromSdk({ trial, weeks: [] }));
            const card = TestBed.createComponent(AnalysisTrialComponent);
            expect(card.componentInstance['trialProgress']()).toBe(0);
            expect(card.componentInstance['trialEnd']()).toBe('');
            await fixture.whenStable();
            expect(card.componentInstance['trialEnd']()).toContain('UTC');
            const minute = 60_000;
            document.dispatchEvent(new Event('visibilitychange'));
            vi.advanceTimersByTime(minute);
            expect(api.history).toHaveBeenCalledOnce();
            hidden.mockReturnValue(false);
            api.history.mockReturnValue(of(analysisHistoryFromSdk({ weeks: [] })));
            vi.advanceTimersByTime(minute);
            await fixture.whenStable();
            expect(api.history).toHaveBeenCalledTimes(2);
            vi.advanceTimersByTime(minute);
            await fixture.whenStable();
            expect(api.history).toHaveBeenCalledTimes(2);
        } finally {
            hidden.mockRestore();
            vi.useRealTimers();
        }
    });
});

describe('Weekly report client', () => {
    it('uses the report id for download, read acknowledgement and removal', () => {
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
        const http = TestBed.inject(HttpTestingController);
        const api = TestBed.inject(WeeklyAnalysisService);
        const received = vi.fn();
        const id = report.period.id;
        api.report(id).subscribe(received);
        const read = http.expectOne(r => r.method === 'GET' && r.url.endsWith(`/analyses/${id}`));
        read.flush(report);
        expect(received).toHaveBeenCalledWith(report);
        api.markViewed(id).subscribe();
        http.expectOne({ method: 'PUT', url: `${read.request.url}/viewed` }).flush(null);
        api.remove(id).subscribe();
        http.expectOne({ method: 'DELETE', url: read.request.url }).flush(null);
        http.verify();
    });
});
