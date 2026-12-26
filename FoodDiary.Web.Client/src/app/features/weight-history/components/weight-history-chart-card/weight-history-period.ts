import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiDateRangeInputComponent,
    FdUiIconComponent,
    FdUiMenuComponent,
    FdUiMenuItemComponent,
    FdUiMenuTriggerDirective,
    FdUiSegmentedToggleComponent,
} from 'fd-ui-kit';

import type { WeightHistoryCustomRange, WeightHistoryRange } from '../../lib/weight-history.types';
import { WEIGHT_HISTORY_RANGE_TABS } from '../../lib/weight-history-page.config';

const PRIMARY_RANGES = 3;

@Component({
    selector: 'fd-weight-history-period',
    imports: [
        FdUiButtonComponent,
        FdUiDateRangeInputComponent,
        FdUiIconComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        FdUiSegmentedToggleComponent,
        FormField,
        TranslatePipe,
    ],
    templateUrl: './weight-history-period.html',
    styleUrl: './weight-history-period.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeightHistoryPeriodComponent {
    public readonly selectedRange = input.required<WeightHistoryRange>();
    public readonly rangeField = input.required<FieldTree<WeightHistoryCustomRange | null>>();
    public readonly rangeChange = output<string>();

    protected readonly ranges = WEIGHT_HISTORY_RANGE_TABS.slice(0, PRIMARY_RANGES);
    protected readonly moreRanges = WEIGHT_HISTORY_RANGE_TABS.slice(PRIMARY_RANGES);
    protected readonly activeExtra = computed(() => this.moreRanges.find(tab => tab.value === this.selectedRange()));
}
