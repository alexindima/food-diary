import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiAutocompleteComponent, type FdUiAutocompleteOption } from 'fd-ui-kit/autocomplete/fd-ui-autocomplete';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FD_VALIDATION_ERRORS, type FdValidationErrors, resolveSignalFormFieldError } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSelectComponent, type FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';

import { type ImageSelection, sameOrderedImageSelections } from '../../../../../shared/models/image-upload.data';
import { MeasurementUnit, ProductType } from '../../../../../shared/models/product.data';
import type { ProductId } from '../../../../../shared/models/semantics/entity-id';
import { ViewportService } from '../../../../../shared/platform/viewport.service';
import { ProductRecognitionPhotosComponent } from '../../../dialogs/product-ai-recognition-dialog/product-recognition-photos/product-recognition-photos';
import {
    getProductMaxAmountForUnit,
    PRODUCT_BARCODE_MAX_LENGTH,
    PRODUCT_BRAND_MAX_LENGTH,
    PRODUCT_COMMENT_MAX_LENGTH,
    PRODUCT_DESCRIPTION_MAX_LENGTH,
    PRODUCT_MAX_PHOTOS,
    PRODUCT_NAME_MAX_LENGTH,
} from '../../../lib/product-manage.constants';
import { productUnitOptions } from '../../../lib/product-unit-options';
import type { ProductFormValues } from '../product-manage-lib/product-manage-form.types';
import type { ProductNameAutocompleteOption, ProductNameSuggestion } from '../product-manage-lib/product-name-search.types';

type ErrorField =
    'name' | 'barcode' | 'brand' | 'description' | 'productType' | 'defaultPortionAmount' | 'baseUnit' | 'visibility' | 'comment';

const SMALL_PORTION_GRAMS = 30;
const MEDIUM_PORTION_GRAMS = 50;
const LARGE_PORTION_GRAMS = 75;
const BASE_PORTION = 100;
const SMALL_DRINK_ML = 150;
const MEDIUM_DRINK_ML = 200;
const LARGE_DRINK_ML = 250;
const PIECE_PRESET_COUNT = 4;
const PORTION_PRESETS = {
    [MeasurementUnit.G]: [SMALL_PORTION_GRAMS, MEDIUM_PORTION_GRAMS, LARGE_PORTION_GRAMS, BASE_PORTION],
    [MeasurementUnit.ML]: [BASE_PORTION, SMALL_DRINK_ML, MEDIUM_DRINK_ML, LARGE_DRINK_ML],
    [MeasurementUnit.PCS]: Array.from({ length: PIECE_PRESET_COUNT }, (_, index) => index + 1),
} as const;

@Component({
    selector: 'fd-product-basic-info',
    imports: [
        NgTemplateOutlet,
        FdUiButtonComponent,
        FdUiIconComponent,
        FormField,
        TranslatePipe,
        FdUiAutocompleteComponent,
        FdUiInputComponent,
        FdUiTextareaComponent,
        FdUiSelectComponent,
        FdUiCardComponent,
        ProductRecognitionPhotosComponent,
    ],
    templateUrl: './product-basic-info.html',
    styleUrl: './product-basic-info.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductBasicInfoComponent {
    private readonly translateService = inject(TranslateService);
    private readonly validationErrors = inject<FdValidationErrors>(FD_VALIDATION_ERRORS, { optional: true });
    protected readonly mobile = inject(ViewportService).isMobile;
    private readonly languageChange = toSignal(this.translateService.onLangChange);

    public readonly form = input.required<FieldTree<ProductFormValues>>();
    public readonly barcodeScanRejected = input(false);
    public readonly photoOwnerId = input<ProductId | null>(null);
    public readonly photosUploading = output<boolean>();
    protected readonly productPhotos = computed(() => {
        const value = this.form()().value();
        return value.images ?? (value.imageUrl !== null && (value.imageUrl.url?.length ?? 0) > 0 ? [value.imageUrl] : []);
    });
    public readonly expandAdditional = input(false);
    protected readonly additionalOpen = computed(() => {
        const errors = this.fieldErrors();
        return (
            this.expandAdditional() ||
            Boolean(errors.comment) ||
            Boolean(errors.description) ||
            (this.mobile() && Boolean(errors.brand ?? errors.barcode ?? errors.productType))
        );
    });
    public readonly barcodeLookup = output<string>();
    public readonly amountChange = output<number>();
    public readonly barcodeLookupLoading = input(false);
    public readonly barcodeLookupFailed = input(false);
    public readonly barcodeNotFound = input(false);
    protected readonly barcode = computed(() => this.form().barcode().value()?.trim() ?? '');
    protected readonly canLookup = computed(() => this.photoOwnerId() === null && this.barcode().length > 0);
    protected readonly lookupMessage = computed(() => {
        if (this.barcodeScanRejected()) {
            return 'PRODUCT_MANAGE.SCAN_BARCODE_TOO_LONG';
        }
        if (this.barcodeLookupLoading()) {
            return 'PRODUCT_MANAGE.BARCODE_LOADING';
        }
        if (this.barcodeLookupFailed()) {
            return 'PRODUCT_MANAGE.BARCODE_FAILED';
        }
        return this.barcodeNotFound() ? 'PRODUCT_MANAGE.BARCODE_MISSING' : '';
    });
    protected readonly photoLimit = PRODUCT_MAX_PHOTOS;
    protected readonly presets = computed(() => PORTION_PRESETS[this.form().baseUnit().value()]);
    public readonly existingName = input<string | null>(null);
    public readonly nameOptions = input.required<ProductNameAutocompleteOption[]>();
    public readonly isNameSearchLoading = input.required<boolean>();
    protected readonly fieldErrors = computed(() => {
        this.languageChange();

        return {
            name: this.getControlError('name'),
            barcode: this.getControlError('barcode'),
            brand: this.getControlError('brand'),
            description: this.getControlError('description'),
            productType: this.getControlError('productType'),
            defaultPortionAmount: this.getControlError('defaultPortionAmount'),
            baseUnit: this.getControlError('baseUnit'),
            visibility: this.getControlError('visibility'),
            comment: this.getControlError('comment'),
        };
    });
    protected readonly unitOptions = productUnitOptions(this.translateService);
    protected readonly productTypeOptions = computed<Array<FdUiSelectOption<ProductType>>>(() => {
        this.languageChange();

        return Object.values(ProductType).map(type => ({
            value: type,
            label: this.translateService.instant(`PRODUCT_MANAGE.PRODUCT_TYPE_OPTIONS.${type.toUpperCase()}`),
        }));
    });
    public readonly nameQueryChange = output<string>();
    public readonly nameSuggestionSelected = output<ProductNameSuggestion>();
    public readonly unitSelected = output<ProductFormValues['baseUnit']>();

    protected readonly nameMaxLength = PRODUCT_NAME_MAX_LENGTH;
    protected readonly barcodeMaxLength = PRODUCT_BARCODE_MAX_LENGTH;
    protected readonly brandMaxLength = PRODUCT_BRAND_MAX_LENGTH;
    protected readonly descriptionMaxLength = PRODUCT_DESCRIPTION_MAX_LENGTH;
    protected readonly commentMaxLength = PRODUCT_COMMENT_MAX_LENGTH;
    protected readonly maxAmount = computed(() => getProductMaxAmountForUnit(this.form().baseUnit().value()));

    protected onNameOptionSelected(option: FdUiAutocompleteOption<string>): void {
        if (this.isProductNameSuggestion(option.data)) {
            this.nameSuggestionSelected.emit(option.data);
        }
    }

    protected setPhotos(photos: ImageSelection[]): void {
        if (sameOrderedImageSelections(this.productPhotos(), photos)) {
            return;
        }
        const field = this.form()();
        field.value.update(value => ({ ...value, images: photos, imageUrl: photos[0] ?? null }));
        field.markAsDirty();
    }

    protected setCover(photo: ImageSelection | null): void {
        if (photo !== null) {
            this.setPhotos([photo, ...this.productPhotos().filter(image => image !== photo)]);
        }
    }

    private isProductNameSuggestion(value: unknown): value is ProductNameSuggestion {
        return typeof value === 'object' && value !== null && 'name' in value && typeof value.name === 'string';
    }

    private getControlError(controlName: ErrorField): string | null {
        return resolveSignalFormFieldError(this.form()[controlName], this.validationErrors, this.translateService);
    }
}
