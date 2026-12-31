import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled as disabledRule, form, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogHeaderDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-header.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';
import { catchError, firstValueFrom, map, of, type Subscription } from 'rxjs';

import { AiConsentDialogComponent } from '../../../../components/shared/ai-consent-dialog/ai-consent-dialog';
import { FoodRecognitionHistoryComponent } from '../../../../components/shared/food-recognition-history/food-recognition-history';
import { AI_CONSENT_ERROR_KEY } from '../../../../shared/lib/ai-consent-error.utils';
import { getAiTrialQuotaErrorKey } from '../../../../shared/lib/ai-quota-error.utils';
import { UserFacade } from '../../../../shared/lib/user.facade';
import type { FoodNutritionResponse, FoodVisionItem, FoodVisionResponse, ProductLabel } from '../../../../shared/models/ai.data';
import type { FoodRecognitionJob } from '../../../../shared/models/food-recognition.data';
import type { ImageSelection } from '../../../../shared/models/image-upload.data';
import { imageSelection } from '../../../../shared/models/image-upload.data';
import type { FoodRecognitionId, ImageAssetId } from '../../../../shared/models/semantics/entity-id';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { acceptCurrentResourceResult } from '../../../../shared/state/resource-result';
import { ProductAiRecognitionFacade } from '../../lib/product-ai-recognition.facade';
import { ProductAiRecognitionActionsComponent } from './product-ai-recognition-actions';
import type { ProductAiDialogData, ProductAiRecognitionResult } from './product-ai-recognition-dialog.types';
import {
    buildProductAiRecognitionModelFromNutrition,
    buildProductAiRecognitionResult,
    buildProductLabelFormModel,
    createProductAiRecognitionFormModel,
    getProductRecognitionItemName,
    isProductAiRecognitionModelValid,
    mapAiNutritionErrorKey,
    mapAiRecognitionErrorKey,
    normalizeItemsForNutrition,
} from './product-ai-recognition-lib/product-ai-recognition.helpers';
import { ProductAiRecognitionResultComponent } from './product-ai-recognition-result/product-ai-recognition-result';
import { ProductAiRecognitionStatusComponent } from './product-ai-recognition-status';
import { ProductRecognitionPhotosComponent } from './product-recognition-photos/product-recognition-photos';
import { ProductRecognitionReviewComponent } from './product-recognition-review';

@Component({
    selector: 'fd-product-ai-recognition-dialog',
    imports: [
        FoodRecognitionHistoryComponent,
        FormField,
        TranslatePipe,
        FdUiDialogComponent,
        FdUiHintDirective,
        FdUiDialogHeaderDirective,
        FdUiDialogFooterDirective,
        FdUiButtonComponent,
        FdUiTextareaComponent,
        ProductRecognitionPhotosComponent,
        ProductRecognitionReviewComponent,
        ProductAiRecognitionResultComponent,
        ProductAiRecognitionActionsComponent,
        ProductAiRecognitionStatusComponent,
    ],
    templateUrl: './product-ai-recognition-dialog.html',
    styleUrl: './product-ai-recognition-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductAiRecognitionDialogComponent {
    private readonly dialogData = inject<ProductAiDialogData>(FD_UI_DIALOG_DATA, { optional: true }) ?? {};
    private readonly dialogRef = inject(FdUiDialogRef<ProductAiRecognitionDialogComponent, ProductAiRecognitionResult | null>, {
        optional: true,
    });
    private readonly productAiRecognitionFacade = inject(ProductAiRecognitionFacade);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly user = inject(UserFacade);
    private readonly destroyRef = inject(DestroyRef);
    protected readonly isMobile = inject(ViewportService).isMobile;
    private analysisSubscription: Subscription | null = null;
    private nutritionSubscription: Subscription | null = null;
    protected readonly historyOpen = signal(false);
    protected readonly recognitionCount = signal(0);
    protected readonly isLoading = signal(false);
    protected readonly isNutritionLoading = signal(false);
    protected readonly hasAnalyzed = signal(false);
    protected readonly errorKey = signal<string | null>(null);
    protected readonly consentRequired = computed(() => this.errorKey() === AI_CONSENT_ERROR_KEY);
    protected readonly reviewingConsent = signal(false);
    protected readonly consentSaveFailed = signal(false);
    protected readonly nutritionErrorKey = signal<string | null>(null);
    protected readonly useAsCover = signal(false);
    protected readonly replacementAccepted = signal(false);
    protected readonly hasExistingData = this.dialogData.hasExistingData ?? false;
    protected readonly isBusy = computed(() => this.isLoading() || this.isNutritionLoading());
    protected readonly photoUploading = signal(false);
    protected readonly photos = signal<ImageSelection[]>(
        (this.dialogData.initialPhotos ?? []).filter(
            photo => (photo.url?.trim().length ?? 0) > 0 || (photo.assetId?.trim().length ?? 0) > 0,
        ),
    );
    private readonly defaultCover = computed(() => this.photos()[0] ?? null);
    protected readonly hasOriginalPhotos = this.photos().length > 0;
    protected readonly cover = signal<ImageSelection | null>(this.defaultCover());
    protected readonly requestedCover = computed(() => (this.useAsCover() ? this.cover() : null));
    protected readonly editorPhotos = computed(() => {
        const cover = this.requestedCover();
        const photos = this.photos();
        return cover === null || photos[0] === cover ? photos : [cover, ...photos.filter(photo => photo !== cover)];
    });
    protected readonly productLabel = signal<ProductLabel | null>(null);
    protected readonly hasResult = computed(() => this.productLabel() !== null || this.nutrition() !== null);
    protected readonly titleKey = computed(() =>
        this.productLabel() !== null ? 'PRODUCT_AI_DIALOG.REVIEW_TITLE' : 'PRODUCT_AI_DIALOG.TITLE',
    );
    private readonly uploadedAssetIds = computed(() =>
        this.photos()
            .map(({ assetId }) => assetId)
            .filter((assetId): assetId is ImageAssetId => assetId !== null && assetId.trim().length > 0),
    );
    // Choosing a different product cover must not change the recognition primary.
    private readonly primaryAnalysisAssetId = signal(this.uploadedAssetIds().at(0) ?? null);
    private readonly availableAnalysisAssetId = computed(() =>
        this.isBusy() || this.photoUploading() ? null : this.primaryAnalysisAssetId(),
    );
    protected readonly results = signal<FoodVisionItem[]>([]);
    protected readonly nutrition = signal<FoodNutritionResponse | null>(null);
    protected readonly descriptionModel = signal({ description: this.dialogData.initialDescription ?? '' });
    protected readonly descriptionForm = form(this.descriptionModel, path => {
        disabledRule(path.description, { when: () => this.isLoading() || this.isNutritionLoading() });
    });
    protected readonly resultFormModel = signal(createProductAiRecognitionFormModel());
    protected readonly resultForm = form(this.resultFormModel);

    protected readonly reviewHint = computed(() => {
        if (!this.hasResult()) {
            return null;
        }
        return this.productLabel() !== null ? 'PRODUCT_AI_DIALOG.LABEL_REVIEW_HINT' : 'PRODUCT_AI_DIALOG.REVIEW_HINT';
    });
    protected readonly statusKey = computed(() => {
        if (this.photos().length === 0) {
            return null;
        }
        if (this.isLoading()) {
            return 'PRODUCT_AI_DIALOG.STATUS_ANALYZING';
        }
        if (this.isNutritionLoading()) {
            return 'PRODUCT_AI_DIALOG.STATUS_NUTRITION';
        }
        if (this.hasResult()) {
            return 'PRODUCT_AI_DIALOG.STATUS_DONE';
        }
        return null;
    });
    private readonly validResultModel = computed(() => {
        const model = this.resultFormModel();
        return isProductAiRecognitionModelValid(model) ? model : null;
    });
    private readonly applicableResultModel = computed(() =>
        this.hasResult() && !this.isBusy() && !this.photoUploading() && (!this.hasExistingData || this.replacementAccepted())
            ? this.validResultModel()
            : null,
    );
    protected readonly isResultValid = computed(() => this.validResultModel() !== null);
    protected readonly canApply = computed(() => this.applicableResultModel() !== null);
    protected readonly isEmpty = computed(
        () =>
            this.hasAnalyzed() &&
            !this.isBusy() &&
            this.errorKey() === null &&
            this.nutritionErrorKey() === null &&
            this.results().length === 0 &&
            !this.hasResult(),
    );
    protected readonly isAnalyzeDisabled = computed(() => this.availableAnalysisAssetId() === null);
    protected readonly analyzeDisabledReason = computed(() => {
        if (this.primaryAnalysisAssetId() === null) {
            return 'DISABLED_HINTS.IMAGE_REQUIRED';
        }

        if (this.isBusy() || this.photoUploading()) {
            return 'DISABLED_HINTS.OPERATION_BUSY';
        }

        return null;
    });
    protected readonly notices = computed(() =>
        [
            this.isBusy() ? 'PRODUCT_AI_DIALOG.PROCESSING_HINT' : null,
            this.isEmpty() ? 'PRODUCT_AI_DIALOG.EMPTY' : null,
            this.errorKey(),
            this.nutritionErrorKey(),
        ].filter((key): key is string => key !== null),
    );
    protected readonly itemNames = computed(() =>
        this.results()
            .map(getProductRecognitionItemName)
            .filter(name => name.length > 0),
    );
    protected onPhotosChanged(photos: ImageSelection[]): void {
        this.photos.set(photos);
        const uploadedAssetIds = this.uploadedAssetIds();
        const primaryAssetId = this.primaryAnalysisAssetId();
        this.primaryAnalysisAssetId.set(uploadedAssetIds.find(assetId => assetId === primaryAssetId) ?? uploadedAssetIds.at(0) ?? null);
        const cover = this.cover();
        const matchingCover =
            cover === null ? null : (photos.find(photo => (photo.assetId ?? photo.url) === (cover.assetId ?? cover.url)) ?? null);
        this.cover.set(matchingCover);
        if (matchingCover === null) {
            this.useAsCover.set(false);
        }
        this.analysisSubscription?.unsubscribe();
        this.nutritionSubscription?.unsubscribe();
        this.isLoading.set(false);
        this.isNutritionLoading.set(false);
        this.productLabel.set(null);
        this.replacementAccepted.set(false);
        this.errorKey.set(null);
        this.nutritionErrorKey.set(null);
        this.results.set([]);
        this.nutrition.set(null);
        this.hasAnalyzed.set(false);
    }

    protected onCoverChanged(photo: ImageSelection | null): void {
        if (photo !== null) {
            const photoKey = photo.assetId ?? photo.url;
            this.photos.update(photos => [photo, ...photos.filter(item => (item.assetId ?? item.url) !== photoKey)]);
        }
        this.cover.set(photo);
        this.useAsCover.set(photo !== null);
    }

    protected onReviewCoverChanged(photo: ImageSelection | null): void {
        // The review strip keeps the source order even when a new cover is requested.
        this.cover.set(photo ?? this.defaultCover());
        this.useAsCover.set(photo !== null);
    }

    protected startAnalysis(): void {
        this.runAnalysisFlow();
    }

    protected async reviewConsentAsync(): Promise<void> {
        if (this.reviewingConsent()) {
            return;
        }
        this.reviewingConsent.set(true);
        this.consentSaveFailed.set(false);
        try {
            await this.requestConsentAsync();
        } catch {
            if (!this.destroyRef.destroyed) {
                this.consentSaveFailed.set(true);
            }
        } finally {
            this.reviewingConsent.set(false);
        }
    }

    private async requestConsentAsync(): Promise<void> {
        const dialog = this.dialogs.open<AiConsentDialogComponent, never, boolean>(AiConsentDialogComponent, {
            size: 'lg',
            disableClose: true,
        });
        const unregister = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        const accepted = await firstValueFrom(dialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)), {
            defaultValue: false,
        }).finally(unregister);
        if (accepted === true && !this.destroyRef.destroyed) {
            await firstValueFrom(this.user.acceptAiConsent().pipe(takeUntilDestroyed(this.destroyRef)));
            this.errorKey.set(null);
        }
    }

    protected refineRecognition(): void {
        this.productLabel.set(null);
        this.nutrition.set(null);
        this.results.set([]);
        this.hasAnalyzed.set(false);
        this.replacementAccepted.set(false);
        this.errorKey.set(null);
        this.nutritionErrorKey.set(null);
    }

    protected reanalyze(): void {
        this.runAnalysisFlow();
    }

    private runAnalysisFlow(): void {
        const assetId = this.availableAnalysisAssetId();
        if (assetId === null) {
            return;
        }

        this.runAnalysis(assetId);
    }

    protected apply(): void {
        const model = this.applicableResultModel();
        if (model === null) {
            return;
        }

        const result = buildProductAiRecognitionResult({
            model,
            selection: this.useAsCover() ? (this.cover() ?? this.defaultCover()) : null,
            description: null,
        });

        this.dialogRef?.close({ ...result, images: this.photos() });
    }

    protected close(): void {
        this.dialogRef?.close(null);
    }

    protected onResumeRecognition(job: FoodRecognitionJob): void {
        this.historyOpen.set(false);
        this.useAsCover.set(false);
        this.replacementAccepted.set(false);
        const selection = imageSelection(job.imageUrl, job.imageAssetId);
        this.photos.set([selection, ...(job.additionalImages ?? []).map(image => imageSelection(image.imageUrl, image.imageAssetId))]);
        this.primaryAnalysisAssetId.set(job.imageAssetId);
        this.cover.set(null);
        this.productLabel.set(null);
        this.descriptionModel.set({ description: job.description ?? '' });
        this.runAnalysis(job.imageAssetId, job.id);
    }

    private runAnalysis(assetId: ImageAssetId, jobId?: FoodRecognitionId): void {
        this.resetAnalysisState();
        this.subscribeToAnalysis(assetId, jobId);
    }

    private resetAnalysisState(): void {
        this.analysisSubscription?.unsubscribe();
        this.nutritionSubscription?.unsubscribe();
        this.isLoading.set(true);
        this.isNutritionLoading.set(false);
        this.results.set([]);
        this.nutritionErrorKey.set(null);
        this.errorKey.set(null);
        this.nutrition.set(null);
        this.hasAnalyzed.set(false);
        this.productLabel.set(null);
        this.replacementAccepted.set(false);
    }

    private subscribeToAnalysis(assetId: ImageAssetId, jobId?: FoodRecognitionId): void {
        this.analysisSubscription = (
            jobId === undefined
                ? this.productAiRecognitionFacade.analyzeFoodImage({
                      imageAssetId: assetId,
                      isProductLabel: true,
                      additionalImageAssetIds: this.uploadedAssetIds().filter(id => id !== assetId),
                      description: this.getDescription(),
                  })
                : this.productAiRecognitionFacade.resumeRecognition(jobId)
        )
            .pipe(
                catchError((err: unknown) => {
                    this.errorKey.set(mapAiRecognitionErrorKey(err));
                    return of(null);
                }),
            )
            .subscribe(response => {
                this.applyRecognitionResponse(response);
            });
    }

    private applyRecognitionResponse(response: FoodVisionResponse | null): void {
        this.isLoading.set(false);
        this.hasAnalyzed.set(true);
        if (response === null) {
            return;
        }
        if (response.productLabel !== null && response.productLabel !== undefined) {
            this.productLabel.set(response.productLabel);
            this.resultFormModel.set(buildProductLabelFormModel(response.productLabel));
            return;
        }
        const items = response.items;
        this.results.set(items);
        if (response.recognition !== undefined) {
            const nutrition = response.recognition.nutrition;
            this.nutrition.set(nutrition);
            if (nutrition !== null) {
                this.resultFormModel.set(buildProductAiRecognitionModelFromNutrition(items, nutrition));
            }
            this.nutritionErrorKey.set(
                getAiTrialQuotaErrorKey(response.recognition.errorCode) ??
                    (response.recognition.errorCode === null ? null : 'PRODUCT_AI_DIALOG.NUTRITION_ERROR'),
            );
        } else if (items.length > 0) {
            this.runNutrition(items);
        }
    }

    private runNutrition(items: FoodVisionItem[]): void {
        this.isNutritionLoading.set(true);
        this.nutritionErrorKey.set(null);
        const normalizedItems = normalizeItemsForNutrition(items);
        this.nutritionSubscription?.unsubscribe();
        this.nutritionSubscription = this.productAiRecognitionFacade
            .calculateNutrition({ items: normalizedItems })
            .pipe(
                catchError((err: unknown) => {
                    this.nutritionErrorKey.set(mapAiNutritionErrorKey(err));
                    return of(null);
                }),
            )
            .subscribe(response => {
                this.isNutritionLoading.set(false);
                if (response === null) {
                    return;
                }
                this.nutrition.set(response);
                this.resultFormModel.set(buildProductAiRecognitionModelFromNutrition(items, response));
            });
    }

    private getDescription(): string | null {
        const value = this.descriptionModel().description.trim();
        return value.length > 0 ? value : null;
    }

    public constructor() {
        const countRequest = computed(() => (this.historyOpen() || this.isBusy() ? undefined : true));
        rxResource({
            params: countRequest,
            stream: resource =>
                this.productAiRecognitionFacade.recognitionCount().pipe(
                    catchError(() => of(0)),
                    map(
                        acceptCurrentResourceResult(resource, countRequest, count => {
                            this.recognitionCount.set(count);
                        }),
                    ),
                ),
        });
        this.destroyRef.onDestroy(() => {
            this.analysisSubscription?.unsubscribe();
            this.nutritionSubscription?.unsubscribe();
        });
    }
}
