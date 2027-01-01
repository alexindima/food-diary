import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import type { FieldTree } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardHeaderDirective, FdUiCardTitleDirective, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FD_VALIDATION_ERRORS, type FdValidationErrors, resolveSignalFormFieldError } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiMenuComponent, FdUiMenuItemComponent, FdUiMenuTriggerDirective } from 'fd-ui-kit/menu';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import {
    NutritionEditorComponent,
    type NutritionEditorFieldErrors,
    type NutritionEditorSignalForm,
    type NutritionEditorWarning,
    type NutritionMacroState,
} from '../../../../../components/shared/nutrition-editor/nutrition-editor';
import {
    DEFAULT_CALORIE_MISMATCH_THRESHOLD,
    MANUAL_NUTRITION_MAX_CALORIES,
    MANUAL_NUTRITION_MAX_NUTRIENT,
} from '../../../../../shared/lib/nutrition.constants';
import {
    calculateCalorieMismatchWarning,
    calculateMacroBarState,
    checkCaloriesError,
    checkMacrosError,
} from '../../../../../shared/lib/nutrition-form.utils';
import type { NutritionMode, NutritionScaleMode, RecipeFormValues } from '../recipe-manage-lib/recipe-manage.types';
import { RecipeNutritionBreakdownComponent } from './recipe-nutrition-breakdown';

@Component({
    selector: 'fd-recipe-nutrition-editor',
    imports: [
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        TranslatePipe,
        FdUiIconComponent,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        FdUiSegmentedToggleComponent,
        NutritionEditorComponent,
        RecipeNutritionBreakdownComponent,
    ],
    templateUrl: './recipe-nutrition-editor.html',
    styleUrl: './recipe-nutrition-editor.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeNutritionEditorComponent {
    private readonly translateService = inject(TranslateService);
    private readonly validationErrors: FdValidationErrors = {
        ...inject(FD_VALIDATION_ERRORS),
        recipeTotalMax: () => 'RECIPE_MANAGE.MANUAL_TOTAL_MAX',
    };

    private readonly language = toSignal(this.translateService.onLangChange, {
        initialValue: null,
    });

    public readonly form = input.required<FieldTree<RecipeFormValues>>();
    public readonly nutritionMode = input.required<NutritionMode>();
    public readonly nutritionScaleMode = input.required<NutritionScaleMode>();
    public readonly cookedWeightGrams = input<number | null>(null);
    public readonly preview = input(false);
    protected readonly missingIngredientCount = computed(() =>
        this.form()
            .steps()
            .value()
            .flatMap(step => step.ingredients)
            .reduce(
                (count, item) =>
                    count +
                    (typeof item.textName === 'string' || (item.food?.unknownNutrients?.length ?? 0) > 0
                        ? 1
                        : (item.nestedRecipe?.missingIngredientCount ?? 0)),
                0,
            ),
    );
    protected readonly maxCalories = MANUAL_NUTRITION_MAX_CALORIES;
    protected readonly maxNutrient = MANUAL_NUTRITION_MAX_NUTRIENT;
    protected readonly nutritionWarning = computed(() => this.calculateCalorieWarning());
    protected readonly nutritionModeOptions = computed(() => {
        this.language();
        return this.buildNutritionModeOptions();
    });
    protected readonly nutritionScaleModeOptions = computed(() => {
        this.language();
        return this.buildNutritionScaleModeOptions();
    });
    protected readonly isNutritionReadonly = computed(() => this.nutritionMode() === 'auto');
    protected readonly showManualNutritionHint = computed(() => !this.isNutritionReadonly() && !this.preview());
    protected readonly currentModeLabel = computed(() =>
        this.isNutritionReadonly() ? 'RECIPE_MANAGE.NUTRITION_MODE.AUTO' : 'RECIPE_MANAGE.NUTRITION_MODE.MANUAL',
    );
    protected readonly partialCount = computed(() => (this.isNutritionReadonly() ? this.missingIngredientCount() : 0));
    protected readonly macroBarState = computed<NutritionMacroState>(() => {
        const form = this.form();
        return calculateMacroBarState(
            this.getNumberValue(form.manualProteins().value()),
            this.getNumberValue(form.manualFats().value()),
            this.getNumberValue(form.manualCarbs().value()),
        );
    });
    protected readonly nutritionForm = computed<NutritionEditorSignalForm>(() => {
        const form = this.form();
        return {
            calories: form.manualCalories,
            proteins: form.manualProteins,
            fats: form.manualFats,
            carbs: form.manualCarbs,
            fiber: form.manualFiber,
            alcohol: form.manualAlcohol,
        };
    });
    protected readonly nutritionFieldErrors = computed<NutritionEditorFieldErrors>(() => {
        this.language();
        if (this.nutritionMode() === 'auto') {
            return {};
        }

        const form = this.form();
        return {
            calories: this.getFieldError(form.manualCalories),
            proteins: this.getFieldError(form.manualProteins),
            fats: this.getFieldError(form.manualFats),
            carbs: this.getFieldError(form.manualCarbs),
            fiber: this.getFieldError(form.manualFiber),
            alcohol: this.getFieldError(form.manualAlcohol),
        };
    });

    public readonly nutritionModeChange = output<string>();
    public readonly nutritionScaleModeChange = output<string>();

    protected readonly caloriesError = computed(() => {
        this.language();
        if (this.nutritionMode() === 'auto') {
            return null;
        }

        const fieldError = this.nutritionFieldErrors().calories;
        if (fieldError !== null && fieldError !== undefined) {
            return null;
        }

        return checkCaloriesError(this.getControlState('manualCalories'))
            ? this.translateService.instant('PRODUCT_MANAGE.NUTRITION_ERRORS.CALORIES_REQUIRED')
            : null;
    });

    protected readonly macrosError = computed(() => {
        this.language();
        if (this.nutritionMode() === 'auto') {
            return null;
        }

        return checkMacrosError([
            this.getControlState('manualProteins'),
            this.getControlState('manualFats'),
            this.getControlState('manualCarbs'),
            this.getControlState('manualAlcohol'),
        ])
            ? this.translateService.instant('PRODUCT_MANAGE.NUTRITION_ERRORS.MACROS_REQUIRED')
            : null;
    });

    private buildNutritionModeOptions(): FdUiSegmentedToggleOption[] {
        return [
            {
                value: 'auto',
                label: this.translateService.instant('RECIPE_MANAGE.NUTRITION_MODE.AUTO'),
            },
            {
                value: 'manual',
                label: this.translateService.instant('RECIPE_MANAGE.NUTRITION_MODE.MANUAL'),
            },
        ];
    }

    private buildNutritionScaleModeOptions(): FdUiSegmentedToggleOption[] {
        return [
            {
                value: 'recipe',
                label: this.translateService.instant('RECIPE_MANAGE.NUTRITION_SCALE_MODE.RECIPE'),
            },
            {
                value: 'portion',
                label: this.translateService.instant('RECIPE_MANAGE.NUTRITION_SCALE_MODE.PORTION'),
            },
        ];
    }

    private calculateCalorieWarning(): NutritionEditorWarning | null {
        if (this.nutritionMode() === 'auto') {
            return null;
        }

        const form = this.form();
        const calories = this.getNumberValue(form.manualCalories().value());
        const proteins = this.getNumberValue(form.manualProteins().value());
        const fats = this.getNumberValue(form.manualFats().value());
        const carbs = this.getNumberValue(form.manualCarbs().value());
        const alcohol = this.getNumberValue(form.manualAlcohol().value());
        const warning = calculateCalorieMismatchWarning({
            calories,
            proteins,
            fats,
            carbs,
            alcohol,
            threshold: DEFAULT_CALORIE_MISMATCH_THRESHOLD,
        });
        return warning === null ? null : { kind: 'caloriesMismatch', ...warning };
    }

    private getNumberValue(value: number | null): number {
        const normalized = value ?? 0;
        return Number.isFinite(normalized) ? Math.max(0, normalized) : 0;
    }

    private getControlState(
        field: keyof Pick<RecipeFormValues, 'manualCalories' | 'manualProteins' | 'manualFats' | 'manualCarbs' | 'manualAlcohol'>,
    ): {
        value: number | null;
        touched: boolean;
        dirty: boolean;
    } {
        const state = this.form()[field]();
        return {
            value: state.value(),
            touched: state.touched(),
            dirty: state.dirty(),
        };
    }

    private getFieldError(field: NutritionEditorSignalForm[keyof NutritionEditorSignalForm]): string | null {
        return resolveSignalFormFieldError(field, this.validationErrors, this.translateService);
    }
}
