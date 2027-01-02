import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    type ElementRef,
    inject,
    input,
    linkedSignal,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import {
    productAddDialogClosePredicate,
    ProductAddDialogComponent,
    type ProductAddDialogData,
    productSearchSeed,
} from '../../../features/products/contracts/product-add-dialog';
import { injectCurrentLanguage } from '../../i18n/inject-current-language';
import type { Product } from '../../models/product.data';
import { afterOwnedDialogClosed } from '../../ui/after-owned-dialog-closed';
import { ItemPickerNutritionComponent } from './item-picker-nutrition';
import { ItemPickerResultsComponent } from './item-picker-results';
import { injectItemPickerFilters } from './item-select-dialog-lib/item-picker-filters';
import { itemPickerKey, ItemPickerSearchService, type ItemPickerTab } from './item-select-dialog-lib/item-picker-search.service';
import { ItemPickerSelection } from './item-select-dialog-lib/item-picker-selection';
import type { ItemSelectDialogData, ItemSelectResult, PickedFood } from './item-select-dialog-lib/item-select-dialog.types';

const MAX_TEXT_LENGTH = 256;
const tabs: Array<FdUiSegmentedToggleOption<ItemPickerTab>> = [
    { value: 'all', labelKey: 'ITEM_PICKER.ALL', icon: 'grid_view' },
    { value: 'products', labelKey: 'MEAL_PICKER.TABS.PRODUCTS', icon: 'restaurant' },
    { value: 'recipes', labelKey: 'MEAL_PICKER.TABS.RECIPES', icon: 'menu_book' },
];

function pickerTitle(options: ItemSelectDialogData): string {
    if (options.allowText === true) {
        return options.multiple === true ? 'ITEM_PICKER.ADD_TITLE' : 'RECIPE_MANAGE.INGREDIENT_PICKER_TITLE';
    }
    if (options.lockInitialTab === true) {
        return options.initialTab === 'Recipe'
            ? 'MEAL_MANAGE.ITEM_SELECT_DIALOG.RECIPE_TITLE'
            : 'MEAL_MANAGE.ITEM_SELECT_DIALOG.PRODUCT_TITLE';
    }
    return 'MEAL_MANAGE.ITEM_SELECT_DIALOG.TITLE';
}

@Component({
    selector: 'fd-item-select-dialog',
    imports: [
        TranslatePipe,
        FormField,
        FdUiInputComponent,
        FdUiButtonComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiIconComponent,
        FdUiSegmentedToggleComponent,
        ItemPickerResultsComponent,
        ItemPickerNutritionComponent,
    ],
    templateUrl: './item-select-dialog.html',
    styleUrl: './item-select-dialog.scss',
    providers: [ItemPickerSearchService, ItemPickerSelection],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemSelectDialogComponent {
    private readonly injected = inject<ItemSelectDialogData | null>(FD_UI_DIALOG_DATA, { optional: true });
    private readonly ref = inject(FdUiDialogRef<ItemSelectDialogComponent, ItemSelectResult | null>, { optional: true });
    private readonly dialogs = inject(FdUiDialogService);
    private readonly owner = inject(DestroyRef);
    private readonly translate = inject(TranslateService);
    private readonly catalog = inject(ItemPickerSearchService);
    protected readonly selection = inject(ItemPickerSelection);
    private readonly language = injectCurrentLanguage();
    protected readonly filters = injectItemPickerFilters();
    public readonly embedded = input(false);
    public readonly options = input<ItemSelectDialogData>({});
    public readonly foodSelected = output<PickedFood>();
    public readonly cancelled = output();
    protected readonly config = computed(() => (this.embedded() ? this.options() : (this.injected ?? {})));
    protected readonly titleKey = computed(() => pickerTitle(this.config()));
    protected readonly tabs = tabs;
    protected readonly activeTab = linkedSignal<ItemPickerTab>(() => {
        const opts = this.config();
        if (opts.initialTab === 'Recipe') {
            return 'recipes';
        }
        return opts.initialTab === 'Product' || opts.lockInitialTab === true ? 'products' : 'all';
    });
    protected readonly query = linkedSignal(() => this.config().initialQuery ?? '');
    private readonly picker = viewChild.required<ElementRef<HTMLElement>>('picker');
    protected readonly searchLabel = computed(
        () => tabs.find(tab => tab.value === this.activeTab() && tab.value !== 'all')?.labelKey ?? 'ITEM_PICKER.SEARCH',
    );
    protected readonly search = form(this.query);
    protected readonly favorites = signal(false);
    protected readonly review = signal(false);
    protected readonly count = computed(() => this.selection.portions().length);
    protected readonly reviewing = computed(() => this.count() > 0 && this.review());
    protected readonly showCreate = computed(() => !this.reviewing() && this.activeTab() !== 'recipes');
    protected readonly text = computed(() => this.query().trim());
    protected readonly canUseText = computed(
        () =>
            this.config().allowText === true &&
            this.text().length > 0 &&
            this.text().length <= MAX_TEXT_LENGTH &&
            this.count() === 0 &&
            !this.reviewing(),
    );
    protected readonly filterActive = computed(() => this.filters.active()[this.activeTab()]);
    protected readonly error = signal<string | null>(null);
    protected readonly requiredUnit = computed(() => `PRODUCT_AMOUNT_UNITS_SHORT.${this.config().requiredUnit ?? 'G'}`);
    protected readonly heading = computed(() => {
        if (this.reviewing()) {
            return 'ITEM_PICKER.SELECTED';
        }
        if (this.catalog.recentCount() > 0) {
            return 'MEAL_PICKER.TABS.RECENT';
        }
        if (this.text().length > 0) {
            return 'ITEM_PICKER.FOUND';
        }
        return this.favorites() ? 'MEAL_PICKER.TABS.FAVORITES' : 'ITEM_PICKER.CATALOG';
    });
    protected readonly headingIcon = computed(() => {
        if (this.reviewing()) {
            return 'checklist';
        }
        if (this.catalog.recentCount() > 0) {
            return 'history';
        }
        return this.favorites() ? 'star' : 'search';
    });
    protected readonly confirmKey = computed(() => {
        const options = this.config();
        if (options.occupiedRecipe !== undefined) {
            return 'ITEM_PICKER.REPLACE';
        }
        return options.multiple === true ? 'ITEM_PICKER.ADD' : 'ITEM_PICKER.CHOOSE';
    });
    protected readonly showTotals = computed(() => this.config().hideAmount !== true && this.count() > 0);
    private readonly request = computed(() => {
        const tab = this.activeTab();
        return {
            tab,
            search: this.text(),
            favorites: this.favorites(),
            excludedRecipeId: this.config().excludedRecipeId,
            ...this.filters.query(tab),
        };
    });
    public constructor() {
        afterRenderEffect(() => {
            this.reviewing();
            this.request();
            const scrollArea = this.picker().nativeElement.parentElement;
            if (scrollArea !== null) {
                scrollArea.scrollTop = 0;
            }
        });
        effect(() => {
            const options = this.config();
            untracked(() => {
                this.selection.options.set(options);
            });
        });
        let previous = '';
        effect(() => {
            this.language();
            const query = this.request();
            untracked(() => {
                this.catalog.load(query, previous !== query.search);
            });
            previous = query.search;
        });
        effect(() => {
            this.query();
            this.activeTab();
            this.favorites();
            this.filterActive();
            this.review.set(false);
            this.error.set(null);
        });
        effect(() => {
            if (this.count() === 0) {
                this.review.set(false);
            }
        });
    }

    protected createProduct(): void {
        if (!this.showCreate()) {
            return;
        }
        const dialog = this.dialogs.open<ProductAddDialogComponent, ProductAddDialogData, Product | null>(ProductAddDialogComponent, {
            preset: 'fullscreen',
            data: productSearchSeed(this.text()),
            closePredicate: productAddDialogClosePredicate,
            ariaLabel: this.translate.instant('PRODUCT_MANAGE.ADD_TITLE'),
        });
        afterOwnedDialogClosed(dialog, this.owner).subscribe(product => {
            if (product === null || product === undefined) {
                return;
            }
            const food = { type: 'Product' as const, product };
            const entry = { ...food, key: itemPickerKey(food) };
            const reason = this.selection.blocked(entry);
            this.error.set(reason);
            if (reason !== null) {
                return;
            }
            this.selection.select(entry);
            this.review.set(true);
        });
    }

    protected useText(): void {
        if (this.canUseText() && !this.embedded()) {
            this.ref?.close({ type: 'Text', name: this.text() });
        }
    }

    protected confirm(): void {
        const items = this.selection.confirmed();
        const first = items[0];
        if (first === undefined) {
            return;
        }
        if (this.embedded()) {
            this.foodSelected.emit(first);
        } else {
            this.ref?.close(this.config().multiple === true ? { type: 'Multiple', items } : first);
        }
    }
    protected cancel(): void {
        if (this.embedded()) {
            this.cancelled.emit();
        } else {
            this.ref?.close(null);
        }
    }
}
