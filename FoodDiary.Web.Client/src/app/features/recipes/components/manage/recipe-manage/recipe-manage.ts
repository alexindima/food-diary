import { NgTemplateOutlet } from '@angular/common';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    type Signal,
    signal,
    untracked,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { form, hidden, max, maxLength, min, required, validate } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import {
    FdUiCardSurfaceDirective,
    FdUiHintDirective,
    FdUiIconComponent,
    FdUiPreventUnloadDirective,
    FdUiSegmentedToggleComponent,
} from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { fdUiCoerceInputTextValue, FdUiInputComponent, type FdUiInputValue } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';
import { endWith, filter, takeUntil } from 'rxjs';

import { PageBodyComponent } from '../../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../../components/shared/page-header/page-header';
import type { ItemSelectResult } from '../../../../../shared/dialogs/item-select-dialog/item-select-dialog-lib/item-select-dialog.types';
import type { UnsavedEditor } from '../../../../../shared/forms/unsaved-editor';
import { MANUAL_NUTRITION_MAX_CALORIES, MANUAL_NUTRITION_MAX_NUTRIENT } from '../../../../../shared/lib/nutrition.constants';
import { patchSignalFormModel } from '../../../../../shared/lib/signal-form-model.utils';
import { type Recipe, type RecipeDto, RecipeVisibility } from '../../../../../shared/models/recipe.data';
import type { RecipeImportResult } from '../../../../../shared/models/recipe-import.data';
import { LocalizedTourDefinitionService } from '../../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../../shared/ui/layout/page-container.directive';
import type { RecipeSuggestion } from '../../../contracts/recipe-suggestion';
import { detectRecipeLanguage, hasSubstantiallyChangedRecipeText, recipeLanguageText } from '../../../lib/recipe-language.utils';
import { ingredientPickerDefaults, RecipeManageFacade } from '../../../lib/recipe-manage.facade';
import { RecipeBasicInfoComponent } from '../recipe-basic-info/recipe-basic-info';
import { RecipeNotesComponent } from '../recipe-basic-info/recipe-notes';
import { injectRecipeImportPreview, RECIPE_IMPORT_PREVIEW } from '../recipe-import-preview/recipe-import-preview';
import { attachRecipeEditorDevelopmentTools } from '../recipe-manage-lib/recipe-editor-development';
import { parseRecipeImportDraft } from '../recipe-manage-lib/recipe-import-draft.mapper';
import type { IngredientFormValues, NutritionScaleMode, RecipeFormValues, StepFormValues } from '../recipe-manage-lib/recipe-manage.types';
import {
    buildRecipeDto,
    buildRecipeFormPatchValue,
    createRecipeFormValue,
    hasNoRecipeNutritionTotals,
    RECIPE_MAX_COOKED_WEIGHT,
    RECIPE_MAX_INGREDIENT_AMOUNT,
    RECIPE_MAX_INTEGER_VALUE,
    RECIPE_MIN_COOKED_WEIGHT,
    RECIPE_NAME_MAX_LENGTH,
    RECIPE_OPTIONAL_TEXT_MAX_LENGTH,
    RECIPE_STEP_DESCRIPTION_MAX_LENGTH,
    RECIPE_STEP_TITLE_MAX_LENGTH,
    RECIPE_TEXT_AMOUNT_MAX_LENGTH,
    RECIPE_TEXT_NAME_MAX_LENGTH,
    type RecipeFormSubmission,
} from '../recipe-manage-lib/recipe-manage-form.mapper';
import { createRecipeNutritionForm, RecipeNutritionFormManager } from '../recipe-manage-lib/recipe-nutrition-form.manager';
import { mapRecognizedRecipe, recognizedRecipeHints } from '../recipe-manage-lib/recipe-recognition.mapper';
import { RecipeStepFormManager } from '../recipe-manage-lib/recipe-step-form.manager';
import { RecipeNutritionEditorComponent } from '../recipe-nutrition-editor/recipe-nutrition-editor';
import { RecipeRecognitionComponent } from '../recipe-recognition/recipe-recognition';
import { RecipeReviewComponent } from '../recipe-review/recipe-review';
import {
    type RecipeStepListItem,
    RecipeStepsListComponent,
    type StepDropEvent,
    type StepFieldBlurEvent,
    type StepFieldEvent,
    type StepIngredientAmountEvent,
    type StepIngredientEvent,
    type StepIngredientSelectEvent,
} from '../recipe-steps-list/recipe-steps-list';
import { RecipeYieldComponent } from '../recipe-yield/recipe-yield';
import { RECIPE_MANAGE_TOUR } from './recipe-manage-tour';

@Component({
    selector: 'fd-recipe-manage',
    imports: [
        FdUiCardSurfaceDirective,
        NgTemplateOutlet,
        TranslatePipe,
        FdUiHintDirective,
        FdUiIconComponent,
        FdUiPreventUnloadDirective,
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiTextareaComponent,
        FdUiFormDirective,
        PageBodyComponent,
        PageHeaderComponent,
        FdPageContainerDirective,
        RecipeBasicInfoComponent,
        RecipeNotesComponent,
        RecipeYieldComponent,
        RecipeReviewComponent,
        FdUiSegmentedToggleComponent,
        RecipeNutritionEditorComponent,
        RecipeStepsListComponent,
        RecipeRecognitionComponent,
    ],
    templateUrl: './recipe-manage.html',
    styleUrl: './recipe-manage.scss',
    providers: [RecipeManageFacade, { provide: RECIPE_IMPORT_PREVIEW, useFactory: injectRecipeImportPreview }],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeManageComponent implements UnsavedEditor {
    private readonly translateService = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly recipeManageFacade = inject(RecipeManageFacade);

    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly previewImport = inject(RECIPE_IMPORT_PREVIEW);
    protected readonly section = signal('main');
    protected readonly review = computed(() => this.section() === 'review');
    protected readonly sections = [
        { value: 'main', labelKey: 'RECIPE_MANAGE.EDITOR.MAIN' },
        { value: 'ingredients', labelKey: 'RECIPE_MANAGE.EDITOR.COMPOSITION' },
        { value: 'steps', labelKey: 'RECIPE_MANAGE.EDITOR.STEPS' },
        { value: 'review', labelKey: 'RECIPE_MANAGE.EDITOR.CHECK' },
    ];
    private readonly sectionIndex = computed(() => this.sections.findIndex(item => item.value === this.section()));
    protected readonly previousSection = computed(() => this.sections[this.sectionIndex() - 1]?.value);
    protected readonly nextSection = computed(() => this.sections[this.sectionIndex() + 1]?.value ?? 'review');
    protected readonly canSkipInstructions = computed(() => {
        const [step] = this.steps;
        return (
            !this.requestsPublication() &&
            this.steps.length === 1 &&
            step !== undefined &&
            !this.hasStepDetails(step) &&
            step.ingredients.length > 0
        );
    });
    private confirmedNavigation = false;
    private importPreviewOpen = false;
    private leaveDecision: Promise<boolean> | null = null;
    private readonly stepFormManager: RecipeStepFormManager;
    private readonly nutritionFormManager: RecipeNutritionFormManager;
    private lastRecipe: Recipe | null = null;
    private readonly checkingLanguage = signal(false);
    private readonly checkingPublication = signal(false);
    private readonly stepsTouched = signal(false);

    public readonly recipe = input<Recipe | null>(null);
    public readonly suggestion = input<RecipeSuggestion | null>(null);
    public readonly draft = input<Recipe | null>(null);
    public readonly importFirst = input(false);
    // A draft provides form data only. The recipe input alone authorizes the edit path.
    private readonly source = computed(() => this.recipe() ?? this.draft());
    private readonly recipeChanges = toObservable(this.source);
    protected readonly globalError = this.recipeManageFacade.globalError;
    protected readonly photoOwnerId = computed(() => this.source()?.id ?? null);
    protected readonly stepPhotosUploading = linkedSignal({ source: this.photoOwnerId, computation: () => false });
    protected readonly photosUploading = linkedSignal({ source: this.photoOwnerId, computation: () => false });
    protected readonly anyPhotosUploading = computed(() => this.photosUploading() || this.stepPhotosUploading());
    protected readonly isSubmitting = computed(() => this.recipeManageFacade.isSubmitting() || this.checkingPublication());
    protected readonly isImporting = signal(false);
    protected readonly isFormLocked = computed(() => this.isSubmitting() || this.checkingLanguage() || this.isImporting());
    protected readonly importUrl = signal('');
    protected readonly importText = signal('');
    protected readonly importErrorKey = signal<string | null>(null);
    protected readonly recognitionReviewKeys = signal<string[]>([]);
    protected readonly isImportPanelVisible = computed(() => this.source() === null && this.suggestion() === null);
    protected readonly mainPanels = computed(() => {
        if (!this.isImportPanelVisible()) {
            return ['basic'];
        }
        return this.importFirst() ? ['import', 'basic'] : ['basic', 'import'];
    });
    protected readonly publicationNotice = computed(() => {
        const recipe = this.recipe();
        const status = recipe?.publicationStatus;
        const reason = status === 'ChangesRequested' ? (recipe?.publicationReason ?? '') : '';
        const replaceImage = reason === 'ReplaceImage';
        return {
            statusKey: status !== undefined && status !== null ? `RECIPE_PUBLICATION.${status}` : '',
            reasonKey: replaceImage ? 'RECIPE_PUBLICATION.REPLACE_IMAGE' : '',
            reasonText: replaceImage ? '' : reason,
        };
    });

    protected readonly recipeFormModel = signal<RecipeFormValues>(createRecipeFormValue(this.recipeManageFacade.preferredLanguage()));
    protected readonly requestsPublication = computed(() => this.recipeFormModel().visibility === RecipeVisibility.Public);
    protected readonly recipeSignalForm = form(this.recipeFormModel, path => {
        required(path.name);
        validate(path.name, ({ value }) => (value().trim().length === 0 ? { kind: 'required' } : undefined));
        maxLength(path.name, RECIPE_NAME_MAX_LENGTH);
        validate(path.description, ({ value }) =>
            (value()?.length ?? 0) > RECIPE_OPTIONAL_TEXT_MAX_LENGTH
                ? { kind: 'maxLength', maxLength: RECIPE_OPTIONAL_TEXT_MAX_LENGTH }
                : undefined,
        );
        validate(path.comment, ({ value }) =>
            (value()?.length ?? 0) > RECIPE_OPTIONAL_TEXT_MAX_LENGTH
                ? { kind: 'maxLength', maxLength: RECIPE_OPTIONAL_TEXT_MAX_LENGTH }
                : undefined,
        );
        min(path.prepTime, 0);
        max(path.prepTime, RECIPE_MAX_INTEGER_VALUE);
        validate(path.prepTime, ({ value }) => (value() === null || Number.isInteger(value()) ? undefined : { kind: 'integer' }));
        min(path.cookTime, 1);
        max(path.cookTime, RECIPE_MAX_INTEGER_VALUE);
        validate(path.cookTime, ({ value }) => (value() === null || Number.isInteger(value()) ? undefined : { kind: 'integer' }));
        required(path.servings);
        min(path.servings, 1);
        max(path.servings, RECIPE_MAX_INTEGER_VALUE);
        validate(path.servings, ({ value }) => (Number.isInteger(value()) ? undefined : { kind: 'integer' }));
        required(path.visibility);
        min(path.cookedWeightGrams, RECIPE_MIN_COOKED_WEIGHT);
        max(path.cookedWeightGrams, RECIPE_MAX_COOKED_WEIGHT);
        validate(path.cookedWeightGrams, ({ value }) =>
            value() === null || Number.isFinite(value()) ? undefined : { kind: 'invalidNumber' },
        );
        for (const field of ['manualCalories', 'manualProteins', 'manualFats', 'manualCarbs', 'manualFiber', 'manualAlcohol'] as const) {
            const limit = field === 'manualCalories' ? MANUAL_NUTRITION_MAX_CALORIES : MANUAL_NUTRITION_MAX_NUTRIENT;
            hidden(path[field], { when: ({ valueOf }) => valueOf(path.calculateNutritionAutomatically) });
            min(path[field], 0);
            validate(path[field], ({ value, valueOf }) => {
                const amount = value();
                if (amount === null) {
                    return undefined;
                }
                if (!Number.isFinite(amount)) {
                    return { kind: 'invalidNumber' };
                }
                const total = this.recipeManageFacade.toRecipeTotal(amount, this.nutritionScaleMode(), valueOf(path.servings));
                return total > limit ? { kind: 'recipeTotalMax', max: limit } : undefined;
            });
        }
        // Angular treats NaN as empty. Report malformed input before the required-field error.
        required(path.manualCalories);
    });
    protected readonly hasMixedLegacyGallery = computed(() => {
        const { images, steps } = this.recipeFormModel();
        return [images, ...steps.map(step => step.images)].some(
            gallery => gallery?.some(photo => photo.kind === 'remote') === true && gallery.some(photo => photo.assetId !== null),
        );
    });
    protected readonly manageHeaderState = computed<RecipeManageHeaderState>(() => {
        const isEdit = this.recipe() !== null;

        return {
            titleKey: isEdit ? 'RECIPE_MANAGE.EDIT_TITLE' : 'RECIPE_MANAGE.ADD_TITLE',
            submitLabelKey:
                this.suggestion() !== null
                    ? 'NUTRITION_ASSISTANT_ACTIONS.SAVE_RECIPE'
                    : isEdit
                      ? 'RECIPE_MANAGE.SAVE_BUTTON'
                      : 'RECIPE_MANAGE.ADD_BUTTON',
        };
    });
    protected readonly stepListItems = computed<readonly RecipeStepListItem[]>(() => {
        const touched = this.stepsTouched();
        return Array.from(this.recipeSignalForm.steps, key => ({
            key,
            state: this.createStepCardState(key, touched),
        }));
    });
    protected readonly totalCalories: RecipeNutritionFormManager['totalCalories'];
    protected readonly totalFiber: RecipeNutritionFormManager['totalFiber'];
    protected readonly totalAlcohol: RecipeNutritionFormManager['totalAlcohol'];
    protected readonly nutrientChartData: RecipeNutritionFormManager['nutrientChartData'];
    protected readonly nutritionMode: RecipeNutritionFormManager['nutritionMode'];
    protected readonly nutritionScaleMode: Signal<NutritionScaleMode>;
    protected readonly expandedStepsSet: RecipeStepFormManager['expandedSteps'];

    public constructor() {
        this.recipeManageFacade.committed$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.recipeSignalForm().reset(this.recipeFormModel());
        });
        this.stepFormManager = new RecipeStepFormManager(
            () => this.steps,
            steps => {
                this.patchRecipeFormModel({ steps });
            },
            () => ({
                selectIngredient: this.translateService.instant('RECIPE_MANAGE.SELECT_INGREDIENT'),
                unknownProduct: this.translateService.instant('RECIPE_MANAGE.UNKNOWN_PRODUCT'),
            }),
        );
        this.nutritionFormManager = new RecipeNutritionFormManager(
            createRecipeNutritionForm(this.recipeFormModel),
            this.recipeManageFacade,
        );
        this.totalCalories = this.nutritionFormManager.totalCalories;
        this.totalFiber = this.nutritionFormManager.totalFiber;
        this.totalAlcohol = this.nutritionFormManager.totalAlcohol;
        this.nutrientChartData = this.nutritionFormManager.nutrientChartData;
        this.nutritionMode = this.nutritionFormManager.nutritionMode;
        this.nutritionScaleMode = this.nutritionFormManager.nutritionScaleMode.asReadonly();
        this.expandedStepsSet = this.stepFormManager.expandedSteps;

        this.stepFormManager.addStep();
        this.updateSummaryFromCurrentForm();
        this.watchSignalFormModelChanges();
        this.nutritionFormManager.initialize();
        attachRecipeEditorDevelopmentTools({
            recipe: this.recipe,
            form: this.recipeSignalForm,
            locked: this.isFormLocked,
            uploading: this.anyPhotosUploading,
            stepsValid: this.areStepsValid,
            nutrition: this.nutritionFormManager,
            error: this.globalError,
            clearDraft: () => {
                this.recipeSignalForm().reset(createRecipeFormValue(this.recipeManageFacade.preferredLanguage()));
                this.stepFormManager.addStep();
                this.updateSummaryFromCurrentForm();
            },
        });
        effect(() => {
            const recipe = this.source();
            const suggestion = this.suggestion();
            untracked(() => {
                if (recipe !== null) {
                    if (this.lastRecipe !== recipe) {
                        this.lastRecipe = recipe;
                        this.populateForm(recipe);
                    }
                } else {
                    this.lastRecipe = null;
                    this.nutritionFormManager.updateNutrientSummary(null);
                    if (suggestion !== null && !this.recipeSignalForm().dirty()) {
                        this.commitRecognizedDraft({ ...suggestion.draft, nutrition: null, authorNutrition: null });
                    }
                }
            });
        });
    }

    protected get steps(): readonly StepFormValues[] {
        return this.recipeFormModel().steps;
    }

    // -- Step management (delegated from steps-list) --

    protected addStep(): void {
        this.stepFormManager.addStep();
        this.recipeSignalForm().markAsDirty();
        this.updateSummaryFromCurrentForm();
    }

    protected removeStep(index: number): void {
        if (this.steps.length <= 1 || this.stepPhotosUploading()) {
            return;
        }
        this.stepFormManager.removeStep(index);
        this.recipeSignalForm().markAsDirty();
        this.updateSummaryFromCurrentForm();
    }

    protected addIngredientToStep(stepIndex: number): void {
        this.stepFormManager.addIngredientToStep(stepIndex);
        this.recipeSignalForm().markAsDirty();
        this.updateSummaryFromCurrentForm();
    }

    protected toggleStepExpanded(index: number): void {
        this.stepFormManager.toggleStepExpanded(index);
    }

    protected removeIngredientFromStep(event: StepIngredientEvent): void {
        this.stepFormManager.removeIngredientFromStep(event);
        this.recipeSignalForm().markAsDirty();
        this.updateSummaryFromCurrentForm();
    }

    protected onStepDrop(event: StepDropEvent): void {
        if (event.previousIndex === event.currentIndex) {
            return;
        }
        this.stepFormManager.moveStep(event.previousIndex, event.currentIndex);
        this.recipeSignalForm().markAsDirty();
        this.updateSummaryFromCurrentForm();
    }

    protected assignIngredient(event: StepIngredientEvent & { target: number }): void {
        if (this.stepFormManager.assignIngredient(event, event.target)) {
            this.recipeSignalForm().markAsDirty();
            this.updateSummaryFromCurrentForm();
        }
    }
    protected pickIngredient(): void {
        this.onProductSelectClick({ stepIndex: 0, ingredientIndex: this.steps[0]?.ingredients.length ?? 0, itemType: 'Product' }, true);
    }
    protected addTextIngredient(): void {
        this.addIngredientToStep(0);
        this.onProductSelectClick({ stepIndex: 0, ingredientIndex: (this.steps[0]?.ingredients.length ?? 1) - 1, itemType: 'Text' });
    }
    protected onProductSelectClick(event: StepIngredientSelectEvent, adding = false): void {
        const { stepIndex, ingredientIndex, itemType } = event;
        if (itemType === 'Text') {
            this.applyIngredientSelection(event, adding, { type: 'Text', name: '' });
            return;
        }
        const recipe = this.source();
        const previous = this.steps[stepIndex]?.ingredients[ingredientIndex];
        this.recipeManageFacade
            .openItemSelectionDialog({
                ...ingredientPickerDefaults(previous),
                contextName: this.recipeFormModel().name.trim(),
                excludedRecipeId: this.recipe()?.id ?? null,
                maxAmount: RECIPE_MAX_INGREDIENT_AMOUNT,
                multiple: adding,
                initialTab: adding ? undefined : itemType,
            })
            .pipe(takeUntil(this.recipeChanges.pipe(filter(current => current !== recipe))), takeUntilDestroyed(this.destroyRef))
            .subscribe(selection => {
                if (selection === null || this.source() !== recipe) {
                    return;
                }
                this.applyIngredientSelection(event, adding, selection);
            });
    }

    private applyIngredientSelection(event: StepIngredientSelectEvent, adding: boolean, selection: ItemSelectResult): void {
        const { stepIndex, ingredientIndex } = event;
        if (selection.type === 'Multiple') {
            if (!adding || selection.items.length === 0) {
                return;
            }
            this.stepFormManager.addPickedIngredients(stepIndex, selection.items);
        } else {
            if (adding) {
                this.stepFormManager.addIngredientToStep(stepIndex);
            }
            const target = {
                patchValue: (value: Partial<IngredientFormValues>): void => {
                    this.stepFormManager.patchIngredient(event, value);
                },
            };
            this.recipeManageFacade.applyItemSelection(target, selection, this.steps[stepIndex]?.ingredients[ingredientIndex]);
        }
        this.recipeSignalForm().markAsDirty();
        this.updateSummaryFromCurrentForm();
    }

    protected onIngredientTextChange(event: {
        stepIndex: number;
        ingredientIndex: number;
        field: 'textName' | 'amountText';
        value: string;
    }): void {
        this.stepFormManager.patchIngredient(event, {
            [event.field]: event.value,
            ...(event.field === 'textName' ? { foodName: event.value } : {}),
        });
        this.recipeSignalForm().markAsDirty();
        this.updateSummaryFromCurrentForm();
    }

    protected onStepTitleChange(event: StepFieldEvent<string | null>): void {
        this.patchStep(event.stepIndex, { title: event.value });
        this.recipeSignalForm().markAsDirty();
    }

    protected onStepPhotosChange(event: StepFieldEvent<NonNullable<StepFormValues['images']>>): void {
        this.patchStep(event.stepIndex, { images: event.value, imageUrl: event.value[0] ?? null });
        this.recipeSignalForm().markAsDirty();
    }

    protected onStepFieldBlur(event: StepFieldBlurEvent): void {
        // Moving focus into the preview must not invalidate its draft with a touched-only change.
        if (this.importPreviewOpen) {
            return;
        }
        if (event.field === 'description') {
            this.patchStep(event.stepIndex, { descriptionTouched: true });
        } else {
            this.stepFormManager.patchIngredient(
                { stepIndex: event.stepIndex, ingredientIndex: event.ingredientIndex },
                event.field === 'amount' ? { amountTouched: true } : { foodNameTouched: true },
            );
        }
    }

    protected onStepDescriptionChange(event: StepFieldEvent<string>): void {
        this.patchStep(event.stepIndex, { description: event.value });
        this.recipeSignalForm().markAsDirty();
    }

    protected onIngredientAmountChange(event: StepIngredientAmountEvent): void {
        this.stepFormManager.patchIngredient(
            { stepIndex: event.stepIndex, ingredientIndex: event.ingredientIndex },
            { amount: event.amount },
        );
        this.recipeSignalForm().markAsDirty();
        this.updateSummaryFromCurrentForm();
    }

    // -- Nutrition mode --

    protected onNutritionModeChange(nextMode: string): void {
        const wasAutomatic = this.recipeFormModel().calculateNutritionAutomatically;
        this.nutritionFormManager.onNutritionModeChange(nextMode);
        if (wasAutomatic !== this.recipeFormModel().calculateNutritionAutomatically) {
            this.recipeSignalForm().markAsDirty();
        }
        this.updateSummaryFromCurrentForm();
    }

    protected onNutritionScaleModeChange(nextMode: string): void {
        this.nutritionFormManager.onNutritionScaleModeChange(nextMode);
        this.updateSummaryFromCurrentForm();
    }

    // -- Form submission --

    protected onFormSubmit(event: SubmitEvent): void {
        event.preventDefault();
        this.onSubmit();
    }

    protected startRecipeManageTour(force = true): void {
        this.tourService.start(this.localizedTour.build(RECIPE_MANAGE_TOUR), { force });
    }

    protected changeSection(next: string): void {
        if (this.isFormLocked() || this.anyPhotosUploading()) {
            return;
        }
        if (next === 'review' && !this.validateEditor()) {
            return;
        }
        this.section.set(next);
    }

    private validateEditor(): boolean {
        this.recipeSignalForm().markAsTouched();
        this.stepsTouched.set(true);
        const invalidMacros = this.nutritionFormManager.hasInvalidSubmittedMacros();
        const invalidFields = invalidMacros || this.recipeSignalForm().invalid();
        if (!invalidFields && this.areStepsValid()) {
            return true;
        }
        this.recipeManageFacade.clearGlobalError();
        if (invalidFields) {
            this.section.set('main');
            this.focusInvalid(invalidMacros ? 'fd-recipe-nutrition-editor' : '.recipe-manage__grid');
        } else {
            this.revealInvalidStep();
        }
        return false;
    }

    private revealInvalidStep(): void {
        const stepIndex = this.steps.findIndex(step => !this.isStepValid(step));
        const step = this.steps[stepIndex];
        if (step === undefined) {
            return;
        }
        const invalidInstruction = !this.isInstructionValid(step);
        if (!this.expandedStepsSet().has(stepIndex)) {
            this.toggleStepExpanded(stepIndex);
        }
        this.section.set(invalidInstruction ? 'steps' : 'ingredients');
        const attribute = invalidInstruction ? 'data-step' : 'data-group';
        this.focusInvalid(`[${attribute}="${stepIndex}"]`);
    }

    private focusInvalid(selector: string): void {
        afterNextRender(
            () => {
                const scope = this.host.nativeElement.querySelector<HTMLElement>(selector);
                if (scope === null) {
                    return;
                }
                const invalid = scope.querySelector<HTMLElement>(
                    '[aria-invalid="true"], .fd-ui-form-error, .fd-ui-input--error, .fd-ui-textarea--error',
                );
                const parent = invalid?.closest('fd-ui-input,fd-ui-textarea,fd-ui-select') ?? scope;
                const target = parent.querySelector<HTMLElement>('input:not([type=file]),textarea,button[role=combobox]');
                if (target === null) {
                    return;
                }
                const details = target.closest('details');
                if (details !== null) {
                    details.open = true;
                }
                target.scrollIntoView({ block: 'center' });
                target.focus({ preventScroll: true });
            },
            { injector: this.injector },
        );
    }

    protected onSubmit(): void {
        if (
            this.isFormLocked() ||
            this.checkingLanguage() ||
            this.checkingPublication() ||
            this.anyPhotosUploading() ||
            this.hasMixedLegacyGallery()
        ) {
            return;
        }

        if (!this.validateEditor()) {
            return;
        }
        this.saveWithLanguageCheck(this.prepareRecipeDto());
    }

    private saveWithLanguageCheck(recipeData: RecipeFormSubmission): void {
        const previous = this.source();
        const text = recipeLanguageText(recipeData);
        const detected = detectRecipeLanguage(text);
        const acknowledged =
            (this.languageAcknowledgement?.language === recipeData.language &&
                !hasSubstantiallyChangedRecipeText(this.languageAcknowledgement.text, text)) ||
            (previous?.languageConfirmed === true &&
                previous.language === recipeData.language &&
                !hasSubstantiallyChangedRecipeText(recipeLanguageText(previous), text));
        if (!acknowledged && detected !== null && detected !== recipeData.language) {
            void this.confirmLanguageAndSaveAsync(recipeData, detected);
            return;
        }
        this.persistRecipe({ ...recipeData, languageConfirmed: acknowledged });
    }

    private languageAcknowledgement: { language: string; text: string } | null = null;

    private async confirmLanguageAndSaveAsync(data: RecipeFormSubmission, detected: string): Promise<void> {
        const recipe = this.source();
        this.checkingLanguage.set(true);
        try {
            const choice = await this.recipeManageFacade.confirmRecipeLanguageAsync(detected, data.language);
            if (choice === undefined || this.destroyRef.destroyed) {
                return;
            }
            // Recheck the form and its recipe before applying a deferred language choice.
            if (
                recipeLanguageText(this.prepareRecipeDto()) !== recipeLanguageText(data) ||
                this.recipeFormModel().language !== data.language ||
                this.source() !== recipe
            ) {
                return;
            }
            const language = choice === 'change' ? detected : data.language;
            this.languageAcknowledgement = choice === 'keep' ? { language, text: recipeLanguageText(data) } : null;
            this.patchRecipeFormModel({ language });
            this.persistRecipe({ ...data, language, languageConfirmed: choice === 'keep' });
        } finally {
            this.checkingLanguage.set(false);
        }
    }

    private persistRecipe(recipeData: RecipeDto): void {
        void this.persistPublishedRecipeAsync(recipeData);
    }

    private async persistPublishedRecipeAsync(recipeData: RecipeDto): Promise<void> {
        const recipe = this.source();
        const formVersion = JSON.stringify(this.prepareRecipeDto());
        const isCurrent = (): boolean =>
            !this.destroyRef.destroyed && this.source() === recipe && formVersion === JSON.stringify(this.prepareRecipeDto());
        const cancelLookup = this.recipeChanges.pipe(
            filter(() => this.source() !== recipe),
            // The recipe observable completes when the editor is destroyed.
            endWith(null),
        );

        this.checkingPublication.set(true);
        try {
            const prepared = await this.recipeManageFacade.preparePublicationAsync(recipeData, isCurrent, cancelLookup);
            if (prepared !== null && isCurrent()) {
                this.savePreparedRecipe(prepared);
            }
        } catch {
            if (isCurrent()) {
                this.recipeManageFacade.setGlobalError('RECIPE_PUBLICATION.ERROR');
            }
        } finally {
            this.checkingPublication.set(false);
        }
    }

    private savePreparedRecipe(recipeData: RecipeDto): void {
        const existingRecipe = this.recipe();
        this.recipeManageFacade.clearGlobalError();

        if (existingRecipe !== null) {
            this.recipeManageFacade.updateRecipe(existingRecipe.id, recipeData, existingRecipe.revision);
        } else if (this.suggestion() !== null) {
            this.recipeManageFacade.addRecipe({ ...recipeData, visibility: RecipeVisibility.Private }, this.suggestion()?.key);
        } else {
            this.recipeManageFacade.addRecipe(recipeData);
        }
    }

    protected async onCancelAsync(): Promise<void> {
        if (!(await this.canLeaveAsync())) {
            return;
        }
        this.confirmedNavigation = true;
        try {
            await this.recipeManageFacade.cancelManageAsync();
        } finally {
            this.confirmedNavigation = false;
        }
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- Public editor departure contract used by the router and parent view queries.
    public async canLeaveAsync(): Promise<boolean> {
        if (this.confirmedNavigation || !this.recipeSignalForm().dirty()) {
            return true;
        }
        if (this.isFormLocked()) {
            return false;
        }
        this.leaveDecision ??= this.recipeManageFacade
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

    protected onImportUrlChange(value: FdUiInputValue): void {
        this.importUrl.set(fdUiCoerceInputTextValue(value));
        this.importErrorKey.set(null);
        this.recognitionReviewKeys.set([]);
    }

    protected onImportTextChange(value: FdUiInputValue): void {
        this.importText.set(fdUiCoerceInputTextValue(value));
        this.importErrorKey.set(null);
        this.recognitionReviewKeys.set([]);
    }

    protected async applyImportDraftAsync(): Promise<void> {
        if (this.stepPhotosUploading()) {
            return;
        }

        this.recognitionReviewKeys.set([]);
        const sourceUrl = this.importUrl().trim();
        const draft = parseRecipeImportDraft({
            text: this.importText(),
            sourceUrl,
            sourceLabel: this.translateService.instant('RECIPE_MANAGE.IMPORT.SOURCE_LABEL'),
            ingredientsLabel: this.translateService.instant('RECIPE_MANAGE.IMPORT.INGREDIENTS_LABEL'),
            existingIngredients: [],
        });

        if (draft === null) {
            this.importErrorKey.set('RECIPE_MANAGE.IMPORT.EMPTY_ERROR');
            return;
        }

        const confirmed = await this.confirmImportAsync(draft);
        if (confirmed === null) {
            return;
        }
        this.patchRecipeFormModel(confirmed);
        this.recipeSignalForm().markAsDirty();
        this.stepFormManager.expandAllSteps();
        this.importErrorKey.set(null);
        this.updateSummaryFromCurrentForm();
    }

    private async confirmImportAsync(draft: Partial<RecipeFormValues>): Promise<Partial<RecipeFormValues> | null> {
        if (
            this.importPreviewOpen ||
            this.anyPhotosUploading() ||
            !this.isImportPanelVisible() ||
            this.isSubmitting() ||
            this.checkingLanguage()
        ) {
            return null;
        }
        const current = this.recipeFormModel();
        this.importPreviewOpen = true;
        try {
            const confirmed = await this.previewImport(draft, current);
            return this.destroyRef.destroyed ||
                this.recipeFormModel() !== current ||
                this.anyPhotosUploading() ||
                !this.isImportPanelVisible()
                ? null
                : confirmed;
        } finally {
            this.importPreviewOpen = false;
        }
    }
    protected async applyRecognizedDraftAsync(draft: RecipeImportResult): Promise<void> {
        this.recognitionReviewKeys.set([]);
        const confirmed = await this.confirmImportAsync(this.recognizedValues(draft));
        if (confirmed !== null) {
            this.applyRecognizedValues(confirmed);
            this.recognitionReviewKeys.set(recognizedRecipeHints(draft));
        }
    }
    private commitRecognizedDraft(draft: RecipeImportResult): void {
        this.applyRecognizedValues(this.recognizedValues(draft));
    }
    private recognizedValues(draft: RecipeImportResult): Partial<RecipeFormValues> {
        return mapRecognizedRecipe(
            draft,
            this.translateService.instant('RECIPE_MANAGE.IMPORT.SOURCE_LABEL'),
            this.translateService.instant('RECIPE_MANAGE.IMPORT.AUTHOR_NUTRITION'),
        );
    }
    private applyRecognizedValues(values: Partial<RecipeFormValues>): void {
        this.patchRecipeFormModel(values);
        this.recipeSignalForm().markAsDirty();
        this.stepFormManager.expandAllSteps();
        this.importErrorKey.set(null);
        if (values.calculateNutritionAutomatically === undefined) {
            this.updateSummaryFromCurrentForm();
            return;
        }
        this.nutritionFormManager.nutritionScaleMode.set('recipe');
        this.nutritionFormManager.initialize();
    }

    private prepareRecipeDto(): RecipeFormSubmission {
        const formValue = this.recipeFormModel();

        return buildRecipeDto(
            formValue,
            this.nutritionScaleMode(),
            this.nutritionFormManager.getServingsValue(),
            (value, scaleMode, servings) => this.recipeManageFacade.toRecipeTotal(value, scaleMode, servings),
        );
    }

    private populateForm(recipeData: Recipe): void {
        this.section.set('main');
        this.nutritionFormManager.nutritionScaleMode.set('recipe');
        const { images, ...formPatch } = buildRecipeFormPatchValue(recipeData);
        this.recipeFormModel.update(current => ({ ...current, ...formPatch, images }));

        this.stepFormManager.resetSteps();
        this.stepFormManager.populateRecipeSteps(recipeData);
        this.stepsTouched.set(false);

        this.nutritionFormManager.updateNutrientSummary(recipeData);
        this.nutritionFormManager.initialize();
        if (this.hasNoRecipeNutritionTotals(recipeData)) {
            this.nutritionFormManager.recalculateNutrientsFromForm();
        } else {
            this.nutritionFormManager.updateSummaryFromForm();
        }
    }

    private hasNoRecipeNutritionTotals(recipeData: Recipe): boolean {
        return hasNoRecipeNutritionTotals(recipeData);
    }

    // -- Nutrition calculation --

    private watchSignalFormModelChanges(): void {
        effect(() => {
            this.recipeFormModel();

            untracked(() => {
                this.updateSummaryFromCurrentForm();
            });
        });
    }

    private updateSummaryFromCurrentForm(): void {
        this.nutritionFormManager.updateSummaryFromForm();
    }

    private patchRecipeFormModel(value: Partial<RecipeFormValues>): void {
        patchSignalFormModel(this.recipeFormModel, value);
    }

    private createStepCardState(node: RecipeStepListItem['key'], touched: boolean): RecipeStepListItem['state'] {
        const step = node().value();
        return {
            title: {
                value: step.title,
                error:
                    (step.title?.length ?? 0) > RECIPE_STEP_TITLE_MAX_LENGTH
                        ? this.translateService.instant('FORM_ERRORS.MAX_LENGTH', { requiredLength: RECIPE_STEP_TITLE_MAX_LENGTH })
                        : null,
            },
            images: step.images,
            imageUrl: {
                value: step.imageUrl,
                error: null,
            },
            description: {
                value: step.description,
                error:
                    step.description.length > RECIPE_STEP_DESCRIPTION_MAX_LENGTH
                        ? this.translateService.instant('FORM_ERRORS.MAX_LENGTH', { requiredLength: RECIPE_STEP_DESCRIPTION_MAX_LENGTH })
                        : (touched || step.descriptionTouched === true) &&
                            !this.canSkipInstructions() &&
                            step.description.trim().length === 0
                          ? this.translateService.instant('RECIPE_MANAGE.STEP_DESCRIPTION_REQUIRED')
                          : null,
            },
            ingredients: Array.from(node.ingredients, key => ({
                key,
                ...this.createIngredientCardState(key().value(), touched),
                calories: this.ingredientCalories(step, key().value()),
            })),
        };
    }

    private ingredientCalories(step: StepFormValues, ingredient: IngredientFormValues): number | null {
        if ((ingredient.food === null && ingredient.nestedRecipe === null) || ingredient.amount === null || ingredient.amount <= 0) {
            return null;
        }
        return this.recipeManageFacade.calculateAutoSummary([{ ...step, ingredients: [ingredient] }]).calories;
    }

    private createIngredientCardState(
        ingredient: IngredientFormValues,
        touched: boolean,
    ): RecipeStepListItem['state']['ingredients'][number] {
        return {
            amount: {
                value: ingredient.amount,
                error: this.getIngredientAmountError(ingredient, touched || ingredient.amountTouched === true),
            },
            textName: ingredient.textName,
            amountText: ingredient.amountText,
            food: ingredient.food,
            foodName: {
                value: ingredient.foodName,
                error: this.getIngredientNameError(ingredient, touched || ingredient.foodNameTouched === true),
            },
            nestedRecipeId: ingredient.nestedRecipeId,
        };
    }

    private getIngredientNameError(ingredient: IngredientFormValues, touched: boolean): string | null {
        if ((ingredient.textName?.length ?? 0) > RECIPE_TEXT_NAME_MAX_LENGTH) {
            return this.translateService.instant('FORM_ERRORS.MAX_LENGTH', { requiredLength: RECIPE_TEXT_NAME_MAX_LENGTH });
        }
        return touched && (ingredient.foodName?.trim() ?? '') === ''
            ? this.translateService.instant('RECIPE_MANAGE.INGREDIENT_REQUIRED')
            : null;
    }

    private getIngredientAmountError(ingredient: IngredientFormValues, touched: boolean): string | null {
        if (!touched) {
            return null;
        }
        if (typeof ingredient.textName === 'string') {
            return (ingredient.amountText?.length ?? 0) > RECIPE_TEXT_AMOUNT_MAX_LENGTH
                ? this.translateService.instant('FORM_ERRORS.MAX_LENGTH', { requiredLength: RECIPE_TEXT_AMOUNT_MAX_LENGTH })
                : null;
        }
        if (ingredient.amount === null) {
            return this.translateService.instant('RECIPE_MANAGE.INGREDIENT_AMOUNT_REQUIRED');
        }

        if (!Number.isFinite(ingredient.amount)) {
            return this.translateService.instant('FORM_ERRORS.INVALID_NUMBER');
        }

        if (ingredient.amount > RECIPE_MAX_INGREDIENT_AMOUNT) {
            return this.translateService.instant('FORM_ERRORS.INVALID_MAX_AMOUNT', { max: RECIPE_MAX_INGREDIENT_AMOUNT });
        }

        if (ingredient.amount <= 0) {
            return this.translateService.instant('FORM_ERRORS.MEAL.INVALID_MIN_AMOUNT');
        }

        return null;
    }

    protected readonly areStepsValid = computed(() => this.steps.length > 0 && this.steps.every(step => this.isStepValid(step)));

    private isStepValid(step: StepFormValues): boolean {
        return this.isInstructionValid(step) && step.ingredients.every(ingredient => this.isIngredientValid(ingredient));
    }
    private hasStepDetails(step: StepFormValues): boolean {
        return (
            (step.title?.trim().length ?? 0) > 0 ||
            (step.imageUrl !== null && step.imageUrl.kind !== 'empty') ||
            (step.images?.length ?? 0) > 0
        );
    }

    private isInstructionValid(step: StepFormValues): boolean {
        return (
            (this.canSkipInstructions() || step.description.trim().length > 0) &&
            step.description.length <= RECIPE_STEP_DESCRIPTION_MAX_LENGTH &&
            (step.title?.length ?? 0) <= RECIPE_STEP_TITLE_MAX_LENGTH
        );
    }

    private isIngredientValid(ingredient: IngredientFormValues): boolean {
        if (typeof ingredient.textName === 'string') {
            return this.isTextIngredientValid(ingredient.textName, ingredient.amountText);
        }
        return (
            ingredient.foodName !== null &&
            ingredient.foodName.trim().length > 0 &&
            ingredient.amount !== null &&
            Number.isFinite(ingredient.amount) &&
            ingredient.amount > 0 &&
            ingredient.amount <= RECIPE_MAX_INGREDIENT_AMOUNT
        );
    }

    private isTextIngredientValid(name: string, amountText: string | null | undefined): boolean {
        return (
            name.trim().length > 0 &&
            name.length <= RECIPE_TEXT_NAME_MAX_LENGTH &&
            (amountText?.length ?? 0) <= RECIPE_TEXT_AMOUNT_MAX_LENGTH
        );
    }

    private patchStep(stepIndex: number, patch: Partial<StepFormValues>): void {
        this.patchRecipeFormModel({
            steps: this.steps.map((step, currentIndex) =>
                currentIndex === stepIndex
                    ? {
                          ...step,
                          ...patch,
                      }
                    : step,
            ),
        });
        this.updateSummaryFromCurrentForm();
    }
}

type RecipeManageHeaderState = {
    titleKey: string;
    submitLabelKey: string;
};
