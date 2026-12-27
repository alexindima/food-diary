import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, type ParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { type CalendarDate, calendarDate } from '../../../../shared/models/semantics/date-value';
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
function setup(history: AnalysisHistory = analysisHistoryFromSdk({ selected: period, weeks: [period] })): {
    fixture: ComponentFixture<WeeklyAnalysisComponent>;
    host: HTMLElement;
    week: WritableSignal<CalendarDate>;
    route: BehaviorSubject<ParamMap>;
    selectedWeek: WritableSignal<Date>;
    past: WritableSignal<boolean>;
    api: {
        history: Mock<() => Observable<AnalysisHistory>>;
        report: Mock<() => Observable<AnalysisReport>>;
        remove: Mock<() => Observable<undefined>>;
        markViewed: Mock<() => Observable<undefined>>;
    };
} {
    const api = {
        remove: vi.fn(() => of(undefined)),
        history: vi.fn(() => of(history)),
        report: vi.fn(() => of(report)),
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
            WeeklyAnalysisFacade,
            { provide: ActivatedRoute, useValue: { queryParamMap: route } },
            { provide: WeeklyCheckInFacade, useValue: { selectedWeek, selectedWeekStartIso: week, isSelectedWeekPast: past } },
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
        expect(host.textContent).not.toContain('UNAVAILABLE_LINK');
    });

    it('never substitutes another ready report for a deleted, foreign or malformed ID', async () => {
        const { api, host, fixture, route } = setup();
        route.next(convertToParamMap({ analysisId: id }));
        api.report.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 404 })));
        await fixture.whenStable();
        expect(host.textContent).toContain('UNAVAILABLE_LINK');
        route.next(convertToParamMap({ analysisId: '../another' }));
        await fixture.whenStable();
        expect(api.report).toHaveBeenCalledTimes(1);
        expect(host.querySelector('footer')).toBeNull();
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
            expect(host.querySelector('footer')).not.toBeNull();
            return throwError(() => new Error('view receipt failed'));
        });
        await fixture.whenStable();
        expect(host.textContent).toContain('<strong>First</strong>');
        expect(host.textContent).toContain('ANALYSIS.CHANGED');
        expect(host.textContent).toContain('Pear');
        expect(host.textContent).toContain('One focus');
        expect(host.textContent).not.toContain('ANALYSIS.STRENGTHS');
        expect(host.textContent).toContain('ANALYSIS.METRICS.kcal');
        expect(api.markViewed).toHaveBeenCalledWith(period.id);
    });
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
        expect(host.querySelector('footer')).toBeNull();
        expect(api.markViewed).not.toHaveBeenCalled();
    });
    it('removes a rendered report while the next week is still loading', async () => {
        const { fixture, host, api, week } = setup();
        await fixture.whenStable();
        expect(host.querySelector('footer')).not.toBeNull();
        const delayed = new Subject<AnalysisHistory>();
        api.history.mockReturnValueOnce(delayed);
        week.set(calendarDate('2026-03-09'));
        fixture.detectChanges();
        expect(host.querySelector('footer')).toBeNull();
        delayed.next(analysisHistoryFromSdk({ weeks: [] }));
        delayed.complete();
        await fixture.whenStable();
        expect(host.textContent).not.toContain('One focus');
    });
    it('opens a linked trial exactly once and keeps the viewed record readable', async () => {
        const trial = { ...period, trial: true, viewed: true };
        const { fixture, host, api } = setup(analysisHistoryFromSdk({ selected: trial, trial, trialLoggedDays: 8, weeks: [] }));
        api.report.mockReturnValueOnce(of(analysisReportFromSdk({ ...report, period: trial })));
        await fixture.whenStable();
        expect(api.report).toHaveBeenCalledTimes(1);
        expect(host.querySelectorAll('footer')).toHaveLength(1);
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
    it.each(['insufficient', 'processing', 'pending', 'input_changed', 'unavailable'])('reads only metadata for %s', async status => {
        const { fixture, host, api } = setup(analysisHistoryFromSdk({ selected: { ...period, status }, weeks: [] }));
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
        host.querySelector<HTMLButtonElement>('article button')?.click();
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
    it('returns to the week picker from trial details', async () => {
        const { fixture } = setup();
        const vm = TestBed.inject(WeeklyAnalysisFacade);
        const selected = vi.fn();
        fixture.componentInstance.chooseWeek.subscribe(selected);
        await fixture.whenStable();
        vm.toggleTrial();
        expect(vm.trialOpen()).toBe(true);
        fixture.componentInstance['select'](calendarDate(period.localStart));
        expect(vm.trialOpen()).toBe(false);
        expect(selected).toHaveBeenCalledExactlyOnceWith(period.localStart);
    });
    it('keeps the selected week for an invalid report date and clears the deep link on trial switch', async () => {
        const { fixture, route, api, selectedWeek } = setup();
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        route.next(convertToParamMap({ analysisId: linkedId }));
        api.report.mockReturnValueOnce(of(analysisReportFromSdk({ ...report, period: { ...period, id: linkedId, localStart: 'bad' } })));
        const original = selectedWeek();
        await fixture.whenStable();
        const vm = TestBed.inject(WeeklyAnalysisFacade);
        expect(selectedWeek()).toBe(original);
        vm.toggleTrial();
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
            .mockReturnValueOnce(of(analysisReportFromSdk({ ...report, period: { ...period, id: linkedId }, focus: null, summary: null })));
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
        expect(navigate).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { analysisId: null } }));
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
            const view = TestBed.createComponent(AnalysisReportComponent);
            view.componentInstance['download']();
            expect(create).not.toHaveBeenCalled();
            await fixture.whenStable();
            view.componentInstance['download']();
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
