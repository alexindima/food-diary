import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    type FdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiIconComponent,
    FdUiProgressRingComponent,
} from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { UserFacade } from '../../../../shared/lib/user.facade';
import type { MealDaySummary } from '../../../../shared/models/meal.data';
import { MealDayMacrosComponent } from './meal-list-sections/meal-day-macros';
const PERCENT = 100;
@Component({
    selector: 'fd-diary-summary',
    imports: [
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiProgressRingComponent,
        LocalizedNumberPipe,
        MealDayMacrosComponent,
        SkeletonComponent,
    ],
    templateUrl: './diary-summary.html',
    styleUrl: './diary-summary.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiarySummaryComponent {
    private readonly profile = inject(UserFacade).user;
    public readonly summary = input<MealDaySummary>();
    public readonly loading = input.required<FdUiCardLoading>();
    public readonly today = input.required<boolean>();
    protected readonly language = injectCurrentLanguage();
    protected readonly expanded = signal(false);
    protected readonly skeleton = computed(() => {
        // Historical goals belong to the selected day and arrive with the overview.
        const user = this.today() ? this.profile() : null;
        if (user?.goalsRevision === undefined) {
            return { ring: true, tracks: [true, true, true, true] };
        }
        return {
            ring: (user.dailyCalorieTarget ?? 0) > 0,
            tracks: [user.proteinTarget, user.fatTarget, user.carbTarget, user.fiberTarget].map(goal => (goal ?? 0) > 0),
        };
    });
    protected readonly energy = computed(() => {
        const item = this.summary();
        const goal = item?.calorieGoal ?? 0;
        const total = item?.totalCalories ?? 0;
        const incomplete = item?.unknownNutrients?.includes('caloriesPerBase') === true;
        return {
            goal,
            total,
            incomplete,
            percent: !incomplete && goal > 0 ? Math.round((PERCENT * total) / goal) : null,
            delta: Math.round(Math.abs(goal - total)),
            over: total > goal,
        };
    });
}
