import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiEmptyStateComponent } from 'fd-ui-kit/empty-state/fd-ui-empty-state';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { parseCalendarDateUtc } from '../../../../shared/lib/local-date.utils';
import type { CycleDayViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';
import { CycleDayItemComponent } from './cycle-day-item';

const ISO_YEAR_MONTH_LENGTH = 7;

@Component({
    selector: 'fd-cycle-days-card',
    imports: [TranslatePipe, FdUiEmptyStateComponent, CycleDayItemComponent, FdUiFormErrorComponent, SkeletonComponent],
    templateUrl: './cycle-days-card.html',
    styleUrl: './cycle-days-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleDaysCardComponent {
    public readonly locale = input.required<string>();
    public readonly isLoading = input.required<boolean>();
    public readonly items = input.required<CycleDayViewModel[]>();
    public readonly clearingDate = input<string | null>(null);
    public readonly clearError = input<string | null>(null);
    public readonly confirmingDate = input<string | null>(null);
    public readonly isMutationPending = input(false);
    public readonly confirmationError = input<string | null>(null);
    public readonly editDay = output<string>();
    public readonly clearDay = output<string>();
    public readonly confirmPeriodStart = output<string>();
    protected readonly requestPending = computed(() => this.clearingDate() !== null || this.confirmingDate() !== null);
    protected readonly rows = computed(() => {
        const month = new Intl.DateTimeFormat(this.locale(), { year: 'numeric', month: 'long', timeZone: 'UTC' });
        const weekday = new Intl.DateTimeFormat(this.locale(), { weekday: 'short', timeZone: 'UTC' });
        let previousMonth = '';
        return this.items().map(item => {
            const date = parseCalendarDateUtc(item.date);
            const key = item.date.slice(0, ISO_YEAR_MONTH_LENGTH);
            const heading = date !== null && previousMonth !== key ? month.format(date) : null;
            previousMonth = key;
            return {
                item,
                heading,
                day: date === null ? item.dateLabel : String(date.getUTCDate()),
                weekday: date === null ? '' : weekday.format(date),
            };
        });
    });
}
