import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { FASTING_CHECK_IN_MAX_LEVEL, FASTING_CHECK_IN_METRICS, recordedFastingLevel } from '../../lib/fasting-page.constants';
import type { FastingCheckInViewModel } from '../../lib/fasting-page.types';

@Component({
    selector: 'fd-fasting-history-check-in-entry',
    imports: [TranslatePipe],
    templateUrl: './fasting-history-check-in-entry.html',
    styleUrl: './fasting-history-check-in-entry.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingHistoryCheckInEntryComponent {
    public readonly checkIn = input.required<FastingCheckInViewModel>();
    public readonly showRatings = input(false);

    protected readonly maxLevel = FASTING_CHECK_IN_MAX_LEVEL;
    protected readonly ratings = computed(() => {
        const { checkIn } = this.checkIn();
        return FASTING_CHECK_IN_METRICS.map(metric => ({
            ...metric,
            level: recordedFastingLevel(checkIn[metric.field]),
        }));
    });
}
