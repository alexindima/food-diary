import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiChipSelectComponent, type FdUiChipSelectOption, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { ProductType } from '../../../../../shared/models/product.data';
import type {
    ProductListFiltersDialogData,
    ProductListFiltersDialogResult,
    ProductListVisibilityFilter,
} from './product-list-filters-dialog.types';

@Component({
    selector: 'fd-product-list-filters-dialog',
    imports: [
        TranslatePipe,
        FdUiHintDirective,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiButtonComponent,
        FdUiChipSelectComponent,
        FdUiInputComponent,
        FdUiSegmentedToggleComponent,
    ],
    templateUrl: './product-list-filters-dialog.html',
    styleUrl: './product-list-filters-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductListFiltersDialogComponent {
    private readonly dialogRef = inject(FdUiDialogRef<ProductListFiltersDialogComponent, ProductListFiltersDialogResult | null>);
    private readonly translate = inject(TranslateService);
    private readonly data = inject<ProductListFiltersDialogData>(FD_UI_DIALOG_DATA);

    private readonly language = injectCurrentLanguage();
    protected readonly visibilityOptions = computed<FdUiSegmentedToggleOption[]>(() => {
        this.language();
        return [
            { value: 'all', label: this.translate.instant('PRODUCT_LIST.FILTER_ALL_PRODUCTS') },
            { value: 'mine', label: this.translate.instant('PRODUCT_LIST.FILTER_MY_PRODUCTS') },
        ];
    });
    protected readonly imageOptions = computed<FdUiSegmentedToggleOption[]>(() => {
        this.language();
        return [
            { value: 'any', label: this.translate.instant('PRODUCT_LIST.FILTER_IMAGE_ANY') },
            { value: 'with', label: this.translate.instant('PRODUCT_LIST.FILTER_IMAGE_WITH') },
            { value: 'without', label: this.translate.instant('PRODUCT_LIST.FILTER_IMAGE_WITHOUT') },
        ];
    });

    protected visibilityValue: ProductListVisibilityFilter = this.data.onlyMine ? 'mine' : 'all';
    protected readonly selectedTypeValues = signal([...this.data.productTypes]);
    protected readonly caloriesError = signal('');
    protected caloriesFromValue: number | string | null = this.data.caloriesFrom;
    protected caloriesToValue: number | string | null = this.data.caloriesTo;
    protected imageValue: 'any' | 'with' | 'without' =
        this.data.hasImage === true ? 'with' : this.data.hasImage === false ? 'without' : 'any';

    protected readonly productTypes: ProductType[] = Object.values(ProductType);
    private readonly selectableProductTypes = new Set<string>(this.productTypes);
    protected readonly productTypeOptions = computed(() => {
        this.language();
        return this.productTypes.map<FdUiChipSelectOption>(type => {
            const label = this.translate.instant(`PRODUCT_MANAGE.PRODUCT_TYPE_OPTIONS.${type.toUpperCase()}`);
            return {
                value: type,
                label,
                ariaLabel: label,
                hint: label,
            };
        });
    });

    protected onVisibilityChange(value: string): void {
        this.visibilityValue = value === 'mine' ? 'mine' : 'all';
    }

    protected onSelectedTypesChange(values: string[]): void {
        this.selectedTypeValues.set(values.filter((value): value is ProductType => this.selectableProductTypes.has(value)));
    }

    protected onImageChange(value: string): void {
        this.imageValue = value === 'with' || value === 'without' ? value : 'any';
    }

    protected onApply(): void {
        const caloriesFrom = this.parseCalories(this.caloriesFromValue);
        const caloriesTo = this.parseCalories(this.caloriesToValue);
        if (caloriesFrom === undefined || caloriesTo === undefined) {
            this.caloriesError.set('PRODUCT_LIST.FILTER_CALORIES_INVALID');
            return;
        }
        if (caloriesFrom !== null && caloriesTo !== null && caloriesFrom > caloriesTo) {
            this.caloriesError.set('PRODUCT_LIST.FILTER_CALORIES_ORDER');
            return;
        }
        this.caloriesError.set('');
        this.dialogRef.close({
            onlyMine: this.visibilityValue === 'mine',
            productTypes: this.selectedTypeValues(),
            caloriesFrom,
            caloriesTo,
            hasImage: this.imageValue === 'any' ? null : this.imageValue === 'with',
        });
    }

    protected onCancel(): void {
        this.dialogRef.close(null);
    }

    private parseCalories(value: number | string | null): number | null | undefined {
        if (value === null || (typeof value === 'string' && value.trim() === '')) {
            return null;
        }

        const numericValue = typeof value === 'number' ? value : Number(value);
        return Number.isFinite(numericValue) && numericValue >= 0 ? numericValue : undefined;
    }
}
