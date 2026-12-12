import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiDialogService, FdUiIconComponent, FdUiImagePreviewDialogComponent } from 'fd-ui-kit';

@Component({
    selector: 'fd-public-recipe-gallery',
    imports: [TranslatePipe, FdUiIconComponent],
    templateUrl: './public-gallery.html',
    styleUrl: './public-gallery.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicRecipeGalleryComponent {
    private readonly dialogs = inject(FdUiDialogService);

    public readonly images = input.required<string[]>();
    public readonly name = input.required<string>();
    public readonly aspect = input<'square' | 'wide'>('square');
    protected readonly selected = signal<string | null>(null);
    protected readonly activeImage = computed(() => {
        const selected = this.selected();
        return selected !== null && this.images().includes(selected) ? selected : this.images()[0];
    });

    protected preview(): void {
        this.dialogs.open(FdUiImagePreviewDialogComponent, {
            size: 'lg',
            data: {
                collageImages: this.images().map(url => ({ url, alt: this.name() })),
                initialIndex: Math.max(0, this.images().indexOf(this.activeImage())),
                alt: this.name(),
                title: this.name(),
            },
        });
    }
}
