import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiCardSurfaceDirective,
} from 'fd-ui-kit';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInlineAlertComponent } from 'fd-ui-kit/inline-alert/fd-ui-inline-alert';

import { SkeletonCardComponent } from '../../../../../../components/shared/skeleton-card/skeleton-card';
import { injectCurrentLanguage } from '../../../../../../shared/i18n/inject-current-language';
import type { OpenFoodFactsProduct } from '../../../../models/open-food-facts.data';

@Component({
    selector: 'fd-product-list-off-section',
    imports: [
        FdUiCardSurfaceDirective,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        DecimalPipe,
        TranslatePipe,
        FdUiIconComponent,
        FdUiInlineAlertComponent,
        SkeletonCardComponent,
    ],
    templateUrl: './product-list-off-section.html',
    styleUrl: '../../product-list-base/product-list-base.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        style: 'display: contents',
    },
})
export class ProductListOffSectionComponent {
    protected readonly locale = injectCurrentLanguage();

    public readonly products = input.required<OpenFoodFactsProduct[]>();
    public readonly isLoading = input.required<boolean>();
    public readonly hasError = input(false);

    protected readonly cardLoading = computed(() => fdUiCardLoading(this.isLoading(), this.products().length > 0));
    public readonly productOpen = output<OpenFoodFactsProduct>();
    public readonly retry = output();
}
