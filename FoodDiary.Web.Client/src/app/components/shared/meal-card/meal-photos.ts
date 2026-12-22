import { computed, inject, type Signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiImagePreviewDialogComponent } from 'fd-ui-kit/image-preview-dialog/fd-ui-image-preview-dialog';

import { resolveMealImageUrl } from '../../../shared/lib/meal-image.util';
import { DEFAULT_ENTITY_CARD_CONFIG } from '../entity-card/entity-card-lib/entity-card.config';
import type { EntityCardCollageImage } from '../entity-card/entity-card-lib/entity-card.types';
import type { MealCardItem } from './meal-card.types';

type MealPhotos = {
    coverImage: Signal<string | null>;
    collageImages: Signal<EntityCardCollageImage[]>;
    hasPreviewImage: Signal<boolean>;
    previewImageCount: Signal<number>;
    open: () => void;
};

function collectPhotos(meal: MealCardItem, title: string): EntityCardCollageImage[] {
    const cover = meal.imageUrl?.trim();
    if (cover !== undefined && cover.length > 0) {
        return [{ url: cover, alt: title }];
    }

    const images = new Map<string, EntityCardCollageImage>();
    function add(imageUrl?: string | null, alt?: string | null): void {
        const url = imageUrl?.trim();
        if (url !== undefined && url.length > 0 && !images.has(url)) {
            images.set(url, { url, alt: alt?.trim() ?? title });
        }
    }

    meal.items?.forEach(item => {
        if (item !== null) {
            add(item.product?.imageUrl ?? item.recipe?.imageUrl, item.product?.name ?? item.recipe?.name);
        }
    });
    for (const session of meal.aiSessions ?? []) {
        add(session?.imageUrl, session?.notes);
    }
    return [...images.values()];
}

export function createMealPhotos(meal: Signal<MealCardItem>, title: Signal<string>): MealPhotos {
    const dialog = inject(FdUiDialogService);
    const translate = inject(TranslateService);
    const photos = computed(() => collectPhotos(meal(), title()));
    const previewImageCount = computed(() => photos().length);
    const hasPreviewImage = computed(() => previewImageCount() > 0);
    const coverImage = computed(() => (previewImageCount() > 1 ? null : resolveMealImageUrl(photos()[0]?.url, meal().mealType)));
    const collageImages = computed(() =>
        previewImageCount() > 1 ? photos().slice(0, DEFAULT_ENTITY_CARD_CONFIG.collage.visibleLimit) : [],
    );

    function open(): void {
        if (!hasPreviewImage()) {
            return;
        }

        dialog.open(FdUiImagePreviewDialogComponent, {
            size: 'lg',
            width: 'var(--fd-dialog-panel-width-lg)',
            maxWidth: 'var(--fd-size-dialog-media-max-width)',
            data: {
                imageUrl: previewImageCount() === 1 ? photos()[0]?.url : undefined,
                collageImages: previewImageCount() > 1 ? photos() : [],
                alt: translate.instant('IMAGE_PREVIEW.ALT', { name: title() }),
                title: title(),
            },
        });
    }

    return { coverImage, collageImages, hasPreviewImage, previewImageCount, open };
}
