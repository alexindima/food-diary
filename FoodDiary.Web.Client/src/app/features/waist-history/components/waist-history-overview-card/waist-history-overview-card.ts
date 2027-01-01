import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { FdUiCardLoading } from 'fd-ui-kit';

import { MeasurementHistoryOverviewComponent } from '../../../../components/shared/measurement-history-overview/measurement-history-overview';
import type { WhtViewModel } from '../../lib/waist-history.types';

@Component({
    selector: 'fd-waist-history-overview-card',
    imports: [MeasurementHistoryOverviewComponent],
    templateUrl: './waist-history-overview-card.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WaistHistoryOverviewCardComponent {
    public readonly loading = input<FdUiCardLoading>('idle');
    public readonly currentWaist = input.required<number | null>();
    public readonly currentWaistDate = input.required<string | null>();
    public readonly desiredWaistCm = input.required<number | null>();
    public readonly startWaistCm = input.required<number | null>();
    public readonly heightCm = input.required<number | null>();
    public readonly wht = input.required<WhtViewModel | null>();
    public readonly configureGoal = output();
}
