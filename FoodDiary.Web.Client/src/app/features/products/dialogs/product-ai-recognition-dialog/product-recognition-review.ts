import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    createImageFailureState,
    FdUiButtonComponent,
    FdUiDialogService,
    FdUiIconComponent,
    FdUiImagePreviewDialogComponent,
} from 'fd-ui-kit';

import type { ImageSelection } from '../../../../shared/models/image-upload.data';

@Component({
    selector: 'fd-product-recognition-review',
    imports: [FdUiButtonComponent, FdUiIconComponent, TranslatePipe],
    templateUrl: './product-recognition-review.html',
    styleUrl: './product-recognition-review.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductRecognitionReviewComponent {
    private readonly dialogs = inject(FdUiDialogService);
    public readonly photos = input.required<readonly ImageSelection[]>();
    public readonly reviewing = input.required<boolean>();
    public readonly uploading = input.required<boolean>();
    public readonly hasOriginalPhotos = input.required<boolean>();
    public readonly requestedCover = input.required<ImageSelection | null>();
    public readonly coverRequested = output<ImageSelection | null>();

    protected readonly editing = linkedSignal(() => !this.reviewing());
    protected readonly selected = linkedSignal(() => this.photos()[0] ?? null);
    protected readonly position = computed(() => {
        const current = this.selected();
        return { index: current === null ? 0 : this.photos().indexOf(current) + 1, total: this.photos().length };
    });
    protected readonly coverNumber = computed(() => {
        const cover = this.requestedCover();
        return cover === null ? 0 : this.photos().indexOf(cover) + 1;
    });
    protected readonly failures = createImageFailureState(() => this.photos().map(photo => photo.url));
    protected readonly thumbnails = computed(() => {
        const failed = this.failures.unavailable();
        return this.photos().map(photo => ({
            photo,
            url: photo.url !== null && !failed.has(photo.url) ? photo.url : null,
        }));
    });
    protected readonly activeUrl = computed(() => this.thumbnails().find(item => item.photo === this.selected())?.url ?? null);

    protected toggleEditing(): void {
        this.editing.update(editing => !editing);
    }

    protected preview(trigger: FdUiButtonComponent): void {
        const collageImages = this.thumbnails().flatMap(item => (item.url === null ? [] : [{ url: item.url }]));
        const initialIndex = collageImages.findIndex(item => item.url === this.activeUrl());
        if (initialIndex === -1) {
            return;
        }
        this.dialogs.open(FdUiImagePreviewDialogComponent, {
            size: 'lg',
            width: 'var(--fd-size-dialog-media-width)',
            maxWidth: 'var(--fd-size-dialog-media-max-width)',
            restoreFocus: trigger.nativeControl(),
            data: { collageImages, initialIndex },
        });
    }
}
