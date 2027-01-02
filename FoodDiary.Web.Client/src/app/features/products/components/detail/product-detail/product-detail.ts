import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal, untracked } from '@angular/core';
import { form, max, required, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogHeaderDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-header.directive';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { buildProductTypeTranslationKey } from '../../../../../shared/lib/product-type.utils';
import { normalizeQualityScore } from '../../../../../shared/lib/quality-score.utils';
import { type Product, readProductNutrient } from '../../../../../shared/models/product.data';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../../shared/models/semantics/meal-quantity';
import { ChartColorsService } from '../../../../../shared/theme/chart-colors.service';
import { injectProductPortionDraft, validProductAmount } from '../../../../meals/contracts/quick-meal';
import { ProductPortionComponent } from '../../../dialogs/product-portion-dialog/product-portion-dialog';
import { ProductDetailFacade } from '../../../lib/detail/product-detail.facade';
import { PublicProductGalleryComponent } from '../../public-product-gallery/public-product-gallery';
import { ProductDetailActionsComponent } from '../product-detail-actions/product-detail-actions';
import { buildProductDetailNutritionViewModel } from '../product-detail-lib/product-detail-nutrition.mapper';
import { ProductDetailSummaryComponent } from '../product-detail-summary/product-detail-summary';
import { ProductPortionBalanceComponent } from '../product-portion-balance/product-portion-balance';

export type ProductDetailData = Product | { product: Product; edit: true; preferredAmount: number };

@Component({
    selector: 'fd-product-detail',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiDialogComponent,
        FdUiDialogHeaderDirective,
        FdUiDialogFooterDirective,
        FdUiFormDirective,
        LocalizedNumberPipe,
        ProductDetailSummaryComponent,
        ProductDetailActionsComponent,
        PublicProductGalleryComponent,
        ProductPortionComponent,
        ProductPortionBalanceComponent,
    ],
    templateUrl: './product-detail.html',
    styleUrl: './product-detail.scss',
    providers: [ProductDetailFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductDetailComponent {
    protected readonly detail = inject(ProductDetailFacade);
    private readonly data = inject<ProductDetailData>(FD_UI_DIALOG_DATA);
    private readonly colors = inject(ChartColorsService);
    protected readonly language = injectCurrentLanguage();
    protected readonly product = this.detail.product;
    protected readonly maxAmount = MAXIMUM_CONSUMED_QUANTITY;
    protected readonly editing = 'edit' in this.data;
    protected readonly mode = signal<'add' | 'replace'>(this.editing ? 'replace' : 'add');
    protected readonly expanded = signal(false);
    protected readonly images = computed(() => {
        const product = this.product();
        return [
            ...new Set(
                [product.imageUrl, ...(product.images ?? []).map(image => image.imageUrl)].filter(
                    (url): url is string => typeof url === 'string' && url.trim().length > 0,
                ),
            ),
        ];
    });
    protected readonly unitKey = computed(() => `PRODUCT_AMOUNT_UNITS_SHORT.${this.product().baseUnit}`);
    protected readonly baseCalories = computed(() => readProductNutrient(this.product(), 'caloriesPerBase'));
    protected readonly about = computed(() => {
        const p = this.product();
        return {
            macros: buildProductDetailNutritionViewModel(p, this.colors.palette).macroBlocks,
            score: normalizeQualityScore(p.qualityScore),
            typeKey: buildProductTypeTranslationKey(p.productType ?? p.category ?? null),
        };
    });
    // Only reset on a fresh read. Editing a favorite must not replace a value the user is typing.
    protected readonly amount = linkedSignal<number | null>(() => {
        if (this.detail.loading() || this.detail.failed()) {
            return null;
        }
        const p = untracked(this.product);
        if ('edit' in this.data) {
            return this.data.preferredAmount;
        }
        return [p.preferredPortionAmount, p.lastPortionAmount, p.defaultPortionAmount, p.baseAmount].find(validProductAmount) ?? 1;
    });
    protected readonly fields;
    protected readonly draft;
    protected readonly busy = computed(
        () => this.detail.loading() || this.detail.isFavoriteLoading() || this.detail.isDuplicateInProgress() || this.draft.saving(),
    );
    protected readonly error = computed(() => {
        if (this.detail.failed()) {
            return 'PRODUCT_PORTION.UNAVAILABLE';
        }
        if (this.draft.conflict()) {
            return 'PRODUCT_PORTION.CONFLICT';
        }
        if (this.amount() !== null && !validProductAmount(this.amount())) {
            return 'PRODUCT_PORTION.INVALID';
        }
        if (this.amount() !== null && this.draft.totalAmount() === null) {
            return 'MEAL_MANAGE.MAX_AMOUNT_ERROR';
        }
        return null;
    });
    protected readonly disabled = computed(
        () =>
            this.busy() ||
            this.error() !== null ||
            !this.draft.valid() ||
            this.fields().invalid() ||
            (this.mode() === 'replace' && this.amount() === this.draft.currentAmount()),
    );
    public constructor() {
        this.detail.initialize('edit' in this.data ? this.data.product : this.data, !this.editing);
        this.fields = form(this.amount, path => {
            required(path);
            max(path, MAXIMUM_CONSUMED_QUANTITY);
            validate(path, ({ value }) => (value() !== null && !validProductAmount(value()) ? { kind: 'invalidNumber' } : undefined));
        });
        this.draft = injectProductPortionDraft(this.product, this.amount, this.mode);
    }

    protected submit(event: Event): void {
        event.preventDefault();
        if (!this.disabled() && this.draft.apply()) {
            this.detail.close(this.product());
        }
    }

    protected remove(): void {
        if (!this.busy() && this.draft.remove()) {
            this.detail.close(this.product());
        }
    }
}

export { ProductDetailActionResult } from '../product-detail-lib/product-detail.types';
