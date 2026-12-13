import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import type { AiPhotoAnnotation } from '../ai-photo-result-lib/ai-photo-result.types';
import { AiPhotoAnnotationsComponent } from './ai-photo-annotations';

const DEFAULT_IMAGE_ASPECT_RATIO = 1.5;

@Component({
    selector: 'fd-ai-photo-preview',
    imports: [TranslatePipe, AiPhotoAnnotationsComponent],
    templateUrl: './ai-photo-preview.html',
    styleUrl: '../ai-photo-result.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        style: 'display: contents',
    },
})
export class AiPhotoPreviewComponent {
    public readonly imageUrl = input.required<string | null>();
    public readonly sourceText = input.required<string | null>();
    public readonly sourceTextLabelKey = input.required<string>();
    public readonly isAnalyzing = input.required<boolean>();
    public readonly isPreparing = input(false);
    public readonly isNutritionLoading = input.required<boolean>();
    public readonly annotations = input<readonly AiPhotoAnnotation[]>([]);
    public readonly mobileAnnotations = input<readonly AiPhotoAnnotation[]>([]);
    public readonly annotationsVisible = input(true);
    public readonly activeAnnotationId = input<string | null>(null);
    public readonly annotationsToggled = output();
    public readonly annotationSelected = output<string>();
    public readonly imageOrientationChanged = output<boolean>();
    public readonly outsideCardSpaceChanged = output<boolean>();
    protected readonly imageAspectRatio = signal(DEFAULT_IMAGE_ASPECT_RATIO);
    protected readonly statusKey = computed(() => {
        if (this.isPreparing()) {
            return 'MEAL_MANAGE.PHOTO_AI_DIALOG.STATUS_PREPARING';
        }
        if (this.isAnalyzing()) {
            return 'MEAL_MANAGE.PHOTO_AI_DIALOG.STATUS_ANALYZING';
        }
        return this.isNutritionLoading() ? 'MEAL_MANAGE.PHOTO_AI_DIALOG.STATUS_NUTRITION' : null;
    });

    protected onImageLoaded(event: Event): void {
        const image = event.currentTarget;
        if (image instanceof HTMLImageElement && image.naturalWidth > 0 && image.naturalHeight > 0) {
            const isPortrait = image.naturalHeight > image.naturalWidth;
            this.imageAspectRatio.set(image.naturalWidth / image.naturalHeight);
            this.imageOrientationChanged.emit(isPortrait);
        }
    }
}
