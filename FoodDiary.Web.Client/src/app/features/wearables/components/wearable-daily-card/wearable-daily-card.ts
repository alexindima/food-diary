import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { buildWearableMetrics } from '../../lib/wearable.mapper';
import type { WearableDailySummary } from '../../models/wearable.data';

@Component({
    selector: 'fd-wearable-daily-card',
    imports: [DecimalPipe, TranslatePipe],
    templateUrl: './wearable-daily-card.html',
    styleUrl: './wearable-daily-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WearableDailyCardComponent {
    protected readonly locale = injectCurrentLanguage();

    public readonly summary = input<WearableDailySummary | null>(null);
    protected readonly metrics = computed(() => buildWearableMetrics(this.summary()));
}
