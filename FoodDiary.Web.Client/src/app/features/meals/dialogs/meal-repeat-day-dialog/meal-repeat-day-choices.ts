import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import { MealRepeatDayFacade } from '../../lib/repeat-day/meal-repeat-day.facade';
import { MealRepeatDayItemComponent } from './meal-repeat-day-item';

@Component({
    selector: 'fd-meal-repeat-day-choices',
    imports: [FdUiIconComponent, TranslatePipe, MealRepeatDayItemComponent],
    templateUrl: './meal-repeat-day-choices.html',
    styleUrl: './meal-repeat-day-choices.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealRepeatDayChoicesComponent {
    protected readonly day = inject(MealRepeatDayFacade);
    protected readonly message = computed(() => {
        if (this.day.hasDuplicateSelected()) {
            return 'MEAL_LIST.REPEAT_DAY.DUPLICATES_SELECTED';
        }
        const summary = this.day.summary();
        if (summary.duplicateCount > 0) {
            return 'MEAL_LIST.REPEAT_DAY.DUPLICATES';
        }
        return summary.priorCount > 0 ? 'MEAL_LIST.REPEAT_DAY.OCCUPIED' : null;
    });

    protected selectAll(input: HTMLInputElement): void {
        this.day.toggleAll();
        // Native activation clears mixed even if skipping duplicates keeps the selection mixed.
        input.checked = this.day.allSelected();
        input.indeterminate = this.day.mixed();
    }
}
