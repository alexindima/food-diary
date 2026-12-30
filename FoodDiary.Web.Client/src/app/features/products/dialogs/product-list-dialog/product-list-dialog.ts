import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    type ElementRef,
    inject,
    input,
    output,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';
import { finalize, take } from 'rxjs';

import { ErrorStateComponent } from '../../../../components/shared/error-state/error-state';
import type { Product } from '../../../../shared/models/product.data';
import { scrollElementIntoView } from '../../../../shared/ui/scroll/scroll-element-into-view';
import { ProductListBaseComponent } from '../../components/list/product-list-base/product-list-base';
import { ProductListFacade } from '../../lib/list/product-list.facade';
import { productSearchSeed } from '../../lib/manage/product-search-seed';
import {
    productAddDialogClosePredicate,
    ProductAddDialogComponent,
    type ProductAddDialogData,
} from '../product-add-dialog/product-add-dialog';
import type { ProductSelectItemViewModel } from './product-list-dialog.types';
import { ProductListDialogContentComponent } from './product-list-dialog-content';

@Component({
    selector: 'fd-product-list-dialog',
    imports: [
        FormField,
        FdUiFormDirective,
        TranslatePipe,
        FdUiInputComponent,
        FdUiButtonComponent,
        FdUiPaginationComponent,
        ErrorStateComponent,
        ProductListDialogContentComponent,
    ],
    templateUrl: './product-list-dialog.html',
    styleUrl: './product-list-dialog.scss',
    providers: [ProductListFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductListDialogComponent extends ProductListBaseComponent {
    private readonly translateService = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly dialogRef = inject(FdUiDialogRef<ProductListDialogComponent, Product | null>, {
        optional: true,
    });

    private readonly container = viewChild.required<ElementRef<HTMLElement>>('container');
    public readonly searchChanged = output<string>();
    public readonly embedded = input<boolean>(false);
    public readonly productSelected = output<Product>();
    protected readonly activeFilterCount = this.productListFacade.activeFilterCount;
    protected readonly productItems = computed<ProductSelectItemViewModel[]>(() =>
        this.productData.items().map(product => ({
            product,
            imageUrl: this.resolveImage(product),
        })),
    );

    public constructor() {
        super();
        effect(() => {
            this.searchChanged.emit(this.searchValue() ?? '');
        });
    }

    protected override onAddProductClick(): void {
        const creation = this.fdDialogService.open<ProductAddDialogComponent, ProductAddDialogData, Product | null>(
            ProductAddDialogComponent,
            {
                preset: 'fullscreen',
                data: productSearchSeed(this.searchValue()),
                closePredicate: productAddDialogClosePredicate,
                ariaLabel: this.translateService.instant('PRODUCT_MANAGE.ADD_TITLE'),
            },
        );
        let receivedResult = false;
        creation
            .afterClosed()
            .pipe(
                take(1),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    if (!receivedResult && this.destroyRef.destroyed) {
                        creation.close();
                    }
                }),
            )
            .subscribe(product => {
                receivedResult = true;
                if (product !== null && product !== undefined) {
                    this.handleSelection(product);
                }
            });
    }

    protected override onProductClick(product: Product): void {
        this.handleSelection(product);
    }

    protected override scrollToTop(): void {
        scrollElementIntoView(this.container().nativeElement);
    }

    private handleSelection(product: Product): void {
        if (!this.embedded() && this.dialogRef !== null) {
            this.dialogRef.close(product);
        } else {
            this.productSelected.emit(product);
        }
    }
}
