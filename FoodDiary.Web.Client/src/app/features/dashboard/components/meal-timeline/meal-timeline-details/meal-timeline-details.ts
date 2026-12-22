import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import type { MealTimelineItem } from '../../../lib/meal-timeline-items';

@Component({
    selector: 'fd-meal-timeline-details',
    imports: [DecimalPipe, TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './meal-timeline-details.html',
    styleUrl: './meal-timeline-details.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealTimelineDetailsComponent {
    protected readonly locale = injectCurrentLanguage();
    public readonly items = input.required<readonly MealTimelineItem[]>();
    public readonly comment = input<string | null>();
    public readonly manual = input.required<boolean>();
    public readonly collapse = output();
    public readonly open = output();
}
