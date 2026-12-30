import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiDialogComponent, FdUiLoaderComponent } from 'fd-ui-kit';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { catchError, of, throwError } from 'rxjs';

import { ErrorStateComponent } from '../../../../components/shared/error-state/error-state';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { ProductId } from '../../../../shared/models/semantics/entity-id';
import { PublicProductGalleryComponent } from '../../components/public-product-gallery/public-product-gallery';
import { PublicProductDetailsFacade } from '../../lib/public-product-details.facade';

const MAX_PRODUCT_PHOTOS = 5;

@Component({
    selector: 'fd-public-product-preview',
    imports: [
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiDialogComponent,
        FdUiLoaderComponent,
        PublicProductGalleryComponent,
        ErrorStateComponent,
    ],
    templateUrl: './public-product-preview.html',
    styleUrl: './public-product-preview.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicProductPreviewComponent {
    private readonly id = inject<ProductId>(FD_UI_DIALOG_DATA);
    private readonly service = inject(PublicProductDetailsFacade);
    protected readonly ref = inject(FdUiDialogRef);

    protected readonly productResource = rxResource({
        stream: () =>
            this.service
                .getById(this.id)
                .pipe(
                    catchError((error: unknown) =>
                        error instanceof HttpErrorResponse && error.status === HTTP_STATUS.NotFound ? of(null) : throwError(() => error),
                    ),
                ),
    });
    protected readonly language = injectCurrentLanguage();
    protected readonly product = computed(() => (this.productResource.hasValue() ? this.productResource.value() : null));
    protected readonly images = computed(() => {
        const item = this.product();
        return [
            ...new Set(
                [item?.imageUrl, ...(item?.images ?? [])].filter((url): url is string => typeof url === 'string' && url.trim().length > 0),
            ),
        ].slice(0, MAX_PRODUCT_PHOTOS);
    });
    protected readonly nutrients = [
        { key: 'calories', label: 'CALORIES', unit: 'PUBLIC_RECIPES.KCAL' },
        { key: 'proteins', label: 'PROTEINS', unit: 'PUBLIC_RECIPE_UNITS.GRAMS' },
        { key: 'fats', label: 'FATS', unit: 'PUBLIC_RECIPE_UNITS.GRAMS' },
        { key: 'carbs', label: 'CARBS', unit: 'PUBLIC_RECIPE_UNITS.GRAMS' },
        { key: 'fiber', label: 'FIBER', unit: 'PUBLIC_RECIPE_UNITS.GRAMS' },
        { key: 'alcohol', label: 'ALCOHOL', unit: 'PUBLIC_RECIPE_UNITS.GRAMS' },
    ] as const;
}
