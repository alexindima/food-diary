import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

let nextId = 0;

@Component({
    selector: 'fd-day-summary-empty',
    imports: [TranslatePipe],
    templateUrl: './day-summary-empty.html',
    styleUrl: './day-summary-empty.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DaySummaryEmptyComponent {
    protected readonly prefix = `day-bowl-${++nextId}`;
}
