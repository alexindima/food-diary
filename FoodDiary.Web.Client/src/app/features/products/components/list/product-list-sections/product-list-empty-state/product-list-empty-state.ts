import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

export type ProductListEmptyState = 'empty' | 'no-results' | 'favorites';

@Component({
    selector: 'fd-product-list-empty-state',
    imports: [FdUiCardSurfaceDirective, TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './product-list-empty-state.html',
    styleUrl: '../../product-list-base/product-list-base.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        style: 'display: contents',
    },
})
export class ProductListEmptyStateComponent {
    public readonly state = input.required<ProductListEmptyState>();

    public readonly addProduct = output();
}
