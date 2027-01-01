import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { FdUiCardLoading } from 'fd-ui-kit';

import { MeasurementHistoryOverviewComponent } from '../../../../components/shared/measurement-history-overview/measurement-history-overview';
import type { BmiViewModel } from '../../lib/weight-history.types';

@Component({
    selector: 'fd-weight-history-overview-card',
    imports: [MeasurementHistoryOverviewComponent],
    templateUrl: './weight-history-overview-card.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeightHistoryOverviewCardComponent {
    public readonly loading = input<FdUiCardLoading>('idle');
    public readonly currentWeight = input.required<number | null>();
    public readonly currentWeightDate = input.required<string | null>();
    public readonly desiredWeightKg = input.required<number | null>();
    public readonly startWeightKg = input.required<number | null>();
    public readonly heightCm = input.required<number | null>();
    public readonly bmi = input.required<BmiViewModel | null>();
    public readonly configureGoal = output();
}
