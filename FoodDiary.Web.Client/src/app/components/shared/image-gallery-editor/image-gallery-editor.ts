import { ChangeDetectionStrategy, Component, computed, inject, input, model, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import {
    type FdUiImagePreviewDialogCollageImage,
    FdUiImagePreviewDialogComponent,
} from 'fd-ui-kit/image-preview-dialog/fd-ui-image-preview-dialog';
import { FdUiMenuComponent, FdUiMenuItemComponent, FdUiMenuTriggerDirective } from 'fd-ui-kit/menu';

import { injectImagePreviews } from '../../../shared/lib/image-owner-preview';
import type { ImageSelection } from '../../../shared/models/image-upload.data';
import { type ImageUploadError, ImageUploadFieldComponent } from '../image-upload-field/image-upload-field';

export const IMAGE_GALLERY_MAX_PHOTOS = 5;

@Component({
    selector: 'fd-image-gallery-editor',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        ImageUploadFieldComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
    ],
    templateUrl: './image-gallery-editor.html',
    styleUrl: './image-gallery-editor.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImageGalleryEditorComponent {
    private readonly dialogService = inject(FdUiDialogService);
    public readonly compact = input(false);
    public readonly compactLabel = input(false);
    public readonly strip = input(false);
    public readonly tile = input(false);
    public readonly keepPrivate = input(false);
    public readonly photos = model.required<ImageSelection[]>();
    public readonly disabled = input(false);
    public readonly photoEditsLocked = input<() => boolean>((): boolean => false);
    public readonly scanning = input(false);
    public readonly reviewing = input(false);
    public readonly cover = model<ImageSelection | null>(null);
    public readonly uploading = model(false);
    protected readonly uploadError = signal<ImageUploadError | null>(null);
    private readonly photoPreviews = injectImagePreviews(
        computed(() => this.photos().map(photo => ({ ...photo, requiresOwner: this.keepPrivate() }))),
    ).urls;
    protected readonly previewGallery = computed(() => {
        const images: FdUiImagePreviewDialogCollageImage[] = [];
        const thumbnails = this.photoPreviews().map(url => {
            if (url === null) {
                return null;
            }
            const thumbnail = { url, initialIndex: images.length };
            images.push({ url });
            return thumbnail;
        });
        return { images, thumbnails };
    });
    protected readonly uploadAppearance = computed(() => {
        if (this.photos().length > 0) {
            return 'hidden';
        }
        if (this.tile()) {
            return 'photo-tile';
        }
        return this.compact() ? 'compact' : 'preview';
    });

    protected preview(
        trigger: FdUiButtonComponent,
        initialIndex: number,
        collageImages: readonly FdUiImagePreviewDialogCollageImage[],
    ): void {
        this.dialogService.open(FdUiImagePreviewDialogComponent, {
            size: 'lg',
            width: 'var(--fd-size-dialog-media-width)',
            maxWidth: 'var(--fd-size-dialog-media-max-width)',
            restoreFocus: trigger.nativeControl(),
            data: { collageImages, initialIndex },
        });
    }

    protected readonly emptySlots = computed(() =>
        this.strip() && this.photos().length > 0
            ? [0]
            : this.photos().length > 0
              ? Array.from(
                    { length: Math.min(IMAGE_GALLERY_MAX_PHOTOS - 1, IMAGE_GALLERY_MAX_PHOTOS - this.photos().length) },
                    (_, index) => index,
                )
              : [],
    );

    protected readonly maxPhotos = IMAGE_GALLERY_MAX_PHOTOS;
    protected addBatch(photos: ImageSelection[]): void {
        if (photos.length === 0) {
            return;
        }
        this.photos.set([...this.photos(), ...photos].slice(0, IMAGE_GALLERY_MAX_PHOTOS));
    }

    protected chooseCover(photo: ImageSelection): void {
        if (!this.arePhotoActionsBlocked()) {
            this.cover.set(photo);
        }
    }

    protected remove(photo: ImageSelection): void {
        if (this.arePhotoActionsBlocked()) {
            return;
        }
        const matchesPhoto = (selection: ImageSelection): boolean =>
            selection.assetId === photo.assetId && (photo.assetId !== null || selection.url === photo.url);
        const cover = this.cover();
        if (cover !== null && matchesPhoto(cover)) {
            this.cover.set(null);
        }
        this.photos.set(this.photos().filter(item => !matchesPhoto(item)));
    }

    private arePhotoActionsBlocked(): boolean {
        // The owner can start a request before Angular refreshes the menu bindings.
        return this.disabled() || this.uploading() || this.photoEditsLocked()();
    }
}
