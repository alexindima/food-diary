import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiIconComponent,
    fdUiWeekRange,
} from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { WeeklyCheckInFacade } from '../../lib/weekly-check-in.facade';

@Component({
    selector: 'fd-weekly-goal-content',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiIconComponent,
        SkeletonComponent,
    ],
    templateUrl: './weekly-goal-content.html',
    styleUrl: './weekly-goal-content.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeeklyGoalContentComponent {
    protected readonly vm = inject(WeeklyCheckInFacade);
    private readonly language = injectCurrentLanguage();
    protected readonly goalLoading = computed(() => fdUiCardLoading(this.vm.isGoalLoading(), this.vm.hasGoalResult()));
    protected readonly period = computed(() => fdUiWeekRange(this.vm.goalWeekStart(), this.language(), 'compact'));
    public readonly editGoal = output();
}
