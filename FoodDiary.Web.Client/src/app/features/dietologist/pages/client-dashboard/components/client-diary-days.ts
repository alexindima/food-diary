import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { type ClientNutritionDay, nutritionWeek, WEEK_LENGTH } from '../client-dashboard-lib/client-nutrition-days';
import { ClientNutritionPeriodComponent } from './client-nutrition-period';
import { ClientNutritionWeekComponent } from './client-nutrition-week';

@Component({
    selector: 'fd-client-diary-days',
    imports: [FdUiCardComponent, ClientNutritionPeriodComponent, ClientNutritionWeekComponent, TranslatePipe],
    templateUrl: './client-diary-days.html',
    styleUrl: './client-diary-days.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientDiaryDaysComponent {
    private readonly translate = inject(TranslateService);
    private readonly locale = injectCurrentLanguage();
    public readonly dateFrom = input.required<string>();
    public readonly dateTo = input.required<string>();
    public readonly days = input.required<readonly ClientNutritionDay[]>();
    public readonly selectedDay = input.required<string>();
    public readonly choosePeriod = output();
    public readonly daySelected = output<string>();
    protected readonly week = computed(() => nutritionWeek(this.days(), this.selectedDay()));
    protected readonly pageable = computed(() => this.days().length > WEEK_LENGTH);
    protected readonly options = computed(() => {
        this.locale();
        const recorded = this.translate.instant('DIETOLOGIST_NUTRITION.RECORDED_DAY');
        const empty = this.translate.instant('NUTRITION_TREND.NO_ENTRIES');
        return this.week().days.map(day => ({
            ...day,
            description: day.hasMeals === null ? day.label : `${day.label}, ${day.hasMeals ? recorded : empty}`,
        }));
    });
}
