import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import type { TdeeInsight } from '../../../../../shared/models/tdee-insight.data';

@Component({
    selector: 'fd-tdee-insight-card-details',
    imports: [DecimalPipe, TranslatePipe],
    templateUrl: './tdee-insight-card-details.html',
    styleUrl: './tdee-insight-card-details.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'fd-stack' },
})
export class TdeeInsightCardDetailsComponent {
    protected readonly measurements = inject(MeasurementSystemService);

    protected readonly locale = injectCurrentLanguage();
    public readonly insight = input.required<TdeeInsight>();
    public readonly weightTrendKgPerWeek = input.required<number | null>();
    protected readonly displayTrend = computed(() => {
        const trend = this.weightTrendKgPerWeek();
        return trend === null ? null : this.measurements.displayWeight(trend);
    });
}
