import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import type { MealDayPreview } from './meal-day-preview';

@Component({
    selector: 'fd-meal-day-summary',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, LocalizedNumberPipe],
    templateUrl: './meal-day-summary.html',
    styleUrl: './meal-day-summary.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealDaySummaryComponent {
    protected readonly language = injectCurrentLanguage();
    public readonly preview = input.required<MealDayPreview | null>();
    public readonly status = input.required<string>();
    public readonly mealLabel = input.required<string>();
    public readonly failed = input.required<boolean>();
    public readonly retryRequested = output();
}
