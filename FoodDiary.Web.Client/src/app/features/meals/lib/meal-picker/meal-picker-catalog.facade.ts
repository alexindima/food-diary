import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { map, type Observable, of, type Subscription, switchMap, timer } from 'rxjs';

import { APP_SEARCH_DEBOUNCE_MS } from '../../../../config/runtime-ui.tokens';
import { isProductBarcode } from '../../../../shared/lib/product-barcode';
import type { Product } from '../../../../shared/models/product.data';
import { afterOwnedDialogClosed } from '../../../../shared/ui/after-owned-dialog-closed';
import {
    productAddDialogClosePredicate,
    ProductAddDialogComponent,
    type ProductAddDialogData,
    productSearchSeed,
} from '../../../products/contracts/product-add-dialog';
import { EXTERNAL_BARCODE_LOOKUP, PRODUCT_PICKER } from '../../../products/contracts/product-lookup';
import { RECIPE_PICKER } from '../../../recipes/contracts/recipe-lookup';
import { type MealPickerTab, type PickerPage, type PickerQuery, readBarcodePage, readPickerPage } from './meal-picker-pages';

export { type MealPickerEntry, type MealPickerTab, productPickerEntry } from './meal-picker-pages';
export type BarcodeStatus = 'idle' | 'loading' | 'local' | 'external' | 'not-found' | 'error';

@Injectable()
export class MealPickerCatalogFacade {
    private readonly products = inject(PRODUCT_PICKER);
    private readonly recipes = inject(RECIPE_PICKER);
    private readonly external = inject(EXTERNAL_BARCODE_LOOKUP);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly searchDelay = inject(APP_SEARCH_DEBOUNCE_MS);

    private readonly scanned = signal<string | null>(null);
    private readonly page = signal<PickerPage | null>(null);
    private readonly tabs = new Map<MealPickerTab, PickerPage>();
    private lastSearch: { text: string; favorites: boolean; page: PickerPage } | null = null;
    private request?: Subscription;

    public readonly tab = signal<MealPickerTab>('recent');
    public readonly search = signal('');
    public readonly loading = signal(false);
    public readonly error = signal(false);
    public readonly entries = computed(() => this.page()?.entries ?? []);
    public readonly hasMore = computed(() => {
        const page = this.page();
        return page !== null && (page.nextProducts !== null || page.nextRecipes !== null);
    });
    public readonly barcode = computed(() => {
        const text = this.search().trim();
        return this.scanned() ?? (this.tab() !== 'favorites' && isProductBarcode(text) ? text : null);
    });
    public readonly barcodeCount = computed(() => this.page()?.barcodeCount ?? 0);
    public readonly externalProduct = computed(() => this.page()?.externalProduct ?? null);
    public readonly barcodeStatus = computed<BarcodeStatus>(() => {
        if (this.barcode() === null) {
            return 'idle';
        }
        if (this.entries().length > 0) {
            return 'local';
        }
        if (this.loading()) {
            return 'loading';
        }
        if (this.error()) {
            return 'error';
        }
        return this.externalProduct() === null ? 'not-found' : 'external';
    });

    public start(): void {
        if (this.page() === null && !this.loading()) {
            this.show();
        }
    }

    public pause(): void {
        this.request?.unsubscribe();
        this.loading.set(false);
    }

    public selectTab(tab: MealPickerTab): void {
        this.scanned.set(null);
        this.search.set('');
        this.tab.set(tab);
        this.show();
    }

    public setSearch(text: string): void {
        if (text === this.search()) {
            return;
        }
        this.scanned.set(null);
        this.search.set(text);
        this.show(text.trim().length > 0);
    }

    public lookupBarcode(code: string): void {
        const barcode = code.trim();
        if (isProductBarcode(barcode)) {
            this.scanned.set(barcode);
            this.show();
        }
    }

    public clearBarcode(): void {
        if (this.barcode() === null) {
            return;
        }
        if (this.scanned() === null) {
            this.search.set('');
        }
        this.scanned.set(null);
        this.show();
    }

    public loadMore(): void {
        if (this.hasMore() && !this.loading()) {
            this.load(false);
        }
    }

    public retry(): void {
        if (this.error()) {
            this.load(false);
        }
    }

    public createProduct(): Observable<Product | null> {
        const barcode = this.barcode();
        const data: ProductAddDialogData =
            barcode === null
                ? productSearchSeed(this.search())
                : { initialBarcode: barcode, skipBarcodeLookup: true, offProduct: this.externalProduct() };
        const dialog = this.dialogs.open<ProductAddDialogComponent, ProductAddDialogData, Product | null>(ProductAddDialogComponent, {
            preset: 'fullscreen',
            data,
            closePredicate: productAddDialogClosePredicate,
            ariaLabel: this.translate.instant('PRODUCT_MANAGE.ADD_TITLE'),
        });
        return afterOwnedDialogClosed(dialog, this.destroyRef).pipe(map(product => product ?? null));
    }

    private show(debounce = false): void {
        this.pause();
        this.error.set(false);
        const search = this.search().trim();
        const cached =
            search.length === 0
                ? this.tabs.get(this.tab())
                : this.lastSearch?.text === search && this.lastSearch.favorites === (this.tab() === 'favorites')
                  ? this.lastSearch.page
                  : null;
        this.page.set(this.barcode() === null ? (cached ?? null) : null);
        if (this.page() === null) {
            this.load(debounce);
        }
    }

    private load(debounce: boolean): void {
        this.loading.set(true);
        this.error.set(false);
        const query: PickerQuery = { tab: this.tab(), search: this.search().trim(), barcode: this.barcode() };
        const previous = this.page();
        const start = debounce ? timer(this.searchDelay) : of(0);
        this.request = start
            .pipe(
                switchMap(() =>
                    query.barcode === null
                        ? readPickerPage(this.products, this.recipes, query, previous)
                        : readBarcodePage(this.products, this.external, query.barcode, previous),
                ),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: page => {
                    this.page.set(page);
                    this.remember(query, page);
                    this.loading.set(false);
                },
                error: () => {
                    this.error.set(true);
                    this.loading.set(false);
                },
            });
    }

    private remember(query: PickerQuery, page: PickerPage): void {
        if (query.barcode !== null) {
            return;
        }
        if (query.search.length > 0) {
            this.lastSearch = { text: query.search, favorites: query.tab === 'favorites', page };
        } else {
            this.tabs.set(query.tab, page);
        }
    }
}
