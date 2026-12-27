import { HttpErrorResponse } from '@angular/common/http';
import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, type ParamMap,provideRouter } from '@angular/router';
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
            { provide: WeeklyCheckInFacade, useValue: { selectedWeek, selectedWeekStartIso: week, isSelectedWeekPast: signal(true) } },
            { provide: WeeklyAnalysisService, useValue: api },
        ],
    });
    const fixture = TestBed.createComponent(WeeklyAnalysisComponent);
    const host: unknown = fixture.nativeElement;
    if (!(host instanceof HTMLElement)) {
        throw new Error('Expected a rendered weekly analysis component');
    }
    return { fixture, api, host, week, route, selectedWeek };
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
