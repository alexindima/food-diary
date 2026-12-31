import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import type { CalendarDate } from '../../../../../shared/models/semantics/date-value';
import { type nutritionWeek, periodLabel } from '../client-dashboard-lib/client-nutrition-days';

@Component({
    selector: 'fd-client-nutrition-week',
    imports: [FdUiButtonComponent, TranslatePipe],
    templateUrl: './client-nutrition-week.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientNutritionWeekComponent {
    private readonly locale = injectCurrentLanguage();
    public readonly week = input.required<ReturnType<typeof nutritionWeek>>();
    public readonly changeWeek = output<CalendarDate>();
    protected readonly range = computed(() => {
        const days = this.week().days;
        return periodLabel(days[0]?.key ?? '', days.at(-1)?.key ?? '', this.locale());
    });

    protected move(date: CalendarDate | undefined): void {
        if (date !== undefined) {
            this.changeWeek.emit(date);
        }
    }
}
