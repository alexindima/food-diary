import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { WeeklyCheckInFacade } from '../../lib/weekly-check-in.facade';
import { formatWeekRange } from '../../lib/weekly-dates';

@Component({
    selector: 'fd-weekly-goal-content',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent],
    templateUrl: './weekly-goal-content.html',
    styleUrl: './weekly-goal-content.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeeklyGoalContentComponent {
    protected readonly vm = inject(WeeklyCheckInFacade);
    private readonly language = injectCurrentLanguage();
    protected readonly period = computed(() => formatWeekRange(this.vm.goalWeekStart(), this.language()));
    public readonly editGoal = output();
}
