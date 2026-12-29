import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit';

import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';

const KEY = 'WEEKLY_CHECK_IN.ANALYSIS.';
const MINIMUM_DAYS = 4;
const ACTION = {
    error: 'RETRY',
    pending: 'REFRESH',
    processing: 'REFRESH',
    scheduled: 'REFRESH',
    unavailable: 'HISTORY',
    premium_required: 'PREMIUM',
    consent_required: 'CONSENT',
    input_changed: 'HISTORY',
    link: 'HISTORY',
    missing: 'HISTORY',
    disabled: 'HISTORY',
    insufficient: 'HISTORY',
    trial: 'HISTORY',
} as const;
@Component({
    selector: 'fd-analysis-status',
    imports: [TranslatePipe, FdUiButtonComponent],
    templateUrl: './analysis-status.html',
    styleUrl: './analysis-status.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisStatusComponent {
    private readonly router = inject(Router);
    protected readonly vm = inject(WeeklyAnalysisFacade);
    public readonly chooseWeek = output<CalendarDate>();
    private readonly fallback = computed(() => {
        if (!this.vm.past()) {
            return 'current';
        }
        if (this.vm.scheduled()) {
            return 'scheduled';
        }
        const availability = this.vm.data()?.availability;
        return availability !== undefined && availability !== 'available' ? availability : 'missing';
    });
    protected readonly status = computed(() => {
        if (this.vm.linkProblem()) {
            return this.vm.retryLink() ? 'error' : 'link';
        }
        if (this.vm.history.error() !== undefined || this.vm.details.error() !== undefined) {
            return 'error';
        }
        const period = this.vm.active();
        if (period !== undefined && period !== null && period.id !== this.vm.erased()) {
            return period.status === 'ready' ? 'unavailable' : period.status;
        }
        return this.fallback();
    });
    private readonly logged = computed(() => {
        const period = this.vm.active();
        return period?.loggedDays ?? (period?.trial === true ? undefined : this.vm.daysLogged());
    });
    private readonly empty = computed(() => (this.status() === 'missing' || this.status() === 'insufficient') && this.logged() === 0);
    protected readonly title = computed(() => `${KEY}STATUS.${this.empty() ? 'empty' : this.status()}`);
    protected readonly body = computed(() => {
        if (this.empty()) {
            return `${KEY}HELP.empty`;
        }
        if (this.status() === 'unavailable' && this.vm.active()?.failureReason === 'input_limit') {
            return `${KEY}HELP.input_limit`;
        }
        return `${KEY}HELP.${this.status()}`;
    });
    protected readonly action = computed(() => {
        const status = this.status();
        if (status === 'current') {
            return this.vm.previousReady() ? 'PREVIOUS' : 'LAST_WEEK';
        }
        return ACTION[status];
    });
    protected readonly daySteps = Array.from({ length: MINIMUM_DAYS }, (_, index) => index);
    protected readonly progress = computed(() => {
        const status = this.status();
        const current = status === 'current' && this.vm.data()?.availability === 'available';
        const count = this.logged();
        if (count === undefined || (!current && status !== 'insufficient' && status !== 'missing')) {
            return null;
        }
        return count < MINIMUM_DAYS ? { count, total: MINIMUM_DAYS } : null;
    });
    protected readonly comparison = computed(() => {
        const count = this.logged();
        const compared = this.vm.active()?.comparableDays;
        if (count === undefined || compared === undefined || compared === null) {
            return null;
        }
        return count >= MINIMUM_DAYS && this.status() === 'insufficient' ? { count, compared } : null;
    });

    protected continueReview(): void {
        switch (this.action()) {
            case 'REFRESH':
            case 'RETRY': {
                this.vm.refresh();
                break;
            }
            case 'PREMIUM': {
                void this.router.navigateByUrl('/premium');
                break;
            }
            case 'CONSENT': {
                void this.router.navigateByUrl('/privacy-settings');
                break;
            }
            case 'PREVIOUS':
            case 'LAST_WEEK': {
                this.chooseWeek.emit(this.vm.lookup());
                break;
            }
            case 'HISTORY': {
                this.vm.openHistory();
                break;
            }
        }
    }
}
