import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { FastingSchedule } from './fasting-schedule';

@Component({
    selector: 'fd-fasting-schedule-summary',
    imports: [FdUiIconComponent, TranslatePipe],
    templateUrl: './fasting-schedule-summary.html',
    styleUrl: './fasting-schedule-summary.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingScheduleSummaryComponent {
    public readonly schedule = input.required<FastingSchedule>();
    public readonly eatWindowHours = input.required<number>();
}
