import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
    selector: 'fd-meal-photo-analysis-status',
    imports: [TranslatePipe],
    templateUrl: './meal-photo-analysis-status.html',
    styleUrl: '../meal-photo-recognition-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class MealPhotoAnalysisStatusComponent {
    public readonly statusKey = input.required<string | null>();
    public readonly isLoading = input.required<boolean>();
    public readonly isNutritionLoading = input.required<boolean>();
}
