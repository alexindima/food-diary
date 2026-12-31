import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { CalendarDatePipe } from '../../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import type { DietologistRecommendation } from '../../../../../shared/models/dietologist.data';

@Component({
    selector: 'fd-client-meal-link',
    imports: [CalendarDatePipe, FdUiButtonComponent, FdUiIconComponent, TranslatePipe],
    templateUrl: './client-meal-link.html',
    styleUrl: '../client-dashboard-sections.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientMealLinkComponent {
    public readonly topic = input.required<DietologistRecommendation>();
    public readonly shareMeals = input.required<boolean>();
    public readonly mealSelected = output<DietologistRecommendation>();
    protected readonly locale = injectCurrentLanguage();
}
