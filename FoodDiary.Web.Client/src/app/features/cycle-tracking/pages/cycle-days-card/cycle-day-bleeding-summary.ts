import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import type { CycleDayViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';

@Component({
    selector: 'fd-cycle-day-bleeding-summary',
    imports: [TranslatePipe],
    templateUrl: './cycle-day-bleeding-summary.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class CycleDayBleedingSummaryComponent {
    public readonly item = input.required<CycleDayViewModel>();
    public readonly spottingTitle = input(false);
}
