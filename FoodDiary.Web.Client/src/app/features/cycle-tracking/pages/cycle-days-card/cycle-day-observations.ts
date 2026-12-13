import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import type { CycleDayViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';

@Component({
    selector: 'fd-cycle-day-observations',
    imports: [TranslatePipe],
    templateUrl: './cycle-day-observations.html',
    styleUrl: '../cycle-tracking-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class CycleDayObservationsComponent {
    public readonly item = input.required<CycleDayViewModel>();
}
