import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { CycleDayCarePromptsComponent } from '../cycle-day-care-prompts/cycle-day-care-prompts';
import type { CycleDayViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';
import { CycleDayBleedingSummaryComponent } from './cycle-day-bleeding-summary';
import { CycleDayObservationsComponent } from './cycle-day-observations';

@Component({
    selector: 'fd-cycle-day-item',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        CycleDayBleedingSummaryComponent,
        CycleDayCarePromptsComponent,
        CycleDayObservationsComponent,
    ],
    templateUrl: './cycle-day-item.html',
    styleUrl: './cycle-day-item.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleDayItemComponent {
    public readonly item = input.required<CycleDayViewModel>();
    public readonly isClearing = input(false);
    public readonly isConfirming = input(false);
    public readonly isMutationPending = input(false);
    public readonly isRequestPending = input(false);
    public readonly editDay = output<string>();
    public readonly clearDay = output<string>();
    public readonly confirmPeriodStart = output<string>();
    protected readonly periodLabel = computed(() => {
        const day = this.item();
        if (day.isPeriodStart !== true) {
            return null;
        }
        return day.isPeriodStartConfirmed === true ? 'CYCLE_TRACKING.PERIOD_START_CONFIRMED' : 'CYCLE_TRACKING.PERIOD_START_INFERRED';
    });
    protected readonly canConfirm = computed(() => this.item().isPeriodStart === true && this.item().isPeriodStartConfirmed !== true);
    protected readonly blockWrite = computed(() => this.isRequestPending() || this.isMutationPending());
    protected readonly editIcon = computed(() => (this.item().episodeOnly === true ? 'add' : 'edit'));
    protected readonly editLabel = computed(() =>
        this.item().episodeOnly === true ? 'CYCLE_TRACKING.LOG_SELECTED_DAY' : 'CYCLE_TRACKING.EDIT_DAY',
    );
}
