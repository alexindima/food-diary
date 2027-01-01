import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, linkedSignal, signal, untracked } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';

import { AiInputBarFacade } from '../../../../components/shared/ai-input-bar/ai-input-bar.facade';
import { FoodRecognitionHistoryComponent } from '../../../../components/shared/food-recognition-history/food-recognition-history';
import {
    alignAiPhotoNutrition,
    buildAiEditableItems,
    normalizeAiNutritionItemName,
    resolveAiPhotoUnitKey,
} from '../../../../shared/lib/ai-photo-edit.utils';
import { AiPhotoEditor, createAiEditId, hasReliableLocation } from '../../../../shared/lib/ai-photo-editor';
import { capitalizeFirstLetter } from '../../../../shared/lib/text-display.utils';
import type { FoodNutritionItem, FoodNutritionResponse, FoodVisionItem } from '../../../../shared/models/ai.data';
import type { FoodRecognitionJob } from '../../../../shared/models/food-recognition.data';
import type { ImageSelection } from '../../../../shared/models/image-upload.data';
import { imageSelection } from '../../../../shared/models/image-upload.data';
import type { MealAiSessionManageDto } from '../../../../shared/models/meal.data';
import type { FoodRecognitionId, ImageAssetId } from '../../../../shared/models/semantics/entity-id';
import { PrivacyConsentFacade } from '../../../../shared/privacy/privacy-consent.facade';
import { MealPhotoEditListComponent } from './meal-photo-edit-list/meal-photo-edit-list';
import { MealPhotoNutritionSummaryComponent } from './meal-photo-nutrition-summary/meal-photo-nutrition-summary';
import type {
    EditableAiItem,
    MacroSummaryItem,
    MealPhotoAnnotation,
    RecognizedItemView,
    ResolutionOptionView,
    UnitOptionView,
} from './meal-photo-recognition-dialog-lib/meal-photo-recognition-dialog.types';
import { MealPhotoResultActionsComponent } from './meal-photo-result-actions/meal-photo-result-actions';
import { MealPhotoResultTableComponent } from './meal-photo-result-table/meal-photo-result-table';
import { MealPhotoUploadPanelComponent } from './meal-photo-upload-panel/meal-photo-upload-panel';

type PhotoAiDialogData = {
    initialSelection?: ImageSelection | null;
    initialSession?: MealAiSessionManageDto | null;
    mode?: 'edit' | 'create';
};

const UNIT_OPTIONS: readonly UnitOptionView[] = [
    { value: 'g', labelKey: 'GENERAL.UNITS.G' },
    { value: 'ml', labelKey: 'GENERAL.UNITS.ML' },
    { value: 'pcs', labelKey: 'GENERAL.UNITS.PCS' },
];
const RESOLUTION_OPTIONS: readonly ResolutionOptionView[] = [
    { value: 'Accepted', labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.RESOLUTION_ACCEPTED' },
    { value: 'Rejected', labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.RESOLUTION_REJECTED' },
    { value: 'Replaced', labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.RESOLUTION_REPLACED' },
    { value: 'Split', labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.RESOLUTION_SPLIT' },
    { value: 'Merged', labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.RESOLUTION_MERGED' },
];
const NUTRITION_FRACTION_THRESHOLD = 0.01;
const PERCENT_SCALE = 100;
const PERCENT_PRECISION = 100;
const CARD_MIN_X_PERCENT = 2;
const CARD_MAX_X_PERCENT = 70;
const CARD_MIN_Y_PERCENT = 4;
const CARD_MAX_Y_PERCENT = 72;
const CARD_COLUMN_COUNT = 2;
const CARD_ROW_GAP_PERCENT = 30;

@Component({
    selector: 'fd-meal-photo-recognition-dialog',
    imports: [
        FoodRecognitionHistoryComponent,
        TranslatePipe,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiButtonComponent,
        MealPhotoUploadPanelComponent,
        MealPhotoResultActionsComponent,
        MealPhotoEditListComponent,
        MealPhotoResultTableComponent,
        MealPhotoNutritionSummaryComponent,
    ],
    templateUrl: './meal-photo-recognition-dialog.html',
    styleUrl: './meal-photo-recognition-dialog.scss',
    providers: [AiInputBarFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPhotoRecognitionDialogComponent {
    private readonly dialogData = inject<PhotoAiDialogData>(FD_UI_DIALOG_DATA, { optional: true }) ?? {};
    private readonly recognition = inject(AiInputBarFacade);
    private readonly destroyRef = inject(DestroyRef);
    private readonly privacy = inject(PrivacyConsentFacade);
    private readonly dialogRef = inject(FdUiDialogRef<MealPhotoRecognitionDialogComponent, MealAiSessionManageDto | null>, {
        optional: true,
    });

    private readonly photo = this.recognition.photo;
    private readonly original = signal(this.dialogData.initialSession);
    private readonly description = signal(this.original()?.source === 'Photo' ? (this.original()?.notes ?? null) : null);
    protected readonly sourceNotes = computed(() =>
        this.photo.operationId() === null
            ? (this.original()?.notes ?? this.description())
            : (this.description() ?? this.photo.sourceNotes()),
    );
    protected readonly canAddToMeal = computed(
        () => this.sessionNutrition() !== null && !this.isLoading() && !this.isNutritionLoading() && !this.editor.isEditing(),
    );
    protected readonly isLoading = this.photo.analyzing;
    protected readonly errorKey = this.photo.errorKey;
    protected readonly results = this.photo.results;
    protected readonly selection = signal<ImageSelection | null>(null);
    protected readonly hasAnalyzed = signal(false);
    protected readonly isNutritionLoading = this.photo.nutritionLoading;
    protected readonly nutrition = this.photo.nutrition;
    protected readonly nutritionErrorKey = this.photo.nutritionErrorKey;
    protected readonly annotationsVisible = signal(true);
    protected readonly initialSelection = signal(this.dialogData.initialSelection ?? null);
    protected readonly isEditMode = signal(this.dialogData.mode === 'edit');
    protected readonly editor = new AiPhotoEditor();
    // Keep manual resolution choices until a different, verified analysis replaces the session.
    private readonly reviewItems = linkedSignal({
        source: this.photo.operationId,
        computation: (id): EditableAiItem[] => (id === null ? [] : buildAiEditableItems(untracked(this.results), null, createAiEditId)),
    });
    protected readonly hasReview = computed(() => this.reviewItems().length > 0 || (this.hasAnalyzed() && !this.isLoading()));
    protected readonly sessionNutrition = computed(() => {
        const nutrition = this.nutrition();
        return nutrition !== null && (this.reviewItems().length > 0 || nutrition.items.length > 0) ? nutrition : null;
    });
    protected readonly unitOptions = UNIT_OPTIONS;
    protected readonly resolutionOptions = RESOLUTION_OPTIONS;
    private readonly recognizedPortions = computed(() => alignAiPhotoNutrition(this.results(), this.nutrition()));
    protected readonly resultViews = computed<RecognizedItemView[]>(() =>
        this.recognizedPortions().map(({ item }) => ({
            item,
            displayName: this.toDisplayName(item),
            amount: item.amount,
            unit: item.unit,
            unitKey: resolveAiPhotoUnitKey(item.unit),
        })),
    );
    protected readonly macroSummaryItems = computed<MacroSummaryItem[]>(() => {
        const nutrition = this.nutrition();
        if (nutrition === null) {
            return [];
        }

        return [
            this.toMacroSummaryItem('calories', 'GENERAL.NUTRIENTS.CALORIES', nutrition.calories, 'GENERAL.UNITS.KCAL'),
            this.toMacroSummaryItem('protein', 'GENERAL.NUTRIENTS.PROTEIN', nutrition.protein, 'GENERAL.UNITS.G'),
            this.toMacroSummaryItem('fat', 'GENERAL.NUTRIENTS.FAT', nutrition.fat, 'GENERAL.UNITS.G'),
            this.toMacroSummaryItem('carbs', 'GENERAL.NUTRIENTS.CARB', nutrition.carbs, 'GENERAL.UNITS.G'),
            this.toMacroSummaryItem('fiber', 'GENERAL.NUTRIENTS.FIBER', nutrition.fiber, 'GENERAL.UNITS.G'),
            this.toMacroSummaryItem('alcohol', 'GENERAL.NUTRIENTS.ALCOHOL', nutrition.alcohol, 'GENERAL.UNITS.G'),
        ];
    });
    protected readonly submitLabelKey = computed(() =>
        this.isEditMode() ? 'MEAL_MANAGE.PHOTO_AI_DIALOG.SAVE' : 'MEAL_MANAGE.PHOTO_AI_DIALOG.ADD_TO_MEAL',
    );
    protected readonly statusKey = computed(() => {
        if (this.selection() === null) {
            return null;
        }

        if (this.isLoading()) {
            return 'MEAL_MANAGE.PHOTO_AI_DIALOG.STATUS_ANALYZING';
        }

        if (this.isNutritionLoading()) {
            return 'MEAL_MANAGE.PHOTO_AI_DIALOG.STATUS_NUTRITION';
        }

        if (this.hasAnalyzed() && this.errorKey() === null && this.nutritionErrorKey() === null) {
            return 'MEAL_MANAGE.PHOTO_AI_DIALOG.STATUS_DONE';
        }

        return null;
    });
    protected readonly hasSelectionAsset = computed(() => this.selection()?.assetId !== null && this.selection()?.assetId !== undefined);
    protected readonly annotations = computed(() =>
        this.recognizedPortions().flatMap(({ item, index, nutrition }) =>
            nutrition !== null && hasReliableLocation(item)
                ? [buildMealPhotoAnnotation(item, nutrition, index, this.toDisplayName(item))]
                : [],
        ),
    );

    public constructor() {
        const session = this.dialogData.initialSession;
        if (session !== null && session !== undefined) {
            this.applyInitialSession(session);
        }
    }

    private toDisplayName(item: FoodVisionItem): string {
        const rawName = this.usableLocalName(item.nameLocal) ?? item.nameEn;
        return capitalizeFirstLetter(rawName.trim());
    }

    private usableLocalName(value: string | null | undefined): string | null {
        const trimmed = value?.trim() ?? '';
        return trimmed.length > 0 ? trimmed : null;
    }

    protected async onImageChangedAsync(selection: ImageSelection | null): Promise<void> {
        this.resetSelection(selection, null);
        if (selection?.assetId !== null && selection?.assetId !== undefined) {
            await this.runAnalysisAsync(selection.assetId);
        }
    }

    private resetSelection(selection: ImageSelection | null, description: string | null): void {
        this.recognition.clear(this.photo);
        this.original.set(undefined);
        this.selection.set(selection);
        this.description.set(description);
        this.reviewItems.set([]);
        this.editor.cancel();
        this.hasAnalyzed.set(false);
        this.annotationsVisible.set(true);
    }

    protected async onReanalyzeAsync(): Promise<void> {
        const assetId = this.selection()?.assetId;
        if (assetId === null || assetId === undefined || this.isLoading() || this.isNutritionLoading() || this.editor.isEditing()) {
            return;
        }

        await this.runAnalysisAsync(assetId);
    }

    protected async retryNutritionAsync(): Promise<void> {
        if (this.nutritionErrorKey() === null || this.isLoading() || this.isNutritionLoading() || this.editor.isEditing()) {
            return;
        }
        await this.withConsentAsync(() => {
            this.recognition.retryNutrition(this.photo);
        });
    }

    protected toggleAnnotations(): void {
        this.annotationsVisible.update(visible => !visible);
    }

    protected addToMeal(): void {
        if (!this.canAddToMeal()) {
            return;
        }
        const session = this.buildSessionPayload();
        if (session === null) {
            return;
        }
        this.dialogRef?.close(session);
    }

    protected close(): void {
        this.dialogRef?.close(null);
    }

    private buildSessionPayload(): MealAiSessionManageDto | null {
        const nutrition = this.sessionNutrition();
        if (nutrition === null) {
            return null;
        }

        return {
            imageAssetId: this.selection()?.assetId ?? null,
            imageUrl: this.selection()?.url ?? null,
            ...this.sessionMetadata(),
            notes: this.sourceNotes() ?? nutrition.notes ?? null,
            items: this.sessionItems(nutrition),
        };
    }

    private sessionMetadata(): Pick<MealAiSessionManageDto, 'source' | 'recognizedAtUtc'> {
        const original = this.photo.operationId() === null ? this.original() : null;
        return {
            source: original === null || original === undefined ? 'Photo' : original.source,
            recognizedAtUtc: this.photo.recognizedAtUtc() ?? original?.recognizedAtUtc ?? new Date().toISOString(),
        };
    }

    private sessionItems(nutrition: FoodNutritionResponse): MealAiSessionManageDto['items'] {
        const reviewItems = this.reviewItems();
        const sourceItems = reviewItems.length > 0 ? reviewItems : this.createReviewItemsFromNutrition(nutrition);
        const activeItems = sourceItems.filter(item => item.resolution !== 'Rejected');
        const portionsByItemId = new Map(alignAiPhotoNutrition(activeItems, nutrition).map(match => [match.item.id, match.nutrition]));
        return sourceItems.map(item => this.toSessionItem(item, portionsByItemId.get(item.id) ?? null));
    }

    private createReviewItemsFromNutrition(nutrition: FoodNutritionResponse): EditableAiItem[] {
        return nutrition.items.map(item => this.createReviewItemFromNutritionItem(item));
    }

    private toSessionItem(item: EditableAiItem, nutritionItem: FoodNutritionItem | null): MealAiSessionManageDto['items'][number] {
        const nutrients: Partial<FoodNutritionItem> = nutritionItem ?? {};
        return {
            nameEn: item.nameEn,
            nameLocal: item.nameLocal,
            amount: item.amount,
            unit: item.unit,
            calories: nutrients.calories ?? 0,
            proteins: nutrients.protein ?? 0,
            fats: nutrients.fat ?? 0,
            carbs: nutrients.carbs ?? 0,
            fiber: nutrients.fiber ?? 0,
            alcohol: nutrients.alcohol ?? 0,
            confidence: item.confidence,
            resolution: item.resolution,
        };
    }

    private createReviewItemFromNutritionItem(item: FoodNutritionResponse['items'][number]): EditableAiItem {
        const match = this.findVisionMatch(item.name);
        return {
            id: createAiEditId(),
            name: this.resolveReviewItemName(match, item.name),
            nameEn: this.resolveReviewItemNameEn(match, item.name),
            nameLocal: this.resolveReviewItemNameLocal(match),
            amount: item.amount,
            unit: item.unit,
            confidence: this.resolveReviewItemConfidence(match),
            resolution: 'Accepted',
        };
    }

    private resolveReviewItemName(match: FoodVisionItem | null, fallback: string): string {
        return this.usableLocalName(match?.nameLocal) ?? match?.nameEn ?? fallback;
    }

    private resolveReviewItemNameEn(match: FoodVisionItem | null, fallback: string): string {
        return match?.nameEn ?? fallback;
    }

    private resolveReviewItemNameLocal(match: FoodVisionItem | null): string | null {
        return this.usableLocalName(match?.nameLocal);
    }

    private resolveReviewItemConfidence(match: FoodVisionItem | null): number {
        return match?.confidence ?? 1;
    }

    private findVisionMatch(name: string | null | undefined): FoodVisionItem | null {
        const normalized = normalizeAiNutritionItemName(name);
        if (normalized.length === 0) {
            return null;
        }

        return (
            this.results().find(
                item =>
                    normalizeAiNutritionItemName(item.nameEn) === normalized || normalizeAiNutritionItemName(item.nameLocal) === normalized,
            ) ?? null
        );
    }

    protected async onResumeRecognitionAsync(job: FoodRecognitionJob): Promise<void> {
        this.resetSelection(imageSelection(job.imageUrl, job.imageAssetId), job.description);
        await this.runAnalysisAsync(job.imageAssetId, job.id);
    }

    private async runAnalysisAsync(assetId: ImageAssetId, jobId?: FoodRecognitionId): Promise<void> {
        await this.withConsentAsync(() => {
            this.hasAnalyzed.set(true);
            if (jobId === undefined) {
                this.recognition.analyzePhoto(assetId, this.description());
            } else {
                this.recognition.resumePhoto(jobId);
            }
        });
    }

    private async withConsentAsync(action: () => void): Promise<void> {
        this.isLoading.set(true);
        this.errorKey.set(null);
        const selection = this.selection();
        const allowed = await this.privacy.ensureHealthConsentAsync(true);
        if (this.destroyRef.destroyed || this.selection() !== selection) {
            return;
        }
        this.isLoading.set(false);
        if (allowed) {
            action();
        } else if (this.privacy.failed()) {
            this.errorKey.set(this.privacy.needsReload() ? 'PRIVACY_CHOICES.RELOAD' : 'PRIVACY_CHOICES.ERROR');
        }
    }

    protected startEditing(): void {
        this.editor.start(this.results(), this.nutrition(), this.reviewItems());
    }

    protected applyEditing(): void {
        const edit = this.editor.apply(this.nutrition());
        if (edit === null) {
            return;
        }

        this.reviewItems.set(edit.review);
        this.hasAnalyzed.set(true);
        if (edit.items.length === 0 && edit.review.length > 0) {
            // Rejected rows remain part of the review and contribute no nutrients.
            this.results.set([]);
            this.nutrition.set(this.buildNutritionFromSession([]));
            this.nutritionErrorKey.set(null);
            return;
        }
        this.recognition.setEditResult(this.photo, edit.items, edit.nutrition);
    }

    protected applyEditAction(): void {
        if (this.editor.isEditing()) {
            this.applyEditing();
            return;
        }

        this.startEditing();
    }

    private applyInitialSession(session: MealAiSessionManageDto): void {
        const image = imageSelection(session.imageUrl, session.imageAssetId);
        this.selection.set(image.kind === 'empty' ? null : image);
        this.results.set(
            session.items
                .filter(item => item.resolution !== 'Rejected')
                .map(item => ({
                    nameEn: item.nameEn,
                    nameLocal: this.usableLocalName(item.nameLocal),
                    amount: item.amount,
                    unit: item.unit,
                    confidence: item.confidence ?? 1,
                })),
        );
        this.reviewItems.set(
            session.items.map(item => {
                const nameLocal = this.usableLocalName(item.nameLocal);
                return {
                    id: createAiEditId(),
                    name: nameLocal ?? item.nameEn,
                    nameEn: item.nameEn,
                    nameLocal,
                    amount: item.amount,
                    unit: item.unit,
                    confidence: item.confidence ?? 1,
                    resolution: this.normalizeResolution(item.resolution),
                };
            }),
        );
        this.hasAnalyzed.set(true);
        this.isLoading.set(false);
        this.errorKey.set(null);
        this.nutritionErrorKey.set(null);
        this.isNutritionLoading.set(false);
        this.nutrition.set(this.buildNutritionFromSession(session.items));
    }

    private buildNutritionFromSession(items: MealAiSessionManageDto['items']): FoodNutritionResponse {
        const activeItems = items.filter(item => item.resolution !== 'Rejected');
        const totals = activeItems.reduce(
            (acc, item) => ({
                calories: acc.calories + item.calories,
                protein: acc.protein + item.proteins,
                fat: acc.fat + item.fats,
                carbs: acc.carbs + item.carbs,
                fiber: acc.fiber + item.fiber,
                alcohol: acc.alcohol + item.alcohol,
            }),
            { calories: 0, protein: 0, fat: 0, carbs: 0, fiber: 0, alcohol: 0 },
        );

        return {
            ...totals,
            items: activeItems.map(item => ({
                name: this.usableLocalName(item.nameLocal) ?? item.nameEn,
                amount: item.amount,
                unit: item.unit,
                calories: item.calories,
                protein: item.proteins,
                fat: item.fats,
                carbs: item.carbs,
                fiber: item.fiber,
                alcohol: item.alcohol,
            })),
        };
    }

    private normalizeResolution(value?: string | null): EditableAiItem['resolution'] {
        if (
            value === 'Candidate' ||
            value === 'Accepted' ||
            value === 'Replaced' ||
            value === 'Rejected' ||
            value === 'Split' ||
            value === 'Merged'
        ) {
            return value;
        }

        return 'Accepted';
    }

    private toMacroSummaryItem(key: MacroSummaryItem['key'], labelKey: string, value: number, unitKey: string): MacroSummaryItem {
        const hasFraction = Math.abs(value % 1) > NUTRITION_FRACTION_THRESHOLD;
        return {
            key,
            labelKey,
            value,
            unitKey,
            numberFormat: hasFraction ? '1.1-1' : '1.0-0',
        };
    }
}

function buildMealPhotoAnnotation(
    item: FoodVisionItem & { centerX: number; centerY: number },
    nutrition: FoodNutritionResponse['items'][number],
    index: number,
    name: string,
): MealPhotoAnnotation {
    const centerX = toPercentage(item.centerX);
    const centerY = toPercentage(item.centerY);
    return {
        id: `${item.nameEn}-${index}`,
        name,
        amount: item.amount,
        unit: item.unit,
        centerX,
        centerY,
        cardX: index % CARD_COLUMN_COUNT === 0 ? CARD_MIN_X_PERCENT : CARD_MAX_X_PERCENT,
        cardY: Math.min(CARD_MIN_Y_PERCENT + Math.floor(index / CARD_COLUMN_COUNT) * CARD_ROW_GAP_PERCENT, CARD_MAX_Y_PERCENT),
        calories: Math.round(nutrition.calories),
        protein: Math.round(nutrition.protein),
        fat: Math.round(nutrition.fat),
        carbs: Math.round(nutrition.carbs),
    };
}

function toPercentage(value: number): number {
    return Math.round(value * PERCENT_SCALE * PERCENT_PRECISION) / PERCENT_PRECISION;
}
