import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { type FastingSchedule, scheduleRows } from './fasting-schedule';

@Component({
    selector: 'fd-fasting-schedule-summary',
    imports: [FdUiIconComponent, TranslatePipe],
    templateUrl: './fasting-schedule-summary.html',
    styleUrl: './fasting-schedule-summary.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingScheduleSummaryComponent {
    public readonly schedule = input.required<FastingSchedule>();
    public readonly compact = input(false);
    protected readonly rows = computed(() => scheduleRows(this.schedule(), this.compact()));
}
