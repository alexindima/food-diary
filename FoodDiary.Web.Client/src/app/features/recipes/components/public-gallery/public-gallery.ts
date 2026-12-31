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
    public readonly illustration = input<string | null>(null);
    public readonly aspect = input<'square' | 'wide'>('square');
    public readonly compact = input(false);
    protected readonly selected = signal<string | null>(null);
    protected readonly activeIndex = computed(() => {
        const selected = this.selected();
        return selected === null ? 0 : Math.max(0, this.images().indexOf(selected));
    });
    protected readonly activeImage = computed(() => this.images()[this.activeIndex()]);
    protected readonly counter = computed(() =>
        this.compact() && this.images().length > 1 ? `${this.activeIndex() + 1} / ${this.images().length}` : null,
    );

    protected preview(): void {
        if (this.activeImage() === undefined) {
            return;
        }
        this.dialogs.open(FdUiImagePreviewDialogComponent, {
            size: 'lg',
            data: {
                collageImages: this.images().map(url => ({ url, alt: this.name() })),
                initialIndex: this.activeIndex(),
                alt: this.name(),
                title: this.name(),
            },
        });
    }
}
