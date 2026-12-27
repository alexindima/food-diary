import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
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
    api: {
        history: Mock<() => Observable<AnalysisHistory>>;
        report: Mock<() => Observable<AnalysisReport>>;
        markViewed: Mock<() => Observable<undefined>>;
    };
} {
    const api = { history: vi.fn(() => of(history)), report: vi.fn(() => of(report)), markViewed: vi.fn(() => of(undefined)) };
    const week = signal(calendarDate(period.localStart));
    TestBed.configureTestingModule({
        imports: [WeeklyAnalysisComponent],
        providers: [
            provideTranslateTesting(),
            WeeklyAnalysisFacade,
            { provide: WeeklyCheckInFacade, useValue: { selectedWeekStartIso: week, isSelectedWeekPast: signal(true) } },
            { provide: WeeklyAnalysisService, useValue: api },
        ],
    });
    const fixture = TestBed.createComponent(WeeklyAnalysisComponent);
    const host: unknown = fixture.nativeElement;
    if (!(host instanceof HTMLElement)) {
        throw new Error('Expected a rendered weekly analysis component');
    }
    return { fixture, api, host, week };
}
describe('Weekly analysis', () => {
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
    it.each(['insufficient', 'processing', 'pending', 'unavailable'])('reads only metadata for %s', async status => {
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
