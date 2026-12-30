import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCheckboxComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { MealRepeatDayFacade } from '../../lib/repeat-day/meal-repeat-day.facade';
import type { MealRepeatDayRow } from '../../lib/repeat-day/meal-repeat-day.types';

const MIN_SERVINGS = 0.25;
const MAX_SERVINGS = 5;

@Component({
    selector: 'fd-meal-repeat-day-item',
    imports: [FdUiButtonComponent, FdUiCheckboxComponent, FdUiIconComponent, TranslatePipe, LocalizedNumberPipe],
    templateUrl: './meal-repeat-day-item.html',
    styleUrl: './meal-repeat-day-item.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealRepeatDayItemComponent {
    protected readonly day = inject(MealRepeatDayFacade);
    protected readonly language = injectCurrentLanguage();
    public readonly item = input.required<MealRepeatDayRow>();
    private readonly source = computed(() => this.item().imageUrl);
    protected readonly image = linkedSignal(() => this.source());
    protected readonly expanded = signal(false);
    protected readonly detailsId = computed(() => `repeat-parts-${this.item().id}`);
    protected readonly locked = computed(() => !this.item().selected || this.day.saving() || this.day.canRetry());
    protected readonly reason = computed(() => {
        if (this.day.saving()) {
            return 'COMMON.LOADING';
        }
        return this.day.errorKey() ?? 'MEAL_LIST.REPEAT_DAY.SELECT_FIRST';
    });
    protected readonly decreaseDisabled = computed(() => this.locked() || this.item().servings <= MIN_SERVINGS);
    protected readonly increaseDisabled = computed(() => this.locked() || this.item().servings >= MAX_SERVINGS);
    protected readonly status = computed(() => {
        const { match, selected } = this.item();
        if (match === 'duplicate') {
            return selected
                ? { key: 'MEAL_LIST.REPEAT_DAY.REPEATED', icon: 'warning_amber', tone: 'warning' }
                : { key: 'MEAL_LIST.REPEAT_DAY.EXISTING', icon: 'check_circle', tone: 'existing' };
        }
        return match === 'occupied'
            ? { key: selected ? 'MEAL_LIST.REPEAT_DAY.EXTRA' : 'MEAL_LIST.REPEAT_DAY.TAKEN', icon: 'info_outline', tone: 'occupied' }
            : null;
    });

    protected toggleDetails(): void {
        this.expanded.update(open => !open);
    }
}
