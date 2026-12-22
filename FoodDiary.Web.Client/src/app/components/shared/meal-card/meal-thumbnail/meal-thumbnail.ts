import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import type { EntityCardCollageState, EntityCardPreviewInteractionState } from '../../entity-card/entity-card-lib/entity-card.types';
import { EntityCardThumbComponent } from '../../entity-card/entity-card-thumb/entity-card-thumb';
import type { MealCardItem } from '../meal-card.types';
import { createMealPhotos } from '../meal-photos';

@Component({
    selector: 'fd-meal-thumbnail',
    imports: [EntityCardThumbComponent],
    templateUrl: './meal-thumbnail.html',
    styleUrl: './meal-thumbnail.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.meal-thumbnail--previewable]': 'photos.hasPreviewImage()',
        '[attr.aria-hidden]': 'photos.hasPreviewImage() ? null : true',
    },
})
export class MealThumbnailComponent {
    private readonly translate = inject(TranslateService);

    public readonly meal = input.required<MealCardItem>();
    public readonly title = input.required<string>();

    protected readonly photos = createMealPhotos(this.meal, this.title);
    private readonly previewLabel = this.translate.translate('IMAGE_PREVIEW.OPEN');
    protected readonly collage = computed<EntityCardCollageState>(() => {
        const images = this.photos.collageImages();
        return { images, count: images.length, hasImages: images.length > 0 };
    });
    protected readonly interaction = computed<EntityCardPreviewInteractionState>(() => {
        const previewable = this.photos.hasPreviewImage();
        const hint = previewable ? String(this.previewLabel()) : null;
        return {
            hint,
            role: previewable ? 'button' : null,
            tabIndex: previewable ? '0' : null,
            ariaLabel: previewable ? `${hint} · ${this.title()}` : null,
        };
    });
}
