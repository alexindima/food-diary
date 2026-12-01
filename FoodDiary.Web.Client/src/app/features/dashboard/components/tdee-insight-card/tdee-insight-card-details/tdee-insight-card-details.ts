import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import type { TdeeInsight } from '../../../../../shared/models/tdee-insight.data';

@Component({
    selector: 'fd-tdee-insight-card-details',
    imports: [DecimalPipe, TranslatePipe],
    templateUrl: './tdee-insight-card-details.html',
    styleUrl: '../tdee-insight-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TdeeInsightCardDetailsComponent {
    protected readonly locale = injectCurrentLanguage();

    protected readonly measurements = inject(MeasurementSystemService);
    public readonly insight = input.required<TdeeInsight>();
    public readonly weightTrendKgPerWeek = input.required<number | null>();
}
