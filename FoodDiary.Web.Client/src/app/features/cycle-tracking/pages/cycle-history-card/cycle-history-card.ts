import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardHeaderDirective, FdUiCardTitleDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiEmptyStateComponent } from 'fd-ui-kit/empty-state/fd-ui-empty-state';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { CycleResponse } from '../../../../shared/models/cycle.data';
import { buildCycleHistory } from './cycle-history.mapper';

@Component({
    selector: 'fd-cycle-history-card',
    imports: [
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiEmptyStateComponent,
        FdUiIconComponent,
    ],
    templateUrl: './cycle-history-card.html',
    styleUrl: './cycle-history-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleHistoryCardComponent {
    public readonly cycle = input.required<CycleResponse>();
    public readonly today = input.required<Date>();
    public readonly locale = input.required<string>();
    public readonly addDates = output();
    public readonly historyRequested = output();

    protected readonly preview = computed(() => buildCycleHistory(this.cycle(), this.today(), this.locale()));
}
