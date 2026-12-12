import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import type { TdeeInsight } from '../../../../../shared/models/tdee-insight.data';

@Component({
    selector: 'fd-tdee-insight-dialog-metrics',
    imports: [DecimalPipe, TranslatePipe],
    templateUrl: './tdee-insight-dialog-metrics.html',
    styleUrl: '../tdee-insight-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TdeeInsightDialogMetricsComponent {
    protected readonly measurements = inject(MeasurementSystemService);
    public readonly locale = input.required<string>();
    public readonly insight = input.required<TdeeInsight>();
    public readonly weightTrendKgPerWeek = input.required<number | null>();
    protected readonly displayTrend = computed(() => {
        const trend = this.weightTrendKgPerWeek();
        return trend === null ? null : this.measurements.displayWeight(trend);
    });
}
