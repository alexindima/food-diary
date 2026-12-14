import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { ImageUploadFieldComponent } from '../../../../../components/shared/image-upload-field/image-upload-field';
import type { ImageSelection } from '../../../../../shared/models/image-upload.data';
import type { MealPhotoAnnotation } from '../meal-photo-recognition-dialog-lib/meal-photo-recognition-dialog.types';
import { MealPhotoAnalysisStatusComponent } from './meal-photo-analysis-status';

@Component({
    selector: 'fd-meal-photo-upload-panel',
    imports: [TranslatePipe, ImageUploadFieldComponent, MealPhotoAnalysisStatusComponent],
    templateUrl: './meal-photo-upload-panel.html',
    styleUrl: '../meal-photo-recognition-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        style: 'display: contents',
    },
})
export class MealPhotoUploadPanelComponent {
    public readonly initialSelection = input.required<ImageSelection | null>();
    public readonly statusKey = input.required<string | null>();
    public readonly isLoading = input.required<boolean>();
    public readonly isNutritionLoading = input.required<boolean>();
    public readonly selection = input<ImageSelection | null>(null);
    public readonly annotations = input<readonly MealPhotoAnnotation[]>([]);
    public readonly annotationsVisible = input(true);

    public readonly imageChanged = output<ImageSelection | null>();
    public readonly annotationsToggled = output();
}
