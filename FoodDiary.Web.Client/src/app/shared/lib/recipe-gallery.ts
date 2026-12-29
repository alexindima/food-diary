import { computed, effect, inject, type Signal, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiImagePreviewDialogComponent } from 'fd-ui-kit/image-preview-dialog/fd-ui-image-preview-dialog';

import { injectImagePreviews } from './image-owner-preview';
import { distinctRecipePhotoSources, type RecipePhotoData, recipePhotoSources, recipeUsesOwnerImagePreviews } from './recipe-image.util';

type GalleryRecipe = Parameters<typeof recipeUsesOwnerImagePreviews>[0] &
    RecipePhotoData & { name: string; steps?: readonly RecipePhotoData[] | null };
export function injectRecipeGallery(
    item: Signal<GalleryRecipe>,
    fallback?: Signal<string | null | undefined>,
): { displayImage: Signal<string | null | undefined>; hasPreviewImage: Signal<boolean>; previewCardImage: () => void } {
    const dialogService = inject(FdUiDialogService);
    const translateService = inject(TranslateService);
    const useOwnerPreviews = computed(() => recipeUsesOwnerImagePreviews(item()));
    const gallerySources = computed(() => {
        const recipe = item();
        const requiresOwner = useOwnerPreviews();
        return distinctRecipePhotoSources([
            ...recipePhotoSources(recipe, requiresOwner),
            ...(recipe.steps ?? []).flatMap(step => recipePhotoSources(step, requiresOwner)),
        ]);
    });
    const coverPreview = injectImagePreviews(computed(() => gallerySources().slice(0, 1)));
    const privateGalleryRequested = signal(false);
    const privateGalleryPreviews = injectImagePreviews(computed(() => (privateGalleryRequested() ? gallerySources().slice(1) : [])));
    const displayImage = computed(() => (gallerySources().length === 0 ? fallback?.() : (coverPreview.urls()[0] ?? null)));
    const hasPreviewImage = computed(() => {
        const cover = displayImage();
        return gallerySources().length > 0 && cover !== null && cover !== undefined;
    });
    effect(() => {
        if (!privateGalleryRequested() || privateGalleryPreviews.loading()) {
            return;
        }
        openImageGallery([coverPreview.urls()[0], ...privateGalleryPreviews.urls()]);
        privateGalleryRequested.set(false);
    });
    function previewCardImage(): void {
        if (useOwnerPreviews()) {
            privateGalleryRequested.set(true);
            return;
        }
        openImageGallery(gallerySources().map(image => image.url));
    }

    function openImageGallery(urls: ReadonlyArray<string | null | undefined>): void {
        const images = urls.filter((url): url is string => typeof url === 'string' && url.length > 0);
        if (images.length === 0) {
            return;
        }

        dialogService.open(FdUiImagePreviewDialogComponent, {
            size: 'lg',
            width: 'var(--fd-dialog-panel-width-lg)',
            maxWidth: 'var(--fd-size-dialog-media-max-width)',
            data: {
                collageImages: images.map(url => ({ url, alt: item().name })),
                alt: translateService.instant('IMAGE_PREVIEW.ALT', { name: item().name }),
                title: item().name,
            },
        });
    }

    return { displayImage, hasPreviewImage, previewCardImage };
}
