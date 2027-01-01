import { NgTemplateOutlet } from '@angular/common';
import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    type ElementRef,
    inject,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { type FdUiTab, FdUiTabsComponent } from 'fd-ui-kit/tabs/fd-ui-tabs';
import { finalize } from 'rxjs';

import {
    productAddDialogClosePredicate,
    ProductAddDialogComponent,
    type ProductAddDialogData,
    productSearchSeed,
} from '../../../features/products/contracts/product-add-dialog';
import { ProductListDialogComponent } from '../../../features/products/contracts/product-list-dialog';
import { RecipeSelectDialogComponent } from '../../../features/recipes/contracts/recipe-select-dialog';
import type { Product } from '../../models/product.data';
import type { Recipe } from '../../models/recipe.data';
import type { ItemSelectDialogData, ItemSelection } from './item-select-dialog-lib/item-select-dialog.types';

const MAX_TEXT_NAME_LENGTH = 256;

@Component({
    selector: 'fd-item-select-dialog',
    imports: [
        NgTemplateOutlet,
        FdUiTabsComponent,
        TranslatePipe,
        ProductListDialogComponent,
        RecipeSelectDialogComponent,
        FdUiButtonComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
    ],
    templateUrl: './item-select-dialog.html',
    styleUrl: './item-select-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemSelectDialogComponent {
    private readonly dialogData = inject<ItemSelectDialogData | null>(FD_UI_DIALOG_DATA, { optional: true });
    private readonly fdDialogService = inject(FdUiDialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly translateService = inject(TranslateService);
    private readonly dialogRef = inject(FdUiDialogRef<ItemSelectDialogComponent, ItemSelection | null>, { optional: true });

    public readonly embedded = input<boolean>(false);
    public readonly allowRecipeCreation = input<boolean>(true);
    protected readonly showCreateAction = computed(() => this.activeTab() === 'Product' || this.allowRecipeCreation());
    public readonly productSelected = output<Product>();
    public readonly recipeSelected = output<Recipe>();
    public readonly createRecipeRequested = output();
    private readonly content = viewChild<ElementRef<HTMLElement>>('content');
    private readonly scrollOffsets = { Product: 0, Recipe: 0 };
    protected readonly queries = { Product: signal(''), Recipe: signal('') };
    protected readonly textQuery = computed(() => this.queries[this.activeTab()]());
    protected readonly allowText = this.dialogData?.allowText === true;
    protected readonly canUseText = computed(
        () => this.allowText && this.textQuery().trim().length > 0 && this.textQuery().trim().length <= MAX_TEXT_NAME_LENGTH,
    );
    protected readonly titleKey = pickerTitleKey(this.dialogData);
    protected useText(): void {
        const name = this.textQuery().trim();
        if (this.allowText && name.length > 0 && name.length <= MAX_TEXT_NAME_LENGTH) {
            this.closeDialogIfPresent({ type: 'Text', name });
        }
    }
    protected readonly tabs: FdUiTab[] = [
        {
            value: 'Product',
            labelKey: 'MEAL_MANAGE.ITEM_SELECT_DIALOG.PRODUCTS_TAB',
        },
        {
            value: 'Recipe',
            labelKey: 'MEAL_MANAGE.ITEM_SELECT_DIALOG.RECIPES_TAB',
        },
    ];
    protected readonly activeTab = signal<'Product' | 'Recipe'>(this.dialogData?.initialTab === 'Recipe' ? 'Recipe' : 'Product');
    protected readonly productOpened = signal(this.activeTab() === 'Product');
    protected readonly recipeOpened = signal(this.activeTab() === 'Recipe');
    protected readonly isInitialTabLocked = this.dialogData?.lockInitialTab === true;
    protected readonly createActionLabelKey = computed(() =>
        this.activeTab() === 'Product' ? 'PRODUCT_LIST.ADD_PRODUCT_BUTTON' : 'RECIPE_SELECT_DIALOG.ADD_RECIPE_BUTTON',
    );
    protected readonly excludedRecipeId = this.dialogData?.excludedRecipeId ?? null;

    public constructor() {
        afterRenderEffect(() => {
            const tab = this.activeTab();
            const viewport = this.scrollViewport();
            if (viewport !== null) {
                viewport.scrollTop = this.scrollOffsets[tab];
            }
        });
    }

    protected onProductSelected(product: Product): void {
        this.completeWith({ type: 'Product', product });
    }

    protected onRecipeSelected(recipe: Recipe): void {
        this.completeWith({ type: 'Recipe', recipe });
    }

    protected onCreateRecipeRequested(): void {
        this.completeWith(null);
    }

    protected onTabChange(tab: string): void {
        if (this.isInitialTabLocked || (tab !== 'Product' && tab !== 'Recipe') || tab === this.activeTab()) {
            return;
        }

        this.scrollOffsets[this.activeTab()] = this.scrollViewport()?.scrollTop ?? 0;
        if (tab === 'Product') {
            this.productOpened.set(true);
        } else {
            this.recipeOpened.set(true);
        }
        this.activeTab.set(tab);
    }

    private scrollViewport(): HTMLElement | null {
        return this.content()?.nativeElement.closest<HTMLElement>('.fd-ui-dialog__body') ?? null;
    }

    protected onCreateAction(): void {
        if (this.activeTab() === 'Product') {
            const creation = this.fdDialogService.open<ProductAddDialogComponent, ProductAddDialogData, Product | null>(
                ProductAddDialogComponent,
                {
                    preset: 'fullscreen',
                    data: productSearchSeed(this.textQuery()),
                    closePredicate: productAddDialogClosePredicate,
                    ariaLabel: this.translateService.instant('PRODUCT_MANAGE.ADD_TITLE'),
                },
            );
            let receivedResult = false;
            creation
                .afterClosed()
                .pipe(
                    takeUntilDestroyed(this.destroyRef),
                    finalize(() => {
                        if (!receivedResult && this.destroyRef.destroyed) {
                            creation.close();
                        }
                    }),
                )
                .subscribe(product => {
                    receivedResult = true;
                    if (product === null || product === undefined) {
                        return;
                    }
                    this.completeWith({ type: 'Product', product });
                });
            return;
        }

        this.onCreateRecipeRequested();
    }

    private closeDialogIfPresent(selection: ItemSelection | null): boolean {
        if (this.embedded() || this.dialogRef === null) {
            return false;
        }
        this.dialogRef.close(selection);
        return true;
    }

    private completeWith(selection: Exclude<ItemSelection, { type: 'Text' }> | null): void {
        if (this.closeDialogIfPresent(selection)) {
            return;
        }

        if (selection === null) {
            this.createRecipeRequested.emit();
            return;
        }

        if (selection.type === 'Product') {
            this.productSelected.emit(selection.product);
        } else {
            this.recipeSelected.emit(selection.recipe);
        }
    }
}

function pickerTitleKey(data: ItemSelectDialogData | null): string {
    if (data?.allowText === true) {
        return 'RECIPE_MANAGE.INGREDIENT_PICKER_TITLE';
    }
    if (data?.lockInitialTab === true) {
        return data.initialTab === 'Recipe'
            ? 'MEAL_MANAGE.ITEM_SELECT_DIALOG.RECIPE_TITLE'
            : 'MEAL_MANAGE.ITEM_SELECT_DIALOG.PRODUCT_TITLE';
    }
    return 'MEAL_MANAGE.ITEM_SELECT_DIALOG.TITLE';
}
