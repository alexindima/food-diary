import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiHintDirective } from 'fd-ui-kit/hint/fd-ui-hint.directive';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { CycleDayCarePromptsComponent } from '../cycle-day-care-prompts/cycle-day-care-prompts';
import type { CycleDayViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';
import { CycleDayBleedingSummaryComponent } from './cycle-day-bleeding-summary';
import { CycleDayObservationsComponent } from './cycle-day-observations';

@Component({
    selector: 'fd-cycle-day-item',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiHintDirective,
        FdUiIconComponent,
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
    public readonly day = input.required<string>();
    public readonly weekday = input.required<string>();
    public readonly isClearing = input(false);
    public readonly isConfirming = input(false);
    public readonly isMutationPending = input(false);
    public readonly isRequestPending = input(false);
    public readonly editDay = output<string>();
    public readonly clearDay = output<string>();
    public readonly confirmPeriodStart = output<string>();
    protected readonly entry = computed(() => {
        const item = this.item();
        if (item.isPeriodStart === true) {
            return { title: 'CYCLE_JOURNAL.START', icon: 'water_drop', tone: 'rose' };
        }
        if ((item.confirmedPeriodLabel ?? '').length > 0 || item.badgeLabelKey === 'CYCLE_TRACKING.BADGE_PERIOD') {
            return { title: 'CYCLE_TRACKING.BADGE_PERIOD', icon: 'water_drop', tone: 'rose' };
        }
        if (item.badgeLabelKey === 'CYCLE_TRACKING.BADGE_SPOTTING') {
            return { title: item.badgeLabelKey, icon: 'water_drop', tone: 'rose' };
        }
        const [firstSymptom] = item.symptomSummaryItems;
        if (firstSymptom !== undefined) {
            return firstSymptom.labelKey === 'CYCLE_TRACKING.SYMPTOM_SLEEP'
                ? { title: 'CYCLE_TRACKING.LOG_DAY_TITLE', icon: 'bedtime', tone: 'purple' }
                : { title: 'CYCLE_TRACKING.LOG_DAY_TITLE', icon: 'favorite_border', tone: 'teal' };
        }
        if (item.fertilitySignalItems.length > 0) {
            return { title: 'CYCLE_TRACKING.FERTILITY_TITLE', icon: 'spa', tone: 'purple' };
        }
        return { title: item.notes !== null ? 'CYCLE_INSIGHTS.NOTE' : item.badgeLabelKey, icon: 'event_note', tone: 'teal' };
    });
    protected readonly periodLabel = computed(() => {
        const day = this.item();
        if (day.isPeriodStart !== true) {
            return null;
        }
        return day.isPeriodStartConfirmed === true ? 'CYCLE_TRACKING.PERIOD_START_CONFIRMED' : 'CYCLE_TRACKING.PERIOD_START_INFERRED';
    });
    protected readonly canConfirm = computed(() => this.item().isPeriodStart === true && this.item().isPeriodStartConfirmed !== true);
    protected readonly blockWrite = computed(() => this.isRequestPending() || this.isMutationPending());
    protected readonly editIcon = computed(() => (this.item().episodeOnly === true ? 'add' : 'chevron_right'));
    protected readonly editLabel = computed(() =>
        this.item().episodeOnly === true ? 'CYCLE_TRACKING.LOG_SELECTED_DAY' : 'CYCLE_TRACKING.EDIT_DAY',
    );
}
