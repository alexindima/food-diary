import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';

import type { Product } from '../../../../shared/models/product.data';
import type { ProductCardViewModel } from '../../components/list/product-list.types';
import { ProductListGroupsComponent } from '../../components/list/product-list-sections/product-list-groups/product-list-groups';

@Component({
    selector: 'fd-product-portion-history',
    imports: [FdUiDialogComponent, TranslatePipe, ProductListGroupsComponent],
    templateUrl: './product-portion-history.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductPortionHistoryComponent {
    protected readonly items = inject<ProductCardViewModel[]>(FD_UI_DIALOG_DATA);
    protected readonly dialog = inject(FdUiDialogRef<ProductPortionHistoryComponent, Product>);
}
