import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { alignAiPhotoNutrition, resolveAiPhotoUnitKey } from '../../../../shared/lib/ai-photo-edit.utils';
import { AiPhotoEditor, hasReliableLocation } from '../../../../shared/lib/ai-photo-editor';
import { formatDateInputValue, formatTimeInputValue } from '../../../../shared/lib/local-date.utils';
import { normalizeSatietyLevel } from '../../../../shared/lib/satiety-level.utils';
import type { FoodNutritionResponse, FoodVisionItem } from '../../../../shared/models/ai.data';
import { profileInputFields } from '../../../../shared/platform/profile-instant';
import type { AiInputBarMealDetails } from '../ai-input-bar.types';
import { AiPhotoDetailsPanelComponent } from './ai-photo-details-panel/ai-photo-details-panel';
import { AiPhotoEditListComponent } from './ai-photo-edit-list/ai-photo-edit-list';
import { AiPhotoPreviewComponent } from './ai-photo-preview/ai-photo-preview';
import { AiPhotoProductsHeaderComponent } from './ai-photo-products-header';
import { AiPhotoResultActionsComponent } from './ai-photo-result-actions/ai-photo-result-actions';
import { AiPhotoResultHeaderComponent } from './ai-photo-result-header';
import { fitAiPhotoAnnotationLayout, optimizeAiPhotoAnnotationLayout } from './ai-photo-result-lib/ai-photo-annotation-layout';
import type {
    AiDetailsToggleView,
    AiEditActionView,
    AiEditUnitOption,
    AiPhotoAnnotation,
    AiPhotoEditApplied,
    AiResultRow,
} from './ai-photo-result-lib/ai-photo-result.types';
import { AiPhotoResultRowsComponent } from './ai-photo-result-rows/ai-photo-result-rows';

const PERCENT_SCALE = 100;

type AiPhotoResultDialogState = {
    initialMealInstant?: Date | null;
    initialMealTimeZone?: string;
    imageUrl: () => string | null;
    submitLabelKey: () => string;
    showDetails: () => boolean;
    results: () => FoodVisionItem[];
    isAnalyzing: () => boolean;
    isPreparing: () => boolean;
    isNutritionLoading: () => boolean;
    nutrition: () => FoodNutritionResponse | null;
    errorKey: () => string | null;
    nutritionErrorKey: () => string | null;
    isProcessing: () => boolean;
};

@Component({
    selector: 'fd-ai-photo-result',
    imports: [
        TranslatePipe,
        AiPhotoProductsHeaderComponent,
        AiPhotoResultHeaderComponent,
        AiPhotoPreviewComponent,
        AiPhotoResultActionsComponent,
        AiPhotoEditListComponent,
        AiPhotoResultRowsComponent,
        AiPhotoDetailsPanelComponent,
    ],
    templateUrl: './ai-photo-result.html',
    styleUrl: './ai-photo-result.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AiPhotoResultComponent {
    private readonly translateService = inject(TranslateService);
    private readonly dialogState = inject<AiPhotoResultDialogState | null>(FD_UI_DIALOG_DATA, { optional: true });

    protected readonly activeLang = injectCurrentLanguage();
    private readonly unitOptions = ['g', 'ml', 'pcs'] as const;

    public readonly initialMealInstant = input<Date | null>(null);
    public readonly initialMealTimeZone = input<string>();
    public readonly titleKey = input<string>('MEAL_MANAGE.PHOTO_AI_DIALOG.RESULTS_TITLE');
    public readonly imageUrl = input<string | null>(null);
    public readonly sourceText = input<string | null>(null);
    public readonly sourceTextLabelKey = input<string>('AI_INPUT_BAR.TEXT_PREVIEW_LABEL');
    public readonly submitLabelKey = input<string>('AI_INPUT_BAR.ADD_ACTION');
    public readonly showDetails = input(false);
    public readonly results = input<FoodVisionItem[]>([]);
    public readonly isAnalyzing = input(false);
    public readonly isPreparing = input(false);
    public readonly isNutritionLoading = input(false);
    public readonly nutrition = input<FoodNutritionResponse | null>(null);
    public readonly errorKey = input<string | null>(null);
    public readonly nutritionErrorKey = input<string | null>(null);
    public readonly isProcessing = input(false);

    protected readonly resolvedImageUrl = computed(() => this.dialogState?.imageUrl() ?? this.imageUrl());
    protected readonly resolvedSubmitLabelKey = computed(() => this.dialogState?.submitLabelKey() ?? this.submitLabelKey());
    protected readonly resolvedShowDetails = computed(() => this.dialogState?.showDetails() ?? this.showDetails());
    protected readonly resolvedResults = computed(() => this.dialogState?.results() ?? this.results());
    protected readonly resolvedIsAnalyzing = computed(() => this.dialogState?.isAnalyzing() ?? this.isAnalyzing());
    protected readonly resolvedIsPreparing = computed(() => this.dialogState?.isPreparing() ?? this.isPreparing());
    protected readonly resolvedIsNutritionLoading = computed(() => this.dialogState?.isNutritionLoading() ?? this.isNutritionLoading());
    protected readonly resolvedNutrition = computed(() => this.dialogState?.nutrition() ?? this.nutrition());
    protected readonly resolvedErrorKey = computed(() => this.dialogState?.errorKey() ?? this.errorKey());
    protected readonly resolvedNutritionErrorKey = computed(() => this.dialogState?.nutritionErrorKey() ?? this.nutritionErrorKey());
    protected readonly resolvedIsProcessing = computed(() => this.dialogState?.isProcessing() ?? this.isProcessing());

    public readonly dismissed = output();
    public readonly addToMeal = output<AiInputBarMealDetails>();
    public readonly editApplied = output<AiPhotoEditApplied>();
    public readonly reanalyzeRequested = output();

    protected readonly showProducts = computed(
        () => Boolean(this.resolvedImageUrl()) || (!this.resolvedIsAnalyzing() && this.resolvedResults().length > 0),
    );
    protected readonly editor = new AiPhotoEditor();
    protected readonly isDetailsExpanded = signal(false);
    protected readonly detailsOpen = computed(
        () => Boolean(this.resolvedImageUrl()) && this.resolvedShowDetails() && this.isDetailsExpanded() && !this.editor.isEditing(),
    );
    protected readonly isPortraitImage = signal(false);
    protected readonly hasOutsideCardSpace = signal(false);
    private readonly useOutsideCardLayout = computed(() => this.isPortraitImage() && this.hasOutsideCardSpace());
    protected readonly annotationsVisible = signal(true);
    protected readonly selectedAnnotationId = signal<string | null>(null);
    private readonly defaultInstant = linkedSignal({
        source: () => this.dialogState?.initialMealInstant ?? this.initialMealInstant(),
        computation: instant => instant ?? new Date(),
    });
    private readonly profileClock = computed(() => {
        const zone = this.dialogState?.initialMealTimeZone ?? this.initialMealTimeZone();
        return zone === undefined ? undefined : { zone, original: this.defaultInstant() };
    });
    private readonly defaultFields = computed(() => {
        const clock = this.profileClock();
        return clock === undefined
            ? { date: formatDateInputValue(this.defaultInstant()), time: formatTimeInputValue(this.defaultInstant()) }
            : profileInputFields(clock.original, clock.zone);
    });
    protected readonly detailsDate = linkedSignal(() => this.defaultFields().date);
    protected readonly detailsTime = linkedSignal(() => this.defaultFields().time);
    protected readonly detailsComment = signal('');
    protected readonly preMealSatietyLevel = signal<number | null>(null);
    protected readonly postMealSatietyLevel = signal<number | null>(null);
    private readonly recognizedPortions = computed(() => alignAiPhotoNutrition(this.resolvedResults(), this.resolvedNutrition()));
    protected readonly resultRows = computed<AiResultRow[]>(() =>
        this.recognizedPortions().map(({ item, index, nutrition }) => ({
            key: item.nameEn,
            annotationId: nutrition !== null && hasReliableLocation(item) ? `${item.nameEn}-${index}` : null,
            displayName: this.resolveDisplayName(item),
            amountLabel: this.resolveAmountLabel(item),
            calories: nutrition?.calories ?? null,
        })),
    );
    protected readonly annotations = computed<AiPhotoAnnotation[]>(() => {
        const annotations = this.recognizedPortions().flatMap(({ item, index, nutrition }) => {
            if (nutrition === null || !hasReliableLocation(item)) {
                return [];
            }
            const centerX = item.centerX * PERCENT_SCALE;
            const centerY = item.centerY * PERCENT_SCALE;
            return [
                {
                    id: `${item.nameEn}-${index}`,
                    name: this.resolveDisplayName(item),
                    amountLabel: this.resolveAmountLabel(item),
                    centerX,
                    centerY,
                    cardX: 0,
                    cardY: 0,
                    cardWidth: 0,
                    cardHeight: 0,
                    connectorPoints: [
                        { x: centerX, y: centerY },
                        { x: centerX, y: centerY },
                    ] as const,
                    connectorPath: `${centerX},${centerY} ${centerX},${centerY}`,
                    calories: Math.round(nutrition.calories),
                    protein: Math.round(nutrition.protein),
                    fat: Math.round(nutrition.fat),
                    carbs: Math.round(nutrition.carbs),
                },
            ];
        });
        return optimizeAiPhotoAnnotationLayout(annotations, this.useOutsideCardLayout());
    });
    protected readonly activeAnnotationId = computed(
        () =>
            this.annotations().find(annotation => annotation.id === this.selectedAnnotationId())?.id ??
            this.annotations().at(0)?.id ??
            null,
    );
    protected readonly mobileAnnotations = computed(() => fitAiPhotoAnnotationLayout(this.annotations(), this.activeAnnotationId()));
    protected readonly editActionView = computed<AiEditActionView>(() =>
        this.editor.isEditing()
            ? {
                  variant: 'primary',
                  fill: 'solid',
                  labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.SAVE',
              }
            : {
                  variant: 'secondary',
                  fill: 'outline',
                  labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.EDIT_BUTTON',
              },
    );
    protected readonly detailsToggleView = computed<AiDetailsToggleView>(() =>
        this.isDetailsExpanded()
            ? {
                  icon: 'expand_less',
                  labelKey: 'MEAL_DETAILS.HIDE',
              }
            : {
                  icon: 'expand_more',
                  labelKey: 'MEAL_DETAILS.ADD',
              },
    );
    protected readonly submitDisabled = computed(
        () =>
            this.resolvedResults().length === 0 ||
            this.resolvedNutrition() === null ||
            this.resolvedIsAnalyzing() ||
            this.resolvedIsPreparing() ||
            this.resolvedIsNutritionLoading() ||
            this.resolvedIsProcessing(),
    );
    protected readonly editUnitOptions = computed<AiEditUnitOption[]>(() =>
        this.unitOptions.map(unit => ({
            value: unit,
            label: this.resolveUnitLabel(unit),
        })),
    );

    private resolveDisplayName(item: FoodVisionItem): string {
        const localName = item.nameLocal?.trim() ?? '';
        const name = localName.length > 0 ? localName : item.nameEn.trim();
        return name.replace(/^./u, first => first.toLocaleUpperCase());
    }

    private resolveAmountLabel(item: FoodVisionItem): string {
        const amount = new Intl.NumberFormat(this.activeLang(), { maximumFractionDigits: 20 }).format(item.amount);
        return `${amount} ${this.resolveUnitLabel(item.unit)}`.trim();
    }

    private resolveUnitLabel(unit: string): string {
        const unitKey = resolveAiPhotoUnitKey(unit);
        return unitKey !== null ? this.translateService.instant(unitKey) : unit;
    }

    protected startEditing(): void {
        this.editor.start(this.resolvedResults(), this.resolvedNutrition());
    }

    protected applyEditing(): void {
        const edit = this.editor.apply(this.resolvedNutrition());
        if (edit !== null) {
            this.editApplied.emit({ items: edit.items, nutrition: edit.items.length === 0 ? null : edit.nutrition });
        }
    }

    protected applyEditAction(): void {
        if (this.editor.isEditing()) {
            this.applyEditing();
            return;
        }

        this.startEditing();
    }

    protected toggleDetails(): void {
        this.isDetailsExpanded.update(value => !value);
    }

    protected toggleAnnotations(): void {
        this.annotationsVisible.update(visible => !visible);
    }

    protected selectAnnotation(id: string): void {
        this.selectedAnnotationId.set(id);
    }

    protected updateDetailsDate(value: string): void {
        this.detailsDate.set(value);
    }

    protected updateDetailsTime(value: string): void {
        this.detailsTime.set(value);
    }

    protected updateDetailsComment(value: string): void {
        this.detailsComment.set(value);
    }

    protected emitAddToMeal(): void {
        const profileClock = this.profileClock();
        this.addToMeal.emit({
            ...(profileClock === undefined ? {} : { profileClock }),
            date: this.detailsDate(),
            time: this.detailsTime(),
            comment: this.detailsComment().trim().length > 0 ? this.detailsComment().trim() : null,
            preMealSatietyLevel: normalizeSatietyLevel(this.preMealSatietyLevel()),
            postMealSatietyLevel: normalizeSatietyLevel(this.postMealSatietyLevel()),
        });
    }
}
