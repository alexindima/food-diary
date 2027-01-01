import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardHeaderDirective,
    FdUiCardTitleDirective,
    FdUiDateRangeInputComponent,
    FdUiIconComponent,
    FdUiMenuComponent,
    FdUiMenuItemComponent,
    FdUiMenuTriggerDirective,
    FdUiSegmentedToggleComponent,
} from 'fd-ui-kit';
import type { FdUiTab } from 'fd-ui-kit/tabs/fd-ui-tabs';

import type { HistoryCustomRange, HistoryRange } from '../../../shared/lib/history-range.utils';
import { SkeletonComponent } from '../skeleton/skeleton';

const MEASUREMENT_HISTORY_RANGE_TABS: FdUiTab[] = [
    { value: 'week', labelKey: 'MEASUREMENT_HISTORY.RANGE_WEEK' },
    { value: 'month', labelKey: 'MEASUREMENT_HISTORY.RANGE_MONTH' },
    { value: 'quarter', labelKey: 'MEASUREMENT_HISTORY.RANGE_QUARTER' },
    { value: 'halfYear', labelKey: 'MEASUREMENT_HISTORY.RANGE_HALF_YEAR' },
    { value: 'year', labelKey: 'MEASUREMENT_HISTORY.RANGE_YEAR' },
    { value: 'custom', labelKey: 'MEASUREMENT_HISTORY.RANGE_CUSTOM' },
];

const PRIMARY_RANGES = 3;

@Component({
    selector: 'fd-measurement-history-period',
    imports: [
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        FdUiButtonComponent,
        FdUiDateRangeInputComponent,
        FdUiIconComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        FdUiSegmentedToggleComponent,
        FormField,
        SkeletonComponent,
        TranslatePipe,
    ],
    templateUrl: './measurement-history-period.html',
    styleUrl: './measurement-history-period.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MeasurementHistoryPeriodComponent {
    public readonly isLoading = input(false);
    public readonly metric = input.required<'weight' | 'waist'>();
    public readonly selectedRange = input.required<HistoryRange>();
    public readonly rangeField = input.required<FieldTree<HistoryCustomRange | null>>();
    public readonly rangeChange = output<string>();

    protected readonly ranges = MEASUREMENT_HISTORY_RANGE_TABS.slice(0, PRIMARY_RANGES);
    protected readonly moreRanges = MEASUREMENT_HISTORY_RANGE_TABS.slice(PRIMARY_RANGES);
    protected readonly activeExtra = computed(() => this.moreRanges.find(tab => tab.value === this.selectedRange()));
}
