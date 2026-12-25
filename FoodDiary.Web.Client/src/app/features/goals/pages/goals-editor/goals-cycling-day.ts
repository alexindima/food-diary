import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { DayCalorieKey } from '../../../../shared/models/goals.data';
import { GoalsNumberInputDirective } from './goals-number-input.directive';

@Component({
    selector: 'fd-goals-cycling-day',
    imports: [TranslatePipe, LocalizedNumberPipe, GoalsNumberInputDirective],
    templateUrl: './goals-cycling-day.html',
    styleUrl: './goals-cycling-day.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsCyclingDayComponent {
    public readonly dayKey = input.required<DayCalorieKey>();
    public readonly dayName = input.required<string>();
    public readonly language = input.required<string>();
    public readonly value = input.required<number>();
    public readonly incomplete = input.required<boolean>();
    public readonly valueChange = output<{ key: DayCalorieKey; value: number | null }>();
}
