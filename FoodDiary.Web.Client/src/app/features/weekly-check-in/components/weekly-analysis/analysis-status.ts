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
    unavailable: 'REFRESH',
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
    private readonly empty = computed(() => {
        const status = this.status();
        return (status === 'missing' || status === 'insufficient') && this.vm.active()?.trial !== true && this.vm.daysLogged() === 0;
    });
    protected readonly title = computed(() => `${KEY}STATUS.${this.empty() ? 'empty' : this.status()}`);
    protected readonly body = computed(() => `${KEY}HELP.${this.empty() ? 'empty' : this.status()}`);
    protected readonly action = computed(() => {
        const status = this.status();
        if (status === 'current') {
            return this.vm.previousReady() ? 'PREVIOUS' : 'LAST_WEEK';
        }
        return ACTION[status];
    });
    protected readonly progress = computed(() => {
        const count = this.vm.daysLogged();
        return count !== undefined &&
            count > 0 &&
            count < MINIMUM_DAYS &&
            this.status() === 'insufficient' &&
            this.vm.active()?.trial !== true
            ? { count }
            : null;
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
