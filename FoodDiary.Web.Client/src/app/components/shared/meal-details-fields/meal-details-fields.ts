import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiDateInputComponent, FdUiTimeInputComponent } from 'fd-ui-kit';

import { normalizeSatietyLevel } from '../../../shared/lib/satiety-level.utils';
import { MealSatietyFieldsComponent } from '../meal-satiety-fields/meal-satiety-fields';

const DEFAULT_COMMENT_ROWS = 3;

@Component({
    selector: 'fd-meal-details-fields',
    imports: [TranslatePipe, FormField, FdUiDateInputComponent, FdUiTimeInputComponent, MealSatietyFieldsComponent],
    templateUrl: './meal-details-fields.html',
    styleUrl: './meal-details-fields.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealDetailsFieldsComponent {
    public readonly date = model.required<string>();
    public readonly time = model.required<string>();
    public readonly comment = model.required<string>();
    public readonly preMealSatietyLevel = model<number | null>(null);
    public readonly postMealSatietyLevel = model<number | null>(null);
    public readonly textareaRows = input(DEFAULT_COMMENT_ROWS);
    public readonly showDateTime = input(true);
    public readonly commentId = input('meal-details-comment');
    public readonly commentLimit = input<number | null>(null);
    public readonly surface = input(true);
    public readonly density = input<'compact' | 'regular'>('compact');
    public readonly satietyLayout = input<'stacked' | 'columns'>('stacked');

    protected readonly dateField = form(this.date);

    protected onTimeChange(value: string | null): void {
        this.time.set(value ?? '');
    }

    protected onPreMealSatietyLevelChange(value: number | null): void {
        const normalized = normalizeSatietyLevel(value);
        this.preMealSatietyLevel.set(normalized);
    }

    protected onPostMealSatietyLevelChange(value: number | null): void {
        const normalized = normalizeSatietyLevel(value);
        this.postMealSatietyLevel.set(normalized);
    }
}
