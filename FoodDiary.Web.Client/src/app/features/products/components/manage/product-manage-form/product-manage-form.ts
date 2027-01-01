import { type HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    input,
    linkedSignal,
    output,
    signal,
    untracked,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, form, maxLength, min, required, validate } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiHintDirective, FdUiPreventUnloadDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { finalize, firstValueFrom, map, type Observable } from 'rxjs';

import { BarcodeScannerComponent } from '../../../../../components/shared/barcode-scanner/barcode-scanner';
import type { ConfirmDeleteDialogData } from '../../../../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import { ErrorStateComponent } from '../../../../../components/shared/error-state/error-state';
import { PageBodyComponent } from '../../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../../components/shared/page-header/page-header';
import { NavigationService } from '../../../../../services/navigation.service';
import { connectDevelopmentScreen, DevelopmentToolError } from '../../../../../shared/development/development-tools';
import type { UnsavedEditor } from '../../../../../shared/forms/unsaved-editor';
import { translatedMessage } from '../../../../../shared/i18n/translated-message';
import { patchSignalFormModel } from '../../../../../shared/lib/signal-form-model.utils';
import { getRecordProperty, getStringProperty } from '../../../../../shared/lib/unknown-value.utils';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../../shared/models/product.data';
import { type UsdaFoodId, usdaFoodId } from '../../../../../shared/models/semantics/usda-food-id';
import type { UsdaFoodDetail } from '../../../../../shared/models/usda.data';
import { ViewportService } from '../../../../../shared/platform/viewport.service';
import { LocalizedTourDefinitionService } from '../../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../../shared/ui/layout/page-container.directive';
import { ProductAiRecognitionDialogComponent } from '../../../dialogs/product-ai-recognition-dialog/product-ai-recognition-dialog';
import type {
    ProductAiDialogData,
    ProductAiRecognitionResult,
} from '../../../dialogs/product-ai-recognition-dialog/product-ai-recognition-dialog.types';
import { ProductExternalFoodFacade } from '../../../lib/manage/product-external-food.facade';
import { ProductNameSearchFacade } from '../../../lib/manage/product-name-search.facade';
import {
    buildOpenFoodFactsLookupPatch,
    buildResetNutritionPatch,
    buildSourceProductPrefillPatch,
    buildUsdaFoodDetailPrefillPatch,
    clearImportedFields,
    scaleImportedNutrition,
} from '../../../lib/manage/product-nutrition-prefill.mapper';
import {
    getProductMaxAmountForUnit,
    getProductMaxCaloriesPerBaseForUnit,
    getProductMaxNutrientPerBaseForUnit,
    getProductMaxNutritionDisplayForUnit,
    PRODUCT_BARCODE_MAX_LENGTH,
    PRODUCT_BRAND_MAX_LENGTH,
    PRODUCT_COMMENT_MAX_LENGTH,
    PRODUCT_DESCRIPTION_MAX_LENGTH,
    PRODUCT_MAX_PHOTOS,
    PRODUCT_MIN_AMOUNT,
    PRODUCT_NAME_MAX_LENGTH,
    productPortionLimit,
} from '../../../lib/product-manage.constants';
import { ProductManageFacade } from '../../../lib/product-manage.facade';
import type { OpenFoodFactsProduct } from '../../../models/open-food-facts.data';
import { ProductBasicInfoComponent } from '../product-basic-info/product-basic-info';
import { ProductLockedSummaryComponent } from '../product-locked-summary/product-locked-summary';
import { PRODUCT_DEVELOPMENT_SCHEMA, readProductDevelopmentDraft } from '../product-manage-lib/product-development-draft';
import {
    buildAiResultPatch,
    buildConvertedNutritionPatch,
    buildProductData,
    buildProductFormPatch,
    createProductForm,
    getDefaultProductBaseAmount,
    getProductControlNumberValue,
    PRODUCT_NUTRITION_FIELDS,
} from '../product-manage-lib/product-manage-form.mapper';
import type {
    NutritionMode,
    ProductFormValues,
    ProductManageMode,
    ProductManagePrefill,
} from '../product-manage-lib/product-manage-form.types';
import { PRODUCT_MANAGE_TOUR } from '../product-manage-lib/product-manage-tour';
import type { ProductNameSuggestion } from '../product-manage-lib/product-name-search.types';
import { ProductNutritionEditorComponent } from '../product-nutrition-editor/product-nutrition-editor';
import { ProductVisibilityComponent } from '../product-visibility/product-visibility';

@Component({
    selector: 'fd-product-manage-form',
    imports: [
        TranslatePipe,
        FdUiHintDirective,
        FdUiPreventUnloadDirective,
        FdUiButtonComponent,
        FdUiFormErrorComponent,
        FdUiFormDirective,
        FdPageContainerDirective,
        PageBodyComponent,
        PageHeaderComponent,
        ProductBasicInfoComponent,
        ProductNutritionEditorComponent,
        ProductVisibilityComponent,
        ProductLockedSummaryComponent,
        ErrorStateComponent,
    ],
    templateUrl: './product-manage-form.html',
    styleUrl: './product-manage-form.scss',
    providers: [ProductNameSearchFacade, ProductManageFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductManageFormComponent implements UnsavedEditor {
    protected readonly mobile = inject(ViewportService).isMobile;
    protected readonly translateService = inject(TranslateService);
    protected readonly navigationService = inject(NavigationService);
    protected readonly fdDialogService = inject(FdUiDialogService);
    protected readonly nameSearch = inject(ProductNameSearchFacade);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly productManageFacade = inject(ProductManageFacade);
    private readonly externalFoodFacade = inject(ProductExternalFoodFacade);

    public readonly product = input<Product | null>(null);
    protected readonly visibilityOnly = computed(() => (this.product()?.usageCount ?? 0) > 0);
    public readonly prefill = input<ProductManagePrefill | null>(null);
    public readonly mode = input<ProductManageMode>('page');
    public readonly saved = output<Product>();
    public readonly cancelled = output();
    private readonly globalErrorKey = signal<string | null>(null);
    protected readonly globalError = translatedMessage(this.translateService, this.globalErrorKey);
    protected readonly barcodeScanRejected = linkedSignal({
        source: () => this.productForm.barcode().value(),
        computation: () => false,
    });
    protected readonly photoImportLimitReached = signal(false);
    private appliedPrefillKey: string | null = null;
    private importedFields: Partial<ProductFormValues> = {};
    private importedBarcode: string | null = null;
    private unitDecisionPending = false;
    private readonly externalPrefill = signal<ExternalPrefillRequest | undefined>(undefined);
    private readonly externalPrefillResource = rxResource({
        params: this.externalPrefill,
        stream: ({ params, abortSignal }) => this.readExternalPrefill(params, abortSignal),
    });
    private readonly currentBarcodeRequest = computed(() => {
        const request = this.externalPrefill();
        return request?.source === 'barcode' && this.product() === null && request.barcode === this.productFormModel().barcode;
    });
    protected readonly barcodeLookupLoading = computed(() => this.currentBarcodeRequest() && this.externalPrefillResource.isLoading());
    protected readonly barcodeLookupFailed = computed(
        () => this.currentBarcodeRequest() && this.externalPrefillResource.status() === 'error',
    );
    protected readonly barcodeNotFound = computed(
        () => this.currentBarcodeRequest() && this.externalPrefillResource.hasValue() && !this.externalPrefillResource.value(),
    );
    protected readonly hasUsdaDetailError = computed(() => {
        const request = this.externalPrefill();
        return this.externalPrefillResource.status() === 'error' && request?.source === 'usda' && this.matchesUsdaSelection(request);
    });
    protected readonly isDeleting = signal(false);
    protected readonly photoOwnerId = computed(() => this.product()?.id ?? null);
    protected readonly photosUploading = linkedSignal({ source: this.photoOwnerId, computation: () => false });
    protected readonly isSubmitting = signal(false);

    protected readonly productFormModel = signal<ProductFormValues>(createProductForm());
    protected readonly hasMixedLegacyGallery = computed(() => {
        const gallery = this.productFormModel().images;
        return (
            !this.visibilityOnly() &&
            gallery?.some(photo => photo.kind === 'remote') === true &&
            gallery.some(photo => photo.assetId !== null)
        );
    });
    private readonly submitProductFormAsync = async (): Promise<void> => {
        await this.onSubmitAsync();
    };
    protected readonly productForm = form(
        this.productFormModel,
        path => {
            const visibilityOnly = { when: this.visibilityOnly };
            disabled(path.name, visibilityOnly);
            disabled(path.barcode, visibilityOnly);
            disabled(path.brand, visibilityOnly);
            disabled(path.description, visibilityOnly);
            disabled(path.comment, visibilityOnly);
            disabled(path.productType, visibilityOnly);
            disabled(path.baseUnit, visibilityOnly);
            disabled(path.baseAmount, visibilityOnly);
            disabled(path.defaultPortionAmount, visibilityOnly);
            for (const field of PRODUCT_NUTRITION_FIELDS) {
                disabled(path[field], visibilityOnly);
            }
            required(path.name);
            validate(path.name, ({ value }) => (value().trim().length === 0 ? { kind: 'required' } : undefined));
            maxLength(path.name, PRODUCT_NAME_MAX_LENGTH);
            validate(path.barcode, ({ value }) => validateNullableMaxLength(value(), PRODUCT_BARCODE_MAX_LENGTH));
            validate(path.brand, ({ value }) => validateNullableMaxLength(value(), PRODUCT_BRAND_MAX_LENGTH));
            validate(path.description, ({ value }) => validateNullableMaxLength(value(), PRODUCT_DESCRIPTION_MAX_LENGTH));
            validate(path.comment, ({ value }) => validateNullableMaxLength(value(), PRODUCT_COMMENT_MAX_LENGTH));
            required(path.baseAmount);
            min(path.baseAmount, PRODUCT_MIN_AMOUNT);
            validate(path.baseAmount, ({ value }) =>
                validateProductNumericMaximum(value(), getProductMaxAmountForUnit(this.productFormModel().baseUnit)),
            );
            required(path.defaultPortionAmount);
            min(path.defaultPortionAmount, PRODUCT_MIN_AMOUNT);
            validate(path.defaultPortionAmount, ({ value }) =>
                validateProductNumericMaximum(value(), getProductMaxAmountForUnit(this.productFormModel().baseUnit)),
            );
            required(path.baseUnit);
            required(path.caloriesPerBase);
            min(path.caloriesPerBase, 0);
            validate(path.caloriesPerBase, ({ value }) => validateProductNumericMaximum(value(), this.getCurrentMaxCalories()));
            min(path.proteinsPerBase, 0);
            validate(path.proteinsPerBase, ({ value }) => validateProductNumericMaximum(value(), this.getCurrentMaxNutrient()));
            min(path.fatsPerBase, 0);
            validate(path.fatsPerBase, ({ value }) => validateProductNumericMaximum(value(), this.getCurrentMaxNutrient()));
            min(path.carbsPerBase, 0);
            validate(path.carbsPerBase, ({ value }) => validateProductNumericMaximum(value(), this.getCurrentMaxNutrient()));
            min(path.fiberPerBase, 0);
            validate(path.fiberPerBase, ({ value }) => validateProductNumericMaximum(value(), this.getCurrentMaxNutrient()));
            min(path.alcoholPerBase, 0);
            validate(path.alcoholPerBase, ({ value }) => validateProductNumericMaximum(value(), this.getCurrentMaxNutrient()));
            required(path.visibility);
        },
        {
            submission: {
                action: this.submitProductFormAsync,
            },
        },
    );
    protected nutritionMode: NutritionMode = 'base';
    private previousBaseUnit = this.productFormModel().baseUnit;
    private nutritionPortionBasis: number | null = null;
    private confirmedNavigation = false;
    private mutationCommitted = false;
    private leaveDecision: Promise<boolean> | null = null;

    public constructor() {
        this.nameSearch.bindProduct(
            this.product,
            computed(() => this.productForm.name().value()),
        );
        const requireNewEditor = (): void => {
            if (this.product() !== null || this.isSubmitting() || this.isDeleting() || this.photosUploading()) {
                throw new DevelopmentToolError('A ready NEW product editor is required.');
            }
        };
        connectDevelopmentScreen({
            kind: 'product-editor',
            read: () => ({
                isNew: this.product() === null,
                id: this.product()?.id ?? null,
                values: { ...this.productFormModel(), imageUrl: undefined, images: undefined },
                valid: this.productForm().valid(),
                loading: this.isSubmitting() || this.photosUploading(),
                error: this.globalError(),
                validation: {
                    name: this.productForm
                        .name()
                        .errors()
                        .map(error => error.kind),
                    calories: this.productForm
                        .caloriesPerBase()
                        .errors()
                        .map(error => error.kind),
                },
            }),
            isDirty: () => this.productForm().dirty(),
            draftSchema: PRODUCT_DEVELOPMENT_SCHEMA,
            fillDraft: draftInput => {
                requireNewEditor();
                if (this.productForm().dirty()) {
                    throw new DevelopmentToolError('Unsaved product draft exists.');
                }
                const draft = readProductDevelopmentDraft(draftInput);
                this.nutritionMode = 'base';
                this.patchProductForm(draft);
                this.productForm().markAsDirty();
            },
            clearDraft: () => {
                requireNewEditor();
                this.nutritionMode = 'base';
                this.clearSource();
                this.productForm().reset(createProductForm());
            },
        });
        this.productManageFacade.committed$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.mutationCommitted = true;
            this.productForm().reset(this.productFormModel());
        });
        this.bindFormEffects();
    }

    private bindFormEffects(): void {
        this.bindPortionNutritionEffect();
        effect(() => {
            const unit = this.productFormModel().baseUnit;
            if (unit === this.previousBaseUnit) {
                return;
            }

            this.previousBaseUnit = unit;
            untracked(() => {
                this.patchProductForm({ baseAmount: getDefaultProductBaseAmount(unit) });
            });
        });

        effect(() => {
            const currentProduct = this.product();
            if (currentProduct !== null) {
                untracked(() => {
                    this.populateForm(currentProduct);
                });
                this.appliedPrefillKey = null;
                return;
            }

            this.applyPrefillIfNeeded(this.prefill());
        });
        effect(() => {
            const { barcode } = this.productFormModel();
            untracked(() => {
                this.detachPreviousBarcode(barcode);
            });
            this.clearGlobalError();
        });
    }

    private bindPortionNutritionEffect(): void {
        effect(() => {
            const portionAmount = getProductControlNumberValue(this.productFormModel().defaultPortionAmount);
            untracked(() => {
                this.synchronizePortionNutrition(portionAmount);
            });
        });
    }

    private synchronizePortionNutrition(portionAmount = getProductControlNumberValue(this.productFormModel().defaultPortionAmount)): void {
        if (this.nutritionMode !== 'portion') {
            this.nutritionPortionBasis = null;
            return;
        }
        if (!Number.isFinite(portionAmount) || portionAmount <= 0) {
            return;
        }
        const previousBasis = this.nutritionPortionBasis;
        this.nutritionPortionBasis = portionAmount;
        if (previousBasis !== portionAmount && previousBasis !== null && previousBasis > 0) {
            this.convertNutritionControls(portionAmount / previousBasis);
        }
    }

    private applyPrefillIfNeeded(prefill: ProductManagePrefill | null): void {
        const source = prefill === null ? null : this.resolvePrefillSource(prefill);
        if (source === null || source.key === this.appliedPrefillKey || this.productForm().dirty()) {
            return;
        }

        this.appliedPrefillKey = source.key;
        if ('copyFrom' in source) {
            this.populateCopy(source.copyFrom);
            return;
        }
        if ('offProduct' in source) {
            this.prefillFromOffProduct(source.offProduct);
            return;
        }
        if ('initialName' in source) {
            this.patchProductForm({ name: source.initialName });
            return;
        }

        this.patchProductForm({ barcode: source.barcode });
        this.detachPreviousBarcode(source.barcode);
        if (prefill?.skipBarcodeLookup !== true) {
            this.lookupOpenFoodFacts(source.barcode);
        }
    }

    private resolvePrefillSource(prefill: ProductManagePrefill): ResolvedProductPrefill | null {
        if (prefill.copyFrom !== undefined) {
            return { key: `copy:${prefill.copyFrom.id}`, copyFrom: prefill.copyFrom };
        }

        const offProduct = prefill.offProduct;
        if (offProduct !== null && offProduct !== undefined) {
            return { key: `off:${offProduct.barcode}`, offProduct };
        }

        const barcode = prefill.barcode?.trim();
        if (barcode !== undefined && barcode.length > 0) {
            return { key: `barcode:${barcode}`, barcode };
        }
        const initialName = prefill.initialName?.trim() ?? '';
        return initialName.length === 0 ? null : { key: `name:${initialName}`, initialName };
    }

    protected readonly canShowDeleteButton = computed(() => {
        const currentProduct = this.product();
        return currentProduct?.isOwnedByCurrentUser === true && !this.visibilityOnly();
    });
    protected readonly manageHeaderState = computed<ProductManageHeaderState>(() => {
        const isEdit = this.product() !== null;

        return {
            titleKey: isEdit ? 'PRODUCT_MANAGE.EDIT_TITLE' : 'PRODUCT_MANAGE.ADD_TITLE',
            submitIcon: isEdit ? 'save' : 'add',
            submitLabelKey: isEdit ? 'PRODUCT_MANAGE.SAVE_BUTTON' : 'PRODUCT_MANAGE.ADD_BUTTON',
        };
    });

    protected openBarcodeScanner(): void {
        if (this.visibilityOnly()) {
            return;
        }
        const product = this.product();
        const dialog = this.fdDialogService.open<BarcodeScannerComponent, null, string | null>(BarcodeScannerComponent, { size: 'lg' });
        this.afterEditorDialogClosed(dialog).subscribe(barcode => {
            if (barcode === null || barcode === undefined || barcode.length === 0 || this.product() !== product) {
                return;
            }
            if (barcode.length > PRODUCT_BARCODE_MAX_LENGTH) {
                this.barcodeScanRejected.set(true);
                return;
            }
            this.barcodeScanRejected.set(false);
            this.lookupBarcode(barcode);
        });
    }

    protected lookupBarcode(value: string): void {
        const barcode = value.trim();
        if (barcode.length === 0 || barcode.length > PRODUCT_BARCODE_MAX_LENGTH || this.visibilityOnly()) {
            return;
        }
        this.productForm.barcode().value.set(barcode);
        this.productForm.barcode().markAsDirty();
        this.detachPreviousBarcode(barcode);
        this.lookupOpenFoodFacts(barcode);
    }

    private detachPreviousBarcode(barcode: string | null): void {
        const request = this.externalPrefill();
        if (request?.source === 'barcode' && request.barcode !== barcode) {
            this.externalPrefill.set(undefined);
        }
        // A copied product or a manually written draft is independent of the lookup.
        if (this.product() === null && this.importedBarcode !== null && this.importedBarcode !== barcode?.trim()) {
            this.synchronizePortionNutrition();
            this.clearImportedValues();
        }
    }

    private lookupOpenFoodFacts(barcode: string): void {
        if (this.product() === null) {
            this.externalPrefill.set({ source: 'barcode', barcode });
        }
    }

    protected retryUsdaDetail(): void {
        if (this.hasUsdaDetailError()) {
            this.externalPrefillResource.reload();
        }
    }

    private readExternalPrefill(request: ExternalPrefillRequest, abortSignal: AbortSignal): Observable<boolean> {
        if (request.source === 'barcode') {
            return this.externalFoodFacade.searchByBarcode(request.barcode).pipe(
                map(offProduct => {
                    if (
                        offProduct !== null &&
                        !abortSignal.aborted &&
                        this.externalPrefill() === request &&
                        this.product() === null &&
                        this.productFormModel().barcode === request.barcode
                    ) {
                        this.synchronizePortionNutrition();
                        if (this.importedFields.barcode !== request.barcode) {
                            this.clearImportedValues();
                        }
                        this.applyImportedFields({
                            ...buildOpenFoodFactsLookupPatch(this.productFormModel(), offProduct),
                            barcode: request.barcode,
                        });
                    }
                    return offProduct !== null;
                }),
            );
        }

        return this.externalFoodFacade.getUsdaFoodDetail(request.fdcId).pipe(
            map(detail => {
                if (!abortSignal.aborted && this.externalPrefill() === request && this.matchesUsdaSelection(request)) {
                    this.prefillFromUsdaFoodDetail(detail, request.name, request.unit);
                }
                return true;
            }),
        );
    }

    private matchesUsdaSelection(request: UsdaPrefillRequest): boolean {
        return this.product() === request.product && this.productFormModel().usdaFdcId === request.fdcId;
    }

    private prefillFromOffProduct(offProduct: OpenFoodFactsProduct | ProductNameSuggestion): void {
        this.clearSource();
        const patch = buildSourceProductPrefillPatch(offProduct);
        if (this.productFormModel().baseUnit !== MeasurementUnit.G && PRODUCT_NUTRITION_FIELDS.some(field => patch[field] !== undefined)) {
            this.applyMeasurementBasis(MeasurementUnit.G);
        }
        if (this.productFormModel().images !== undefined) {
            delete patch.imageUrl;
        }
        this.applyImportedFields({ barcode: null, ...patch });
    }

    private clearSource(): void {
        this.synchronizePortionNutrition();
        this.externalPrefill.set(undefined);
        this.externalPrefillResource.set(undefined);
        this.clearImportedValues();
    }

    private clearImportedValues(): void {
        this.patchProductForm(clearImportedFields(this.productFormModel(), this.importedFields, this.nutritionPortionBasis));
        this.importedFields = {};
        this.importedBarcode = null;
    }

    private applyImportedFields(patch: Partial<ProductFormValues>): void {
        this.importedFields = { ...this.importedFields, ...patch };
        this.importedBarcode = this.importedFields.barcode ?? null;
        this.patchProductForm(scaleImportedNutrition(patch, this.nutritionPortionBasis));
    }

    private prefillFromUsdaFoodDetail(detail: UsdaFoodDetail, selectedName: string, selectedUnit: ProductFormValues['baseUnit']): void {
        this.synchronizePortionNutrition();
        const draft = this.productFormModel();
        const imported = buildUsdaFoodDetailPrefillPatch(detail);
        const identity = { ...(draft.name === selectedName && { name: imported.name }), usdaFdcId: imported.usdaFdcId };
        if (
            draft.baseUnit !== imported.baseUnit &&
            (draft.baseUnit !== selectedUnit || PRODUCT_NUTRITION_FIELDS.some(field => draft[field] !== null))
        ) {
            // A USDA amount per 100 g cannot fill a volume or piece draft the user has started editing.
            this.applyImportedFields(identity);
            return;
        }

        if (draft.baseUnit !== imported.baseUnit) {
            this.applyMeasurementBasis(imported.baseUnit);
        }
        const nutrients: Partial<ProductFormValues> = {};
        for (const field of PRODUCT_NUTRITION_FIELDS) {
            const amount = imported[field];
            if (amount !== undefined && draft[field] === null) {
                nutrients[field] = amount;
            }
        }
        this.applyImportedFields({ ...identity, baseUnit: imported.baseUnit, baseAmount: imported.baseAmount, ...nutrients });
    }

    protected openAiRecognitionDialog(): void {
        if (this.visibilityOnly() || this.photosUploading() || !this.ensurePremiumAccess()) {
            return;
        }

        const product = this.product();
        const currentPhotos = this.productFormModel().images;
        const currentCover = this.productFormModel().imageUrl;
        const dialog = this.fdDialogService.open<
            ProductAiRecognitionDialogComponent,
            ProductAiDialogData,
            ProductAiRecognitionResult | null
        >(ProductAiRecognitionDialogComponent, {
            size: 'lg',
            data: {
                initialDescription: this.productFormModel().description ?? null,
                initialPhotos: currentPhotos ?? (currentCover !== null ? [currentCover] : []),
                hasExistingData: this.productForm().dirty() || product !== null || this.productFormModel().name.trim().length > 0,
            },
        });
        this.afterEditorDialogClosed(dialog).subscribe(result => {
            if (result === null || result === undefined || this.product() !== product) {
                return;
            }

            this.applyAiResult(result);
        });
    }

    private afterEditorDialogClosed<T, R>(dialog: FdUiDialogRef<T, R>): Observable<R | undefined> {
        const unregisterClose = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        return dialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef), finalize(unregisterClose));
    }

    protected async onCancelAsync(): Promise<void> {
        if (!(await this.canLeaveAsync())) {
            return;
        }
        if (this.mode() === 'dialog') {
            this.cancelled.emit();
            return;
        }

        this.confirmedNavigation = true;
        try {
            await this.navigationService.navigateToProductListAsync();
        } finally {
            this.confirmedNavigation = false;
        }
    }

    protected async copyProductAsync(): Promise<void> {
        const product = this.product();
        if (product === null || !this.visibilityOnly() || this.mode() !== 'page') {
            return;
        }
        await this.navigationService.navigateToProductAddAsync({ state: { copyFrom: product } });
    }

    protected async onDeleteProductAsync(): Promise<void> {
        const currentProduct = this.product();

        if (
            currentProduct === null ||
            !currentProduct.isOwnedByCurrentUser ||
            this.visibilityOnly() ||
            this.isDeleting() ||
            this.isSubmitting() ||
            this.photosUploading()
        ) {
            return;
        }

        const data: ConfirmDeleteDialogData = {
            title: this.translateService.instant('CONFIRM_DELETE.TITLE', {
                type: this.translateService.instant('PRODUCT_DETAIL.ENTITY_NAME'),
            }),
            message: this.translateService.instant('CONFIRM_DELETE.MESSAGE', { name: currentProduct.name }),
            name: currentProduct.name,
            entityType: this.translateService.instant('PRODUCT_DETAIL.ENTITY_NAME'),
            confirmLabel: this.translateService.instant('CONFIRM_DELETE.CONFIRM'),
            cancelLabel: this.translateService.instant('CONFIRM_DELETE.CANCEL'),
        };

        this.mutationCommitted = false;
        this.isDeleting.set(true);
        this.clearGlobalError();
        this.photoImportLimitReached.set(false);

        const result = await this.productManageFacade.deleteProductAsync(currentProduct, data);
        if (result !== 'deleted') {
            this.isDeleting.set(false);
            if (result === 'error') {
                this.setGlobalError('PRODUCT_MANAGE.DELETE_ERROR');
            }
        }
    }

    private readonly saveBlocked = computed(
        () =>
            this.isSubmitting() ||
            this.isDeleting() ||
            this.photosUploading() ||
            this.hasMixedLegacyGallery() ||
            this.barcodeLookupLoading(),
    );

    protected async onSubmitAsync(): Promise<Product | null> {
        this.detachPreviousBarcode(this.productFormModel().barcode);
        if (this.saveBlocked() || this.unitDecisionPending) {
            return null;
        }

        this.synchronizePortionNutrition();
        this.productForm().markAsTouched();

        if (this.productForm().invalid() || (!this.visibilityOnly() && this.hasCurrentPortionNutritionWarning())) {
            return null;
        }

        this.mutationCommitted = false;
        this.isSubmitting.set(true);
        this.photoImportLimitReached.set(false);
        const currentValues = this.productFormModel();
        const product = this.product();
        const productData = buildProductData(currentValues, this.nutritionMode, product ?? this.prefill()?.copyFrom);
        const nextUsdaFdcId = currentValues.usdaFdcId;

        try {
            const result = await this.productManageFacade.submitProductAsync(
                product,
                productData,
                this.shouldSkipPostSaveRedirect(),
                this.visibilityOnly()
                    ? undefined
                    : async (savedProduct: Product): Promise<void> =>
                          this.syncUsdaLinkAsync(savedProduct, nextUsdaFdcId, savedProduct.usdaFdcId ?? null),
            );
            this.handleSubmitResult(result);
            return result.product;
        } finally {
            this.isSubmitting.set(false);
        }
    }

    protected resetMeasurementBasis(unit: ProductFormValues['baseUnit']): void {
        const draft = this.productFormModel();
        if (this.visibilityOnly() || this.unitDecisionPending || unit === draft.baseUnit) {
            return;
        }
        if (
            draft.defaultPortionAmount !== getDefaultProductBaseAmount(draft.baseUnit) ||
            PRODUCT_NUTRITION_FIELDS.some(field => draft[field] !== null)
        ) {
            void this.confirmUnitChangeAsync(unit);
            return;
        }
        this.applyMeasurementBasis(unit);
        this.productForm.baseUnit().markAsDirty();
    }

    private async confirmUnitChangeAsync(unit: MeasurementUnit): Promise<void> {
        const product = this.product();
        this.unitDecisionPending = true;
        try {
            const confirmed = await this.productManageFacade.confirmDiscardChangesAsync({
                title: this.translateService.instant('PRODUCT_MANAGE.UNIT_CHANGE_TITLE'),
                message: this.translateService.instant('PRODUCT_MANAGE.UNIT_CHANGE_MESSAGE'),
                confirmLabel: this.translateService.instant('PRODUCT_MANAGE.UNIT_CHANGE_CONFIRM'),
                cancelLabel: this.translateService.instant('COMMON.CANCEL'),
                confirmIcon: 'swap_horiz',
            });
            if (confirmed && this.product() === product && !this.destroyRef.destroyed) {
                this.applyMeasurementBasis(unit);
                this.productForm.baseUnit().markAsDirty();
            }
        } finally {
            this.unitDecisionPending = false;
        }
    }

    protected applyPreset(amount: number): void {
        const draft = this.productFormModel();
        if (
            this.visibilityOnly() ||
            !Number.isFinite(amount) ||
            amount < PRODUCT_MIN_AMOUNT ||
            amount > getProductMaxAmountForUnit(draft.baseUnit) ||
            amount === draft.defaultPortionAmount
        ) {
            return;
        }
        this.productForm.defaultPortionAmount().value.set(amount);
        this.productForm.defaultPortionAmount().markAsDirty();
        this.synchronizePortionNutrition(amount);
    }

    private applyMeasurementBasis(unit: MeasurementUnit): void {
        // A new dimension has no implicit conversion for the old portion or any of its nutrient values.
        const baseAmount = getDefaultProductBaseAmount(unit);
        this.previousBaseUnit = unit;
        this.importedFields = { ...this.importedFields, ...buildResetNutritionPatch() };
        this.nutritionPortionBasis = this.nutritionMode === 'portion' ? baseAmount : null;
        this.patchProductForm({ baseUnit: unit, baseAmount, defaultPortionAmount: baseAmount, ...buildResetNutritionPatch() });
    }

    protected onNutritionModeChange(nextMode: NutritionMode): void {
        this.synchronizePortionNutrition();

        const values = this.productFormModel();
        const baseAmount = getDefaultProductBaseAmount(values.baseUnit);
        const currentPortionAmount = getProductControlNumberValue(values.defaultPortionAmount);
        const portionAmount =
            Number.isFinite(currentPortionAmount) && currentPortionAmount > 0
                ? currentPortionAmount
                : (this.nutritionPortionBasis ?? baseAmount);

        const factor = nextMode === 'portion' ? portionAmount / baseAmount : baseAmount / portionAmount;
        this.convertNutritionControls(factor);

        this.nutritionMode = nextMode;
        this.nutritionPortionBasis = nextMode === 'portion' ? portionAmount : null;
    }

    protected startProductManageTour(force = true): void {
        this.tourService.start(this.localizedTour.build(PRODUCT_MANAGE_TOUR), { force });
    }

    protected onNameQueryChange(query: string): void {
        this.nameSearch.search(query);
    }

    protected onNameSuggestionSelected(suggestion: ProductNameSuggestion): void {
        if (this.visibilityOnly()) {
            return;
        }
        if (suggestion.source === 'usda') {
            const fdcId = suggestion.usdaFdcId;
            if (fdcId === null || fdcId === undefined) {
                return;
            }

            this.clearSource();
            this.applyImportedFields({
                name: suggestion.name,
                barcode: null,
                brand: null,
                usdaFdcId: fdcId,
            });
            this.patchProductForm(buildResetNutritionPatch());
            this.nameSearch.setSelectedSuggestion(suggestion);
            this.externalPrefill.set({
                source: 'usda',
                fdcId: usdaFoodId(fdcId),
                name: suggestion.name,
                product: this.product(),
                unit: this.productFormModel().baseUnit,
            });
            return;
        }

        this.prefillFromOffProduct(suggestion);
        this.nameSearch.setSelectedSuggestion(suggestion);
    }

    private convertNutritionControls(factor: number): void {
        const patch = buildConvertedNutritionPatch(this.productFormModel(), factor);

        if (Object.keys(patch).length > 0) {
            this.patchProductForm(patch);
        }
    }

    private populateForm(product: Product): void {
        this.importedFields = buildProductFormPatch(product);
        this.importedBarcode = null;
        this.externalPrefill.set(undefined);
        this.externalPrefillResource.set(undefined);
        this.photoImportLimitReached.set(false);
        this.productForm().reset({ ...createProductForm(), ...this.importedFields });
        this.nutritionMode = 'base';
        this.nutritionPortionBasis = null;
    }

    private populateCopy(product: Product): void {
        this.populateForm(product);
        const draft = this.productFormModel();
        const name = this.translateService.instant('PRODUCT_MANAGE.COPY_NAME', { name: product.name });
        this.productFormModel.set({
            ...draft,
            name: name.slice(0, PRODUCT_NAME_MAX_LENGTH),
            visibility: ProductVisibility.Private,
            usdaFdcId: null,
            ...(!product.isOwnedByCurrentUser && { imageUrl: null, images: undefined, comment: null }),
        });
        this.productForm().markAsDirty();
    }

    private hasSelectedPortion(): boolean {
        return this.productForm.defaultPortionAmount().dirty() || this.product() !== null || this.prefill()?.copyFrom !== undefined;
    }

    private applyAiResult(result: ProductAiRecognitionResult): void {
        this.externalPrefill.set(undefined);
        this.externalPrefillResource.set(undefined);
        const values = this.productFormModel();
        const existing = values.images ?? (values.imageUrl !== null && values.imageUrl.kind !== 'empty' ? [values.imageUrl] : []);
        const ids = new Set(
            [...existing, ...(result.images ?? []), ...(result.image !== null ? [result.image] : [])].map(
                image => image.assetId ?? image.url,
            ),
        );
        const fits = ids.size <= PRODUCT_MAX_PHOTOS;
        const patch = buildAiResultPatch(values, fits ? result : { ...result, image: null, images: undefined }, this.hasSelectedPortion());
        this.patchProductForm(patch);
        this.importedBarcode = null;
        this.importedFields = {
            ...patch,
            brand: result.brand,
            name: result.name,
            baseAmount: patch.defaultPortionAmount,
            imageUrl: result.image ?? undefined,
        };
        this.photoImportLimitReached.set(!fits);
        this.productForm().markAsDirty();
        this.nutritionMode = 'portion';
        this.nutritionPortionBasis = getProductControlNumberValue(this.productFormModel().defaultPortionAmount);
    }

    private handleSubmitError(error: unknown): void {
        const status = getRecordProperty(error, 'status');
        const code = getStringProperty(getRecordProperty(error, 'error'), 'error');
        if (code === 'Product.RevisionConflict' && status === HttpStatusCode.Conflict) {
            this.setGlobalError('PRODUCT_MANAGE.REVISION_CONFLICT');
        } else if (status === HttpStatusCode.Unauthorized) {
            this.setGlobalError('FORM_ERRORS.UNAUTHORIZED');
        } else if (status === HttpStatusCode.BadRequest) {
            this.setGlobalError('FORM_ERRORS.INVALID_DATA');
        } else {
            this.setGlobalError('PRODUCT_MANAGE.SAVE_ERROR');
        }
    }

    private handleSubmitResult(result: ProductSubmitResult): void {
        if (result.error !== null) {
            if (result.product === null) {
                this.handleSubmitError(result.error);
            } else if (getRecordProperty(result.error, 'status') === HttpStatusCode.Conflict) {
                this.setGlobalError('PRODUCT_MANAGE.USDA_REVISION_CONFLICT');
            } else {
                this.setGlobalError('PRODUCT_MANAGE.USDA_SYNC_ERROR');
            }
            return;
        }
        if (result.product !== null && this.mode() === 'dialog') {
            this.saved.emit(result.product);
        }
    }

    private setGlobalError(errorKey: string): void {
        this.globalErrorKey.set(errorKey);
    }

    private clearGlobalError(): void {
        this.globalErrorKey.set(null);
    }

    private async syncUsdaLinkAsync(savedProduct: Product, nextFdcId: number | null, previousFdcId: number | null): Promise<void> {
        if (nextFdcId === previousFdcId) {
            return;
        }

        const revision = savedProduct.revision?.trim() ?? '';
        if (revision.length === 0) {
            throw new Error('Cannot change a USDA link without the saved product revision.');
        }
        if (nextFdcId !== null) {
            await firstValueFrom(this.externalFoodFacade.linkUsdaProduct(savedProduct.id, usdaFoodId(nextFdcId), revision));
            return;
        }

        await firstValueFrom(this.externalFoodFacade.unlinkUsdaProduct(savedProduct.id, revision));
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- Public editor departure contract used by the router and parent view queries.
    public async canLeaveAsync(): Promise<boolean> {
        if (this.isSubmitting()) {
            return this.mutationCommitted;
        }
        if (this.confirmedNavigation || !this.hasUnsavedChanges()) {
            return true;
        }
        if (this.isDeleting() || this.photosUploading()) {
            return false;
        }
        this.leaveDecision ??= this.confirmDiscardChangesAsync().finally(() => {
            this.leaveDecision = null;
        });
        return this.leaveDecision;
    }

    protected readonly hasUnsavedChanges = computed(() => this.productForm().dirty() || this.photosUploading());

    private async confirmDiscardChangesAsync(): Promise<boolean> {
        const data: ConfirmDeleteDialogData = {
            title: this.translateService.instant('PRODUCT_MANAGE.LEAVE_CONFIRM_TITLE'),
            message: this.translateService.instant('PRODUCT_MANAGE.LEAVE_CONFIRM_MESSAGE'),
            confirmLabel: this.translateService.instant('PRODUCT_MANAGE.LEAVE_CONFIRM_BUTTON'),
            cancelLabel: this.translateService.instant('PRODUCT_MANAGE.LEAVE_STAY_BUTTON'),
            confirmIcon: 'logout',
        };
        return this.productManageFacade.confirmDiscardChangesAsync(data);
    }

    private ensurePremiumAccess(): boolean {
        return this.productManageFacade.ensurePremiumAccess();
    }

    private shouldSkipPostSaveRedirect(): boolean {
        return this.mode() === 'dialog';
    }

    private patchProductForm(patch: Partial<ProductFormValues>): void {
        patchSignalFormModel(this.productFormModel, patch);
    }

    private getCurrentMaxCalories(): number {
        return this.getAllowedNutritionMax(getProductMaxCaloriesPerBaseForUnit(this.productFormModel().baseUnit));
    }

    private getCurrentMaxNutrient(): number {
        return this.getAllowedNutritionMax(getProductMaxNutrientPerBaseForUnit(this.productFormModel().baseUnit));
    }

    private getAllowedNutritionMax(maxPerBase: number): number {
        if (this.nutritionMode !== 'portion') {
            return maxPerBase;
        }

        return getProductMaxNutritionDisplayForUnit(maxPerBase, this.productFormModel().baseUnit);
    }

    private hasCurrentPortionNutritionWarning(): boolean {
        if (this.nutritionMode !== 'portion') {
            return false;
        }

        const values = this.productFormModel();
        const { baseUnit, defaultPortionAmount } = values;
        const maxCalories = productPortionLimit(getProductMaxCaloriesPerBaseForUnit(baseUnit), baseUnit, defaultPortionAmount);
        const maxNutrient = productPortionLimit(getProductMaxNutrientPerBaseForUnit(baseUnit), baseUnit, defaultPortionAmount);
        return (
            getProductControlNumberValue(values.caloriesPerBase) > maxCalories ||
            getProductControlNumberValue(values.proteinsPerBase) > maxNutrient ||
            getProductControlNumberValue(values.fatsPerBase) > maxNutrient ||
            getProductControlNumberValue(values.carbsPerBase) > maxNutrient ||
            getProductControlNumberValue(values.fiberPerBase) > maxNutrient ||
            getProductControlNumberValue(values.alcoholPerBase) > maxNutrient
        );
    }
}

type ResolvedProductPrefill =
    | { key: string; offProduct: OpenFoodFactsProduct }
    | { key: string; barcode: string }
    | { key: string; initialName: string }
    | { key: string; copyFrom: Product };

type ExternalPrefillRequest = { source: 'barcode'; barcode: string } | UsdaPrefillRequest;

type UsdaPrefillRequest = { source: 'usda'; fdcId: UsdaFoodId; name: string; product: Product | null; unit: ProductFormValues['baseUnit'] };

type ProductManageHeaderState = {
    titleKey: string;
    submitIcon: ProductManageSubmitIcon;
    submitLabelKey: string;
};

type ProductManageSubmitIcon = 'save' | 'add';

type ProductSubmitResult = {
    product: Product | null;
    error: HttpErrorResponse | null;
};

function validateNullableMaxLength(value: string | null, maximumLength: number): { kind: 'maxLength'; maxLength: number } | undefined {
    return value !== null && value.length > maximumLength ? { kind: 'maxLength', maxLength: maximumLength } : undefined;
}

function validateProductNumericMaximum(
    value: number | null,
    maximumAmount: number,
): { kind: 'max'; max: number } | { kind: 'invalidNumber' } | undefined {
    if (value !== null && !Number.isFinite(value)) {
        return { kind: 'invalidNumber' };
    }
    return value !== null && value > maximumAmount ? { kind: 'max', max: maximumAmount } : undefined;
}
