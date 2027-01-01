import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    type EffectRef,
    inject,
    Injector,
    input,
    linkedSignal,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { form, FormField, max, min, required, validate } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiHintDirective, FdUiPreventUnloadDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import {
    FD_VALIDATION_ERRORS,
    FdUiFormErrorComponent,
    type FdValidationErrors,
    resolveSignalFormFieldError,
} from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiSegmentedToggleComponent } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';
import { FdUiTimeInputComponent } from 'fd-ui-kit/time-input/fd-ui-time-input';
import { catchError, finalize, firstValueFrom, of, tap } from 'rxjs';

import type { AiInputBarResult } from '../../../../components/shared/ai-input-bar/ai-input-bar.types';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { NavigationService } from '../../../../services/navigation.service';
import type { UnsavedEditor } from '../../../../shared/forms/unsaved-editor';
import { type LiteralMessage, translatedMessage } from '../../../../shared/i18n/translated-message';
import { createCollectionTouchedState } from '../../../../shared/lib/collection-touched-state.utils';
import type { MealTypeOption } from '../../../../shared/lib/meal-type.util';
import {
    CARB_CALORIES_PER_GRAM,
    DEFAULT_CALORIE_MISMATCH_THRESHOLD,
    FAT_CALORIES_PER_GRAM,
    MANUAL_NUTRITION_MAX_CALORIES,
    MANUAL_NUTRITION_MAX_NUTRIENT,
    PROTEIN_CALORIES_PER_GRAM,
} from '../../../../shared/lib/nutrition.constants';
import { nutritionConflictKey } from '../../../../shared/lib/nutrition-conflict';
import { calculateMacroBarState, checkCaloriesError, checkMacrosError } from '../../../../shared/lib/nutrition-form.utils';
import { normalizeSatietyLevel } from '../../../../shared/lib/satiety-level.utils';
import { patchSignalFormModel } from '../../../../shared/lib/signal-form-model.utils';
import { getRecordProperty, getStringProperty } from '../../../../shared/lib/unknown-value.utils';
import type { ClientTask } from '../../../../shared/models/dietologist.data';
import { type Meal, type MealAiSessionManageDto, type MealManageDto, MealSourceType } from '../../../../shared/models/meal.data';
import type { Product } from '../../../../shared/models/product.data';
import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import { MAXIMUM_CONSUMED_QUANTITY, recipeServings } from '../../../../shared/models/semantics/meal-quantity';
import { injectProfileCalendarDay } from '../../../../shared/platform/profile-calendar-day';
import { parseProfileInput, profileInputFields } from '../../../../shared/platform/profile-instant';
import { isHealthConsentRequiredError } from '../../../../shared/privacy/health-consent-error';
import { PrivacyConsentFacade } from '../../../../shared/privacy/privacy-consent.facade';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { RECENT_PRODUCTS } from '../../../products/contracts/product-lookup';
import { MEAL_MANAGE_COMMENT_LIMIT, MEAL_MANAGE_MIN_ITEM_AMOUNT } from '../../lib/manage/meal-manage.config';
import { MealManageFacade } from '../../lib/manage/meal-manage.facade';
import { getDateInputValue, injectMealProfileZone, isExistingMealLocalDateTime, mealTypeForClock } from '../../lib/meal-date-input.utils';
import type { MealPickerContext } from '../../lib/meal-picker/meal-picker-selection.facade';
import { canLinkMealTask } from '../../lib/meal-task';
import { MealTaskConfirmationService } from '../../lib/meal-task-confirmation.service';
import { resolveQuickProductAmount } from '../../lib/quick/quick-meal.config';
import { displayRecipeServings } from '../../lib/recipe-serving/recipe-display-amount';
import type { MealAiSessionRemoval } from './meal-ai-sessions/meal-ai-sessions';
import { type MealGeneralFieldErrors, MealGeneralInfoComponent } from './meal-general-info/meal-general-info';
import type { MealItemAmountChange, MealItemsListItemState } from './meal-items-list/meal-items-list';
import { type MealItemRestore, MealItemsSectionComponent } from './meal-items-section/meal-items-section';
import { attachMealEditorDevelopmentTools } from './meal-manage-lib/meal-editor-development';
import type {
    CommittedMealFormValues,
    CommittedMealItemFormValues,
    MacroBarState,
    MealFormValues,
    MealItemFormValues,
    NutritionMode,
} from './meal-manage-lib/meal-manage.types';
import {
    buildMealManageDto,
    buildMealManageFormPatchValue,
    createMealItemValue,
    createMealManageFormValue,
    findReusableEmptyMealItemIndex,
    hasSelectedMealItems,
} from './meal-manage-lib/meal-manage-form.mapper';
import { buildMealTypeSelectOptions, type MealSatietyControlName } from './meal-manage-lib/meal-manage-options.mapper';
import { MEAL_MANAGE_TOUR } from './meal-manage-tour';
import {
    MealManualItemDialogComponent,
    type MealManualItemDialogData,
    type MealManualItemDialogResult,
} from './meal-manual-item-dialog/meal-manual-item-dialog';
import { MealNutritionCompactComponent } from './meal-nutrition-sidebar/meal-nutrition-compact';
import { MealNutritionSidebarComponent } from './meal-nutrition-sidebar/meal-nutrition-sidebar';
import { MealSatietyCardComponent } from './meal-satiety-card/meal-satiety-card';
import { MealTaskBannerComponent } from './meal-task-banner/meal-task-banner';

const RECENT_LIMIT = 3;
const REQUIRED_MACROS = ['manualProteins', 'manualFats', 'manualCarbs', 'manualFiber'] as const;
const MANUAL_NUTRITION_FIELDS = ['manualCalories', 'manualProteins', 'manualFats', 'manualCarbs', 'manualFiber', 'manualAlcohol'] as const;
type ManualValues = Pick<MealFormValues, (typeof MANUAL_NUTRITION_FIELDS)[number]>;
const GENERAL_ERROR_FIELDS = ['date', 'time', 'mealType', 'comment'] as const;

@Component({
    selector: 'fd-meal-manage-form',
    imports: [
        TranslatePipe,
        FdUiHintDirective,
        FdUiPreventUnloadDirective,
        FdUiButtonComponent,
        NgTemplateOutlet,
        FormField,
        FdUiDateInputComponent,
        FdUiTimeInputComponent,
        FdUiSegmentedToggleComponent,
        FdUiIconComponent,
        FdUiFormErrorComponent,
        SkeletonComponent,
        MealNutritionCompactComponent,
        PageBodyComponent,
        PageHeaderComponent,
        FdPageContainerDirective,
        FdUiFormDirective,
        MealGeneralInfoComponent,
        MealTaskBannerComponent,
        MealSatietyCardComponent,
        MealItemsSectionComponent,
        MealNutritionSidebarComponent,
    ],
    templateUrl: './meal-manage-form.html',
    styleUrl: './meal-manage-form.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealManageFormComponent implements UnsavedEditor {
    private readonly loadRecentProducts = inject(RECENT_PRODUCTS);
    private readonly translateService = inject(TranslateService);
    private readonly navigationService = inject(NavigationService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly privacy = inject(PrivacyConsentFacade);
    private readonly mealManageFacade = inject(MealManageFacade);
    private readonly fdDialogService = inject(FdUiDialogService);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly validationErrors = {
        ...inject<FdValidationErrors>(FD_VALIDATION_ERRORS, { optional: true }),
        nonexistentLocalTime: (): string => 'MEAL_MANAGE.NONEXISTENT_TIME',
    };
    private readonly zone = injectMealProfileZone();
    private readonly today = injectProfileCalendarDay(this.zone);
    private readonly openedAt = new Date();

    private manualDraft: ManualValues | null = null;
    private manualSeed: ManualValues | null = null;
    private readonly composition = viewChild(MealItemsSectionComponent);
    private undoBaseline: readonly MealItemFormValues[] | null = null;
    private confirmedNavigation = false;
    private leaveDecision: Promise<boolean> | null = null;
    private createIntent: { fingerprint: string; key: string } | null = null;
    private readonly languageChange = toSignal(this.translateService.onLangChange);

    public readonly meal = input<Meal | null>(null);
    public readonly diaryTask = input<ClientTask | null>(null);
    public readonly initialInstant = input<Date | null>(null);
    public readonly initialDate = input<CalendarDate | null>(null);
    public readonly initialMealType = input<MealTypeOption | null>(null);
    public readonly openManualItem = input(false);
    protected readonly showDate = linkedSignal({ source: this.meal, computation: () => false });
    protected readonly dateOpened = computed(
        () => this.showDate() || this.generalFieldErrors().date !== null || this.generalFieldErrors().time !== null,
    );
    protected readonly dateLabel = computed(() => {
        this.languageChange();
        const { date, time } = this.mealFormModel();
        if (!isExistingMealLocalDateTime(date, time, this.zone())) {
            return this.translateService.instant('MEAL_MANAGE.CHOOSE_DATE_TIME');
        }
        const day =
            date === getDateInputValue(this.today())
                ? this.translateService.instant('MEAL_MANAGE.TODAY')
                : new Intl.DateTimeFormat(this.translateService.currentLang() ?? 'en', { dateStyle: 'medium' }).format(
                      new Date(`${date}T12:00`),
                  );
        return `${day}, ${time}`;
    });
    protected readonly recentProducts = rxResource({
        params: () => ({ language: this.languageChange() }),
        stream: () => this.loadRecentProducts(RECENT_LIMIT).pipe(catchError(() => of([]))),
        defaultValue: [],
    }).value;
    private readonly globalErrorSource = signal<string | LiteralMessage | null>(null);
    protected readonly globalError = translatedMessage(this.translateService, this.globalErrorSource);
    protected readonly isSubmitting = signal(false);
    protected readonly savedWithoutRedirect = linkedSignal({ source: this.meal, computation: () => false });
    private changedDay?: Date;
    protected readonly photoOwnerId = computed(() => this.meal()?.id ?? null);
    protected readonly photosUploading = linkedSignal({ source: this.photoOwnerId, computation: () => false });
    private readonly mealItemsResource = rxResource({
        params: () => this.meal() ?? undefined,
        stream: ({ params: meal, abortSignal }) => {
            this.manualDraft = null;
            this.manualSeed = null;
            const patch = buildMealManageFormPatchValue(meal, this.zone());
            this.undoBaseline = null;
            this.itemsTouchedState.reset();
            this.mealSignalForm().reset({ ...createMealManageFormValue(this.openedAt, this.zone()), ...patch, items: [] });
            this.aiSessions.set(meal.aiSessions ?? []);
            return this.mealManageFacade.prepareMealItems(meal.items).pipe(
                tap(items => {
                    if (!abortSignal.aborted && this.meal() === meal) {
                        this.patchMealFormModel({ items });
                    }
                }),
            );
        },
    });
    protected readonly isLoadingRecipeAmounts = this.mealItemsResource.isLoading;
    protected readonly isBusy = computed(() => this.isSubmitting() || this.isLoadingRecipeAmounts());
    protected readonly isSubmitBusy = computed(() => this.isBusy() || this.photosUploading());
    protected readonly isSubmitDisabled = computed(() => this.isSubmitBusy() || !this.hasSelectedItems());
    protected readonly aiSessions = signal<MealAiSessionManageDto[]>([]);
    private readonly itemsTouchedState = createCollectionTouchedState({
        hasItems: () => this.hasSelectedItems(),
        errorMessage: () => this.translateService.instant('FORM_ERRORS.NON_EMPTY_ARRAY'),
        dependencies: [this.languageChange],
    });
    protected readonly itemsTouched = this.itemsTouchedState.touched;
    protected readonly generalFieldErrors = computed<MealGeneralFieldErrors>(() => {
        this.languageChange();

        return GENERAL_ERROR_FIELDS.reduce<MealGeneralFieldErrors>((errors, field) => {
            errors[field] = resolveSignalFormFieldError(this.mealSignalForm[field], this.validationErrors, this.translateService);
            return errors;
        }, this.createEmptyGeneralFieldErrors());
    });
    protected readonly mealFormModel = signal<CommittedMealFormValues>(createMealManageFormValue(this.openedAt, this.zone()));
    protected readonly unsavedChanges = computed(
        () => !this.savedWithoutRedirect() && (this.mealSignalForm().dirty() || this.composition()?.hasDraft() === true),
    );
    protected readonly nutritionSummary = computed(() =>
        this.mealManageFacade.buildNutritionSummaryStateFromValues(
            this.mealFormModel(),
            this.aiSessions(),
            DEFAULT_CALORIE_MISMATCH_THRESHOLD,
        ),
    );
    protected readonly nutritionWarning = computed(() => this.nutritionSummary().warning);
    protected readonly nutritionMode = computed<NutritionMode>(() => (this.mealFormModel().isNutritionAutoCalculated ? 'auto' : 'manual'));
    protected readonly preMealSatietyLevel = computed(() => this.mealFormModel().preMealSatietyLevel);
    protected readonly postMealSatietyLevel = computed(() => this.mealFormModel().postMealSatietyLevel);
    protected readonly selectedMealType = computed(() => this.mealFormModel().mealType);
    private readonly submitMealFormAsync = async (): Promise<void> => {
        await this.onSubmitAsync();
    };
    protected readonly mealSignalForm = form(
        this.mealFormModel,
        path => {
            required(path.date);
            required(path.time);
            validate(path.comment, ({ value }) =>
                (value()?.trim().length ?? 0) <= MEAL_MANAGE_COMMENT_LIMIT
                    ? undefined
                    : {
                          kind: 'maxLength',
                          maxLength: MEAL_MANAGE_COMMENT_LIMIT,
                      },
            );
            validate(path.time, context => {
                const date = context.valueOf(path.date);
                const time = context.value();
                return date.length > 0 && time.length > 0 && !isExistingMealLocalDateTime(date, time, this.zone())
                    ? { kind: 'nonexistentLocalTime' }
                    : undefined;
            });
            for (const field of MANUAL_NUTRITION_FIELDS) {
                min(path[field], 0);
                validate(path[field], ({ value }) =>
                    value() === null || Number.isFinite(value()) ? undefined : { kind: 'invalidNumber' },
                );
            }
            max(path.manualCalories, MANUAL_NUTRITION_MAX_CALORIES);
            max(path.manualProteins, MANUAL_NUTRITION_MAX_NUTRIENT);
            max(path.manualFats, MANUAL_NUTRITION_MAX_NUTRIENT);
            max(path.manualCarbs, MANUAL_NUTRITION_MAX_NUTRIENT);
            max(path.manualFiber, MANUAL_NUTRITION_MAX_NUTRIENT);
            max(path.manualAlcohol, MANUAL_NUTRITION_MAX_NUTRIENT);
        },
        {
            submission: {
                action: this.submitMealFormAsync,
                onInvalid: () => {
                    this.handleInvalidSubmit();
                },
            },
        },
    );
    protected readonly manageHeaderState = computed(() => ({
        titleKey: this.meal() !== null ? 'MEAL_MANAGE.EDIT_TITLE' : 'MEAL_MANAGE.ADD_TITLE',
    }));

    protected readonly macroBarState = computed<MacroBarState>(() => {
        const nutrients = this.nutritionSummary().summaryTotals;
        if (nutrients.proteins === null || nutrients.fats === null || nutrients.carbs === null) {
            return { isEmpty: true, segments: [] };
        }
        return calculateMacroBarState(
            nutrients.proteins * PROTEIN_CALORIES_PER_GRAM,
            nutrients.fats * FAT_CALORIES_PER_GRAM,
            nutrients.carbs * CARB_CALORIES_PER_GRAM,
        );
    });
    protected readonly itemListItems = computed<readonly MealItemsListItemState[]>(() => {
        const touched = this.itemsTouched();

        return this.mealFormModel().items.map((value, index) => {
            const productInvalid = touched && value.sourceType === MealSourceType.Product && value.product === null;
            const recipeInvalid = touched && value.sourceType === MealSourceType.Recipe && value.recipe === null;
            const sourceError = productInvalid || recipeInvalid ? this.translateService.instant('MEAL_MANAGE.ITEM_SOURCE_ERROR') : null;
            const amountError = this.getItemAmountError(value, touched);
            return {
                identity: this.mealSignalForm.items[index],
                formItem: value,
                amountError,
                productInvalid,
                recipeInvalid,
                sourceError,
            };
        });
    });
    protected readonly itemsError = this.itemsTouchedState.error;

    protected readonly mealTypeSelectOptions = computed(() => {
        this.languageChange();
        return buildMealTypeSelectOptions(this.translateService);
    });

    public constructor() {
        attachMealEditorDevelopmentTools({
            meal: this.meal,
            form: this.mealSignalForm,
            busy: this.isSubmitBusy,
            calories: () => this.nutritionSummary().summaryTotals.calories,
            valid: () =>
                this.hasSelectedItems() &&
                this.caloriesError() === null &&
                this.macrosError() === null &&
                this.items.every(item => this.getItemAmountError(item, true) === null),
            error: this.globalError,
            clearDraft: () => {
                this.manualDraft = null;
                this.manualSeed = null;
                this.mealSignalForm().reset(createMealManageFormValue(this.openedAt, this.zone()));
                this.aiSessions.set([]);
            },
        });
        afterNextRender(() => {
            if (this.meal() === null && this.openManualItem()) {
                this.addMealItem();
            }
        });
        this.watchMealType();
        this.watchSignalFormModelChanges();
    }

    private watchSignalFormModelChanges(): void {
        effect(() => {
            const model = this.mealFormModel();
            if (model.isNutritionAutoCalculated) {
                this.syncAutomaticNutrition();
            }
            this.clearGlobalError();
        });
    }

    private syncAutomaticNutrition(): void {
        const totals = this.nutritionSummary().autoTotals;
        this.patchMealFormModel(this.mealManageFacade.buildManualNutritionPatchFromTotals(totals));
    }

    private watchMealType(): void {
        effect(() => {
            const zone = this.zone();
            const meal = this.meal();
            const initialDate = this.initialDate();
            const initialInstant = this.initialInstant();
            untracked(() => {
                if (this.mealSignalForm.date().dirty() || this.mealSignalForm.time().dirty()) {
                    return;
                }
                const seed = meal === null ? (initialInstant ?? this.openedAt) : new Date(meal.date);
                const { date, time } = profileInputFields(seed, zone);
                this.patchMealFormModel({ date: meal === null ? (initialDate ?? date) : date, time });
            });
        });
        let useAutomaticMealType: boolean | undefined;
        effect(() => {
            if (useAutomaticMealType === undefined) {
                const initialMealType = untracked(this.initialMealType);
                useAutomaticMealType = initialMealType === null;
                if (initialMealType !== null) {
                    untracked(() => {
                        this.patchMealFormModel({ mealType: initialMealType });
                    });
                }
            }

            if (useAutomaticMealType) {
                this.setAutoMealTypeFromDate();
            }
        });
    }

    protected async onCancelAsync(): Promise<void> {
        if (!(await this.canLeaveAsync())) {
            return;
        }
        this.confirmedNavigation = true;
        try {
            await this.navigationService.navigateToMealListAsync();
        } finally {
            this.confirmedNavigation = false;
        }
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- Public editor departure contract used by the router and parent view queries.
    public async canLeaveAsync(): Promise<boolean> {
        if (this.confirmedNavigation || !this.unsavedChanges()) {
            return true;
        }
        if (this.isBusy()) {
            return false;
        }
        this.leaveDecision ??= this.mealManageFacade
            .confirmDiscardChangesAsync({
                title: this.translateService.instant('UNSAVED_CHANGES.TITLE'),
                message: this.translateService.instant('UNSAVED_CHANGES.MESSAGE'),
                confirmLabel: this.translateService.instant('UNSAVED_CHANGES.DISCARD'),
                cancelLabel: this.translateService.instant('UNSAVED_CHANGES.STAY'),
                confirmIcon: 'logout',
            })
            .finally(() => {
                this.leaveDecision = null;
            });
        return this.leaveDecision;
    }

    protected startMealManageTour(force = true): void {
        this.tourService.start(this.localizedTour.build(MEAL_MANAGE_TOUR), { force });
    }

    protected get items(): CommittedMealItemFormValues[] {
        return this.mealFormModel().items;
    }

    // --- Item management (delegated from MealItemsListComponent events) ---

    protected chooseMealType(value: string): void {
        this.mealSignalForm.mealType().markAsDirty();
        this.patchMealFormModel({ mealType: value });
    }

    protected addRecentProduct(product: Product): void {
        const item = createMealItemValue(product, null, resolveQuickProductAmount(product));
        const index = this.findReusableEmptyItemIndex();
        if (index < 0) {
            this.patchMealFormModel({ items: [...this.items, item] });
        } else {
            this.replaceMealItem(index, item);
        }
        this.mealSignalForm.items().markAsDirty();
        this.itemsTouchedState.markTouched();
    }

    protected changeItemAmount({ item, amount }: MealItemAmountChange): void {
        const index = this.items.findIndex(row => row === item);
        if (index === -1 || !Number.isFinite(amount) || amount < MEAL_MANAGE_MIN_ITEM_AMOUNT || amount > this.maximumItemAmount(item)) {
            return;
        }
        this.replaceMealItem(index, { ...item, amount });
        this.mealSignalForm.items().markAsDirty();
    }

    protected restoreItem({ item, index }: MealItemRestore): void {
        if (this.items.some(row => row === item)) {
            return;
        }
        const restored = item.recipe === null ? { ...item, recipe: null } : item.amount !== null ? { ...item, amount: item.amount } : null;
        if (restored === null) {
            return;
        }
        const items = this.items.slice();
        items.splice(index, 0, restored);
        this.patchMealFormModel({ items });
        const original = this.undoBaseline;
        this.undoBaseline = null;
        if (original?.length === items.length && original.every((row, i) => row === (index === i ? item : items[i]))) {
            this.mealSignalForm.items().reset();
            this.itemsTouchedState.reset();
        } else {
            this.mealSignalForm.items().markAsDirty();
        }
    }

    protected addMealItem(): void {
        const reusableIndex = this.findReusableEmptyItemIndex();
        const itemIndex = reusableIndex >= 0 ? reusableIndex : this.items.length;

        if (reusableIndex < 0) {
            this.patchMealFormModel({
                items: [...this.items, this.mealManageFacade.createMealItem()],
            });
        }

        afterNextRender(
            () => {
                this.openManualItemDialog(itemIndex);
            },
            { injector: this.injector },
        );
    }

    protected removeItem(item: MealItemFormValues): void {
        const items = this.items;
        const index = items.findIndex(currentItem => currentItem === item);
        if (index === -1) {
            return;
        }
        this.undoBaseline = this.mealSignalForm.items().dirty() ? null : items;
        this.mealSignalForm.items().markAsDirty();
        this.patchMealFormModel({
            items: items.filter((_, currentIndex) => currentIndex !== index),
        });
    }

    protected onItemSourceClick(index: number): void {
        this.openManualItemDialog(index);
    }

    private pickerContext(): MealPickerContext {
        const { date, time, mealType, isNutritionAutoCalculated } = this.mealFormModel();
        const saved = this.meal();
        const sameDay = saved !== null && profileInputFields(new Date(saved.date), this.zone()).date === date;
        const current = this.hasSelectedItems() ? this.nutritionSummary().summaryTotals.calories : 0;
        // The selected day's statistics already include the saved version of an edited meal.
        const calorieOffset = isNutritionAutoCalculated && current !== null ? current - (sameDay ? saved.totalCalories : 0) : null;
        return { date, time, mealType, calorieOffset, profileClock: true };
    }

    protected openManualItemDialog(index: number): void {
        const meal = this.meal();
        const item = this.items[index];
        if (item === undefined) {
            return;
        }
        const edit = item.product !== null || item.recipe !== null;
        const dialog = this.fdDialogService.open<
            MealManualItemDialogComponent,
            MealManualItemDialogData,
            MealManualItemDialogResult | null
        >(MealManualItemDialogComponent, {
            preset: 'form',
            size: edit ? 'md' : 'xl',
            data: { item, edit, ...(!edit ? { picker: this.pickerContext() } : {}) },
        });
        const closeDialog = (): void => {
            dialog.close(null);
        };
        const unregisterClose = this.destroyRef.onDestroy(closeDialog);
        const closeOnMealChange = this.closeDialogOnMealChange(meal, closeDialog);
        const cleanup = (): void => {
            closeOnMealChange.destroy();
            unregisterClose();
        };
        void firstValueFrom(dialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef), finalize(cleanup)), {
            defaultValue: null,
        }).then(selectedItem => {
            if (selectedItem === null || selectedItem === undefined || !this.isCurrentMeal(meal)) {
                return;
            }

            this.applyManualSelection(item, selectedItem, edit);
        });
    }

    private applyManualSelection(item: CommittedMealItemFormValues, selectedItem: MealManualItemDialogResult, edit: boolean): void {
        const currentIndex = this.items.indexOf(item);
        if (currentIndex === -1) {
            return;
        }
        const { additional, ...first } = selectedItem;
        const chosen = additional === undefined ? [selectedItem] : edit ? [first] : [first, ...additional];
        const rows = chosen.map(row => this.mealManageFacade.configureItemType(row, row.sourceType));
        const items = [...this.items];
        items.splice(currentIndex, 1, ...rows);
        this.patchMealFormModel({ items });
        this.itemsTouchedState.markTouched();
        this.mealSignalForm.items().markAsDirty();
    }

    // --- AI session management ---

    protected onAiMealRecognized(result: AiInputBarResult): void {
        this.mealSignalForm().markAsDirty();
        this.aiSessions.update(current =>
            this.mealManageFacade.addAiSession(current, {
                source: result.source,
                imageAssetId: result.imageAssetId,
                imageUrl: result.imageUrl,
                recognizedAtUtc: result.recognizedAtUtc,
                notes: result.notes,
                items: result.items,
            }),
        );
    }

    protected onDeleteAiSession({ session, onRemoved }: MealAiSessionRemoval): void {
        const current = this.aiSessions();
        const index = current.indexOf(session);
        if (index === -1) {
            return;
        }
        this.mealSignalForm().markAsDirty();
        this.aiSessions.set(this.mealManageFacade.removeAiSession(current, index));
        onRemoved();
    }

    protected onEditAiSession(session: MealAiSessionManageDto): void {
        if (!this.aiSessions().includes(session) || !this.ensurePremiumAccess()) {
            return;
        }
        void this.editAiSessionAsync(session);
    }

    private async editAiSessionAsync(session: MealAiSessionManageDto): Promise<void> {
        const meal = this.meal();
        const reviewScope = new AbortController();
        const closeOnMealChange = this.closeDialogOnMealChange(meal, () => {
            reviewScope.abort();
        });
        try {
            const updated = await this.mealManageFacade.openEditAiPhotoSessionDialogAsync(session, this.destroyRef, reviewScope.signal);
            if (updated === null || !this.isCurrentMeal(meal)) {
                return;
            }
            const currentIndex = this.aiSessions().indexOf(session);
            if (currentIndex === -1) {
                return;
            }
            this.mealSignalForm().markAsDirty();
            this.aiSessions.update(current => this.mealManageFacade.replaceAiSession(current, currentIndex, updated));
        } finally {
            closeOnMealChange.destroy();
        }
    }

    // --- Nutrition mode (delegated from MealNutritionSidebarComponent events) ---

    protected onNutritionModeChange(nextMode: NutritionMode): void {
        if (nextMode === this.nutritionMode()) {
            return;
        }
        this.mealSignalForm.isNutritionAutoCalculated().markAsDirty();
        if (nextMode === 'auto') {
            const { manualCalories, manualProteins, manualFats, manualCarbs, manualFiber, manualAlcohol } = this.mealFormModel();
            // Viewing the automatic values is not an override. Preserve saved or explicitly edited totals only.
            const values = { manualCalories, manualProteins, manualFats, manualCarbs, manualFiber, manualAlcohol };
            const seed = this.manualSeed;
            this.manualDraft = seed === null || MANUAL_NUTRITION_FIELDS.some(field => values[field] !== seed[field]) ? values : null;
            this.patchMealFormModel({ isNutritionAutoCalculated: true });
            this.syncAutomaticNutrition();
        } else {
            const manual =
                this.manualDraft ?? this.mealManageFacade.buildManualNutritionPatchFromTotals(this.nutritionSummary().autoTotals);
            this.manualSeed = this.manualDraft === null ? manual : null;
            this.patchMealFormModel({ ...manual, isNutritionAutoCalculated: false });
        }
    }

    protected readonly caloriesError = computed(() => {
        this.languageChange();
        if (this.mealFormModel().isNutritionAutoCalculated) {
            return null;
        }

        return checkCaloriesError(this.getSignalNutritionControlState('manualCalories'))
            ? this.translateService.instant('PRODUCT_MANAGE.NUTRITION_ERRORS.CALORIES_REQUIRED')
            : null;
    });

    protected readonly macrosError = computed(() => {
        this.languageChange();
        if (this.mealFormModel().isNutritionAutoCalculated) {
            return null;
        }

        const missingAll = checkMacrosError([
            this.getSignalNutritionControlState('manualProteins'),
            this.getSignalNutritionControlState('manualFats'),
            this.getSignalNutritionControlState('manualCarbs'),
            this.getSignalNutritionControlState('manualAlcohol'),
        ]);
        if (missingAll) {
            return this.translateService.instant('PRODUCT_MANAGE.NUTRITION_ERRORS.MACROS_REQUIRED');
        }
        const missing = REQUIRED_MACROS.some(field => {
            const control = this.mealSignalForm[field]();
            return control.value() === null && (control.touched() || control.dirty());
        });
        return missing ? this.translateService.instant('MEAL_MANAGE.INCOMPLETE_MANUAL') : null;
    });

    // --- Satiety ---

    protected onSatietyLevelChange(controlName: MealSatietyControlName, value: number | null): void {
        const normalizedValue = normalizeSatietyLevel(value);
        this.mealSignalForm[controlName]().markAsDirty();
        this.patchMealFormModel({ [controlName]: normalizedValue });
    }

    // --- Form control helpers ---

    private createEmptyGeneralFieldErrors(): MealGeneralFieldErrors {
        return {
            date: null,
            time: null,
            mealType: null,
            comment: null,
        };
    }

    // --- Submit ---

    protected async onSubmitAsync(): Promise<void> {
        if (this.isSubmitBusy() || this.savedWithoutRedirect()) {
            return;
        }
        if (!this.validateSubmission()) {
            return;
        }

        const mealData = this.buildMealManageDto();
        const meal = this.meal();
        this.globalErrorSource.set(null);
        this.isSubmitting.set(true);
        try {
            await this.saveWithConsentAsync(meal, mealData);
        } catch (error: unknown) {
            if (this.isCurrentMeal(meal)) {
                this.handleSubmitError(error instanceof HttpErrorResponse ? error : new HttpErrorResponse({ error }));
            }
        } finally {
            this.isSubmitting.set(false);
        }
    }

    private validateSubmission(): boolean {
        const composition = this.composition();
        if (composition?.hasDraft() === true) {
            composition.revealDraft();
            return false;
        }

        this.mealSignalForm().markAsTouched();
        this.itemsTouchedState.markTouched();

        if (this.caloriesError() !== null || this.macrosError() !== null) {
            return false;
        }

        if (!this.hasSelectedItems()) {
            this.setGlobalError('FORM_ERRORS.NON_EMPTY_ARRAY');
            return false;
        }

        if (this.mealSignalForm().invalid() || this.itemListItems().some(item => item.amountError !== null)) {
            this.setGlobalError('FORM_ERRORS.CHECK_FIELDS');
            return false;
        }

        return true;
    }

    private handleInvalidSubmit(): void {
        this.itemsTouchedState.markTouched();
        this.setGlobalError('FORM_ERRORS.CHECK_FIELDS');
    }

    private buildMealManageDto(): MealManageDto {
        return buildMealManageDto(this.mealFormModel(), {
            mode: this.meal() === null ? 'create' : 'update',
            aiSessions: this.aiSessions(),
            buildDateTime: () => this.buildDateTime(),
            manualTotals: this.mealManageFacade.getManualNutritionTotalsFromValue(this.mealFormModel()),
        });
    }

    // --- Private methods ---

    private setAutoMealTypeFromDate(): void {
        if (this.meal() !== null) {
            return;
        }

        if (this.mealSignalForm.mealType().dirty()) {
            return;
        }

        const mealType = mealTypeForClock(this.mealFormModel().time);
        if (this.mealFormModel().mealType === mealType) {
            return;
        }

        this.patchMealFormModel({ mealType });
    }

    private async addMealAsync(mealData: MealManageDto): Promise<void> {
        const fingerprint = JSON.stringify(mealData);
        if (this.createIntent?.fingerprint !== fingerprint) {
            this.createIntent = { fingerprint, key: crypto.randomUUID() };
        }
        const response = await this.mealManageFacade.submitMealAsync(null, mealData, this.createIntent.key);
        await this.handleSubmitResponseAsync(null, response);
    }

    private async updateMealAsync(meal: Meal, mealData: MealManageDto): Promise<void> {
        const response = await this.mealManageFacade.submitMealAsync(meal, mealData);
        await this.handleSubmitResponseAsync(meal, response);
    }

    private async handleSubmitResponseAsync(meal: Meal | null, response: Meal | null): Promise<void> {
        if (!this.isCurrentMeal(meal)) {
            return;
        }
        if (response !== null) {
            this.changedDay = this.changedDiaryDay(meal, response);
            if (meal === null) {
                this.manualDraft = null;
                this.manualSeed = null;
                this.createIntent = null;
                const fresh = createMealManageFormValue(new Date(), this.zone());
                this.mealSignalForm().reset({ ...fresh, mealType: mealTypeForClock(fresh.time) });
                this.aiSessions.set([]);
                this.itemsTouchedState.reset();
            } else {
                this.mealSignalForm().reset(this.mealFormModel());
            }
            // The mutation already committed. A failed transition may only retry navigation.
            await this.returnAfterSaveAsync(meal, response);
        } else {
            this.handleSubmitError();
        }
    }

    private changedDiaryDay(meal: Meal | null, saved: Meal): Date | undefined {
        const zone = this.zone();
        const original =
            meal === null
                ? (this.initialDate() ?? profileInputFields(this.openedAt, zone).date)
                : profileInputFields(new Date(meal.date), zone).date;
        const actual = profileInputFields(new Date(saved.date), zone).date;
        return original === actual ? undefined : new Date(`${actual}T00:00`);
    }

    private async returnAfterSaveAsync(meal: Meal | null, saved: Meal): Promise<void> {
        const task = this.diaryTask();
        if (task !== null && canLinkMealTask(task, saved, this.zone())) {
            // The diary owns the backdrop. Never make a successful save depend on task completion.
            const confirmation = this.injector.get(MealTaskConfirmationService);
            this.changedDay = new Date(`${profileInputFields(new Date(saved.date), this.zone()).date}T00:00`);
            const navigated = await this.navigationService.navigateToMealListAsync(undefined, this.changedDay).catch(() => false);
            if (!navigated && this.isCurrentMeal(meal)) {
                this.savedWithoutRedirect.set(true);
            }
            if (navigated || this.isCurrentMeal(meal)) {
                await firstValueFrom(confirmation.confirm(task, saved, false), { defaultValue: false });
            }
            return;
        }
        const navigated = await this.mealManageFacade.showSuccessToastAndRedirectAsync(meal !== null, this.changedDay).catch(() => false);
        if (!navigated && this.isCurrentMeal(meal)) {
            this.savedWithoutRedirect.set(true);
        }
    }

    protected async retryNavigationAsync(): Promise<void> {
        await this.navigationService.navigateToMealListAsync(undefined, this.changedDay).catch(() => false);
    }

    private closeDialogOnMealChange(meal: Meal | null, close: () => void): EffectRef {
        return effect(
            () => {
                if (!this.isCurrentMeal(meal)) {
                    untracked(close);
                }
            },
            { injector: this.injector },
        );
    }

    private isCurrentMeal(meal: Meal | null): boolean {
        return !this.destroyRef.destroyed && this.meal() === meal;
    }

    private async saveWithConsentAsync(meal: Meal | null, mealData: MealManageDto): Promise<void> {
        const allowed = await this.privacy.ensureHealthConsentAsync(true, { acceptLabelKey: 'PRIVACY_CHOICES.ACCEPT_AND_SAVE' });
        if (!this.isCurrentMeal(meal)) {
            return;
        }
        if (allowed) {
            await (meal !== null ? this.updateMealAsync(meal, mealData) : this.addMealAsync(mealData));
        } else if (this.privacy.failed()) {
            this.setGlobalError(this.privacy.needsReload() ? 'PRIVACY_CHOICES.RELOAD' : 'PRIVACY_CHOICES.ERROR');
        }
    }

    private showEditConflict(error?: HttpErrorResponse): boolean {
        if (error?.status !== HttpStatusCode.Conflict) {
            return false;
        }
        const code = getStringProperty(getRecordProperty(error, 'error'), 'error');
        const key = code === 'Meal.Changed' ? 'FORM_ERRORS.EDIT_CONFLICT' : nutritionConflictKey(code);
        if (key === undefined) {
            return false;
        }
        this.setGlobalError(key);
        return true;
    }

    private handleSubmitError(error?: HttpErrorResponse): void {
        if (isHealthConsentRequiredError(error)) {
            if (!Boolean(this.privacy.state()?.healthDeclinedAtUtc)) {
                this.setGlobalError(this.privacy.needsReload() ? 'PRIVACY_CHOICES.RELOAD' : 'PRIVACY_CHOICES.ERROR');
            }
            return;
        }
        if (this.showEditConflict(error)) {
            return;
        }
        if (error?.status === 0) {
            this.setGlobalError('FORM_ERRORS.SAVE_CONNECTION');
            return;
        }
        const message = this.getSubmitErrorMessage(error);
        if (message !== null) {
            this.globalErrorSource.set({ text: message });
            return;
        }

        this.setGlobalError('QUICK_MEAL.SAVE_ERROR');
    }

    private getSubmitErrorMessage(error?: HttpErrorResponse): string | null {
        const responseBody = getRecordProperty(error, 'error');
        return getStringProperty(responseBody, 'message') ?? null;
    }

    private setGlobalError(errorKey: string): void {
        this.globalErrorSource.set(errorKey);
    }

    private clearGlobalError(): void {
        this.globalErrorSource.set(null);
    }

    private ensurePremiumAccess(): boolean {
        return this.mealManageFacade.ensurePremiumAccess();
    }

    private findReusableEmptyItemIndex(): number {
        return findReusableEmptyMealItemIndex(this.items);
    }

    private buildDateTime(): Date {
        const formValue = this.mealFormModel();
        const original = this.meal();
        const seed = original !== null ? new Date(original.date) : (this.initialInstant() ?? undefined);
        const instant = parseProfileInput(formValue.date, formValue.time, this.zone(), seed);
        if (instant === null) {
            throw new RangeError('Invalid profile time');
        }
        return instant;
    }

    private patchMealFormModel(patch: Partial<CommittedMealFormValues>): void {
        patchSignalFormModel(this.mealFormModel, patch);
    }

    private getSignalNutritionControlState(
        field: keyof Pick<MealFormValues, 'manualCalories' | 'manualProteins' | 'manualFats' | 'manualCarbs' | 'manualAlcohol'>,
    ): {
        value: number | null;
        touched: boolean;
        dirty: boolean;
    } {
        const state = this.mealSignalForm[field]();
        return {
            value: state.value(),
            touched: state.touched(),
            dirty: state.dirty(),
        };
    }

    private replaceMealItem(index: number, item: CommittedMealItemFormValues): void {
        this.patchMealFormModel({
            items: this.items.map((currentItem, currentIndex) => (currentIndex === index ? item : currentItem)),
        });
    }

    private hasSelectedItems(): boolean {
        return hasSelectedMealItems(this.items, this.aiSessions());
    }

    private maximumItemAmount(item: MealItemFormValues): number {
        return item.recipe === null
            ? MAXIMUM_CONSUMED_QUANTITY
            : displayRecipeServings(recipeServings(MAXIMUM_CONSUMED_QUANTITY), item.recipeMass).value;
    }

    private getItemAmountError(item: MealItemFormValues, touched: boolean): string | null {
        if (!touched || (item.product === null && item.recipe === null)) {
            return null;
        }

        if (item.amount === null) {
            return this.translateService.instant('FORM_ERRORS.REQUIRED');
        }

        const maxAmount = this.maximumItemAmount(item);
        if (item.amount > maxAmount) {
            return this.translateService.instant('MEAL_MANAGE.MAX_AMOUNT_ERROR', { max: maxAmount });
        }
        if (!Number.isFinite(item.amount) || item.amount < MEAL_MANAGE_MIN_ITEM_AMOUNT) {
            return this.translateService.instant('FORM_ERRORS.INVALID_MIN_AMOUNT_MUST_BE_MORE_ZERO', {
                min: MEAL_MANAGE_MIN_ITEM_AMOUNT,
            });
        }

        return null;
    }
}
