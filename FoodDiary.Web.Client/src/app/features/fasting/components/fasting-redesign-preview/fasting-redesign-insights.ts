import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { FastingStats } from '../../../../shared/models/fasting.data';
import type { FastingMessageViewModel } from '../../lib/fasting-page.types';

@Component({
    selector: 'fd-fasting-redesign-insights',
    imports: [FdUiCardSurfaceDirective, TranslatePipe, LocalizedNumberPipe, FdUiIconComponent],
    templateUrl: './fasting-redesign-insights.html',
    styleUrl: './fasting-redesign-panels.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class FastingRedesignInsightsComponent {
    public readonly stats = input.required<FastingStats | null>();
    public readonly insights = input.required<readonly FastingMessageViewModel[]>();
    public readonly currentLocale = input.required<string>();
    protected readonly personalSummary = computed(() => {
        const stats = this.stats();
        if (stats === null) {
            return false;
        }
        if (stats.endedFastCountLast30Days !== undefined) {
            return stats.endedFastCountLast30Days > 0;
        }
        // Older APIs expose only the aggregates. The latest check-in can be active or outside the period.
        return (
            stats.averageDurationHours > 0 ||
            stats.completionRateLast30Days > 0 ||
            stats.checkInRateLast30Days > 0 ||
            stats.topSymptom !== null
        );
    });
    protected readonly topSymptomLabelKey = computed(() => {
        const symptom = this.stats()?.topSymptom;
        return symptom === null || symptom === undefined
            ? 'FASTING.PERSONAL_SUMMARY.NO_SYMPTOM'
            : `FASTING.CHECK_IN.SYMPTOMS.${symptom.toUpperCase()}`;
    });
    protected readonly insightRows = computed(() => this.insights().map(insight => ({ ...insight, icon: this.insightIcon(insight) })));

    private insightIcon(message: FastingMessageViewModel): string {
        switch (message.message.tone) {
            case 'positive': {
                return 'trending_up';
            }
            case 'warning': {
                return 'warning_amber';
            }
            case 'neutral': {
                return 'lightbulb_outline';
            }
        }
    }
}
