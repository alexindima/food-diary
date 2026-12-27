import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { WeeklyCheckInSdk } from '../../../shared/api/sdk/generated/api/weekly-check-in.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import type { CalendarDate } from '../../../shared/models/semantics/date-value';
import type { AnalysisHistory, AnalysisReport, WeeklyAnalysisId } from '../models/weekly-analysis.data';
import { analysisHistoryFromSdk, analysisReportFromSdk } from './weekly-analysis.mapper';

@Service()
export class WeeklyAnalysisService {
    private readonly sdk = createSdkConnection(WeeklyCheckInSdk, environment.apiUrls.weeklyCheckIn, inject(HttpClient));
    public history(weekStart: CalendarDate, before?: CalendarDate): Observable<AnalysisHistory> {
        return this.sdk.client.getWeeklyAnalyses({ version: this.sdk.version, weekStart, before }).pipe(map(analysisHistoryFromSdk));
    }
    public report(reportId: WeeklyAnalysisId): Observable<AnalysisReport> {
        return this.sdk.client.getWeeklyAnalysis({ version: this.sdk.version, reportId }).pipe(map(analysisReportFromSdk));
    }
    public remove(reportId: WeeklyAnalysisId): Observable<unknown> {
        return this.sdk.client.deleteWeeklyAnalysis({ version: this.sdk.version, reportId });
    }
    public markViewed(reportId: WeeklyAnalysisId): Observable<unknown> {
        return this.sdk.client.markWeeklyAnalysisViewed({ version: this.sdk.version, reportId });
    }
}
