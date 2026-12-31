import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { SKIP_GLOBAL_LOADING } from '../../../constants/global-loading-context.tokens';
import { WeeklyCheckInSdk } from '../../../shared/api/sdk/generated/api/weekly-check-in.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { formatDateInputValue } from '../../../shared/lib/local-date.utils';

const DAYS_PER_WEEK = 7;
const MONDAY_OFFSET = DAYS_PER_WEEK - 1;

export type TrialProgress = {
    state: 'collecting' | 'consent' | 'disabled' | 'unknown';
    days: number | null;
};

@Service()
export class PremiumTrialProgressService {
    private readonly sdk = createSdkConnection(WeeklyCheckInSdk, environment.apiUrls.weeklyCheckIn, inject(HttpClient));

    public read(): Observable<TrialProgress> {
        // The history endpoint requires a Monday. Its trial count spans the whole trial, including a week boundary.
        const monday = new Date();
        monday.setDate(monday.getDate() - ((monday.getDay() + MONDAY_OFFSET) % DAYS_PER_WEEK));
        return this.sdk.client
            .getWeeklyAnalyses({ version: this.sdk.version, weekStart: formatDateInputValue(monday) }, 'body', false, {
                context: new HttpContext().set(SKIP_GLOBAL_LOADING, true),
                transferCache: false,
            })
            .pipe(
                map(({ availability, trialLoggedDays }): TrialProgress => {
                    if (availability === 'disabled') {
                        return { state: 'disabled', days: null };
                    }
                    if (availability !== 'trial' && availability !== 'consent_required') {
                        return { state: 'unknown', days: null };
                    }
                    const days =
                        typeof trialLoggedDays === 'number' && Number.isInteger(trialLoggedDays) && trialLoggedDays >= 0
                            ? trialLoggedDays
                            : null;
                    return { state: availability === 'trial' ? 'collecting' : 'consent', days };
                }),
            );
    }
}
