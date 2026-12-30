import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
    selector: 'fd-public-catalog-intro',
    imports: [NgOptimizedImage, TranslatePipe],
    templateUrl: './catalog-intro.html',
    styleUrl: './catalog-intro.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogIntroComponent {
    protected readonly searchImages = [
        'assets/images/stubs/meals/lunch-soup-photo.webp',
        'assets/images/stubs/products/chicken-avocado-salad-photo.webp',
        'assets/images/stubs/products/greek-yogurt-photo.webp',
    ];
}
