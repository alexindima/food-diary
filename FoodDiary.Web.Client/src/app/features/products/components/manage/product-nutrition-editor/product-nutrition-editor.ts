import { ChangeDetectionStrategy, Component, computed, inject, input, model, output } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FD_VALIDATION_ERRORS, type FdValidationErrors, resolveSignalFormFieldError } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiPieChartComponent } from 'fd-ui-kit/pie-chart/fd-ui-pie-chart';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import {
    NutritionEditorComponent,
    type NutritionEditorFieldErrors,
    type NutritionEditorSignalForm,
    type NutritionEditorWarning,
    type NutritionMacroState,
} from '../../../../../components/shared/nutrition-editor/nutrition-editor';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { getLocalizedNumberFormatter } from '../../../../../shared/i18n/localized-number-formatter';
import { DEFAULT_CALORIE_MISMATCH_THRESHOLD, DEFAULT_NUTRITION_BASE_AMOUNT } from '../../../../../shared/lib/nutrition.constants';
import { calculateCalorieMismatchWarning, calculateMacroBarState } from '../../../../../shared/lib/nutrition-form.utils';
import { MeasurementUnit } from '../../../../../shared/models/product.data';
import {
    getProductMaxCaloriesPerBaseForUnit,
    getProductMaxNutrientPerBaseForUnit,
    getProductMaxNutritionDisplayForUnit,
} from '../../../lib/product-manage.constants';
import type { NutritionMode, ProductFormValues } from '../product-manage-lib/product-manage-form.types';
import { productPortionPreview } from './product-portion-preview';

const PORTION_DIGITS = 3;

@Component({
    selector: 'fd-product-nutrition-editor',
    imports: [
        TranslatePipe,
        FdUiIconComponent,
        FdUiPieChartComponent,
        LocalizedNumberPipe,
        FdUiHintDirective,
        FdUiCardComponent,
        FdUiButtonComponent,
        FdUiSegmentedToggleComponent,
        NutritionEditorComponent,
    ],
    templateUrl: './product-nutrition-editor.html',
    styleUrl: './product-nutrition-editor.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductNutritionEditorComponent {
    private readonly translateService = inject(TranslateService);
    private readonly validationErrors = inject<FdValidationErrors>(FD_VALIDATION_ERRORS, { optional: true });

    protected readonly language = injectCurrentLanguage();
    protected readonly preview = computed(() => productPortionPreview(this.form()().value(), this.nutritionMode()));
    protected readonly segments = computed(() => {
        this.language();
        const { macros } = this.preview();
        if (macros.some(macro => macro.amount === null)) {
            return [];
        }
        return macros.map(macro => ({
            label: this.translateService.instant(macro.label),
            value: (macro.amount ?? 0) * macro.factor,
            color: `var(--fd-color-nutrition-${macro.key})`,
        }));
    });

    public readonly form = input.required<FieldTree<ProductFormValues>>();
    public readonly nutritionMode = model.required<NutritionMode>();
    public readonly amountChange = output<number>();
    protected readonly maxCalories = computed(() =>
        this.getAllowedNutritionMax(getProductMaxCaloriesPerBaseForUnit(this.form().baseUnit().value())),
    );
    protected readonly maxNutrient = computed(() =>
        this.getAllowedNutritionMax(getProductMaxNutrientPerBaseForUnit(this.form().baseUnit().value())),
    );
    protected readonly macroBarState = computed(() => this.calculateMacroDistribution());
    protected readonly nutritionWarning = computed(() => this.calculateCalorieWarning());
    protected readonly nutritionModeOptions = computed(() => {
        this.language();
        return this.buildNutritionModeOptions();
    });
    protected readonly nutritionForm = computed<NutritionEditorSignalForm>(() => {
        const form = this.form();
        return {
            calories: form.caloriesPerBase,
            proteins: form.proteinsPerBase,
            fats: form.fatsPerBase,
            carbs: form.carbsPerBase,
            fiber: form.fiberPerBase,
            alcohol: form.alcoholPerBase,
        };
    });
    protected readonly nutritionFieldErrors = computed<NutritionEditorFieldErrors>(() => {
        const form = this.form();
        return {
            calories: this.getFieldError(form.caloriesPerBase),
            proteins: this.getFieldError(form.proteinsPerBase),
            fats: this.getFieldError(form.fatsPerBase),
            carbs: this.getFieldError(form.carbsPerBase),
            fiber: this.getFieldError(form.fiberPerBase),
            alcohol: this.getFieldError(form.alcoholPerBase),
        };
    });

    protected adjustServing(next: number | null): void {
        if (next !== null) {
            this.amountChange.emit(next);
        }
    }

    protected readonly caloriesError = computed(() => {
        this.language();
        const fieldError = this.nutritionFieldErrors().calories;
        if (fieldError !== null && fieldError !== undefined) {
            return null;
        }

        const control = this.form().caloriesPerBase();
        return (control.touched() || control.dirty()) && control.value() === null
            ? this.translateService.instant('PRODUCT_MANAGE.NUTRITION_ERRORS.CALORIES_REQUIRED')
            : null;
    });

    private buildNutritionModeOptions(): Array<FdUiSegmentedToggleOption<NutritionMode>> {
        const baseUnit = this.form().baseUnit().value();
        const amount = this.getDefaultBaseAmount(baseUnit);
        const portion = this.preview().amount;
        const formatted = portion === null ? '' : getLocalizedNumberFormatter(this.language(), 0, PORTION_DIGITS).format(portion);
        const unitLabel = this.translateService.instant(`GENERAL.UNITS.${baseUnit}`);

        return [
            {
                value: 'base',
                label: this.translateService.instant('PRODUCT_MANAGE.NUTRITION_MODE.BASE', {
                    amount,
                    unit: unitLabel,
                }),
            },
            {
                value: 'portion',
                label:
                    this.translateService.instant('PRODUCT_MANAGE.NUTRITION_MODE.PORTION') +
                    (formatted.length > 0 ? ` ${formatted} ${unitLabel}` : ''),
            },
        ];
    }

    private getDefaultBaseAmount(unit: MeasurementUnit): number {
        return unit === MeasurementUnit.PCS ? 1 : DEFAULT_NUTRITION_BASE_AMOUNT;
    }

    private getAllowedNutritionMax(maxPerBase: number): number {
        if (this.nutritionMode() !== 'portion') {
            return maxPerBase;
        }

        return getProductMaxNutritionDisplayForUnit(maxPerBase, this.form().baseUnit().value());
    }

    private getCurrentPortionNutritionMax(maxPerBase: number): number {
        const form = this.form();
        const baseUnit = form.baseUnit().value();
        const baseAmount = this.getDefaultBaseAmount(baseUnit);
        const portionAmount = this.getNumberValue(form.defaultPortionAmount().value());
        return portionAmount > 0 ? maxPerBase * (portionAmount / baseAmount) : maxPerBase;
    }

    private calculateCalorieWarning(): NutritionEditorWarning | null {
        const form = this.form();
        const calories = this.getNumberValue(form.caloriesPerBase().value());
        const proteins = this.getNumberValue(form.proteinsPerBase().value());
        const fats = this.getNumberValue(form.fatsPerBase().value());
        const carbs = this.getNumberValue(form.carbsPerBase().value());
        const fiber = this.getNumberValue(form.fiberPerBase().value());
        const alcohol = this.getNumberValue(form.alcoholPerBase().value());
        if (this.hasCurrentPortionNutritionWarning({ calories, proteins, fats, carbs, fiber, alcohol })) {
            return { kind: 'text', messageKey: 'PRODUCT_MANAGE.NUTRITION_WARNINGS.PORTION_LIMIT' };
        }

        if (form.proteinsPerBase().value() === null || form.carbsPerBase().value() === null || form.fatsPerBase().value() === null) {
            return null;
        }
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

    private hasCurrentPortionNutritionWarning(values: ProductNutritionValues): boolean {
        if (this.nutritionMode() !== 'portion') {
            return false;
        }

        const baseUnit = this.form().baseUnit().value();
        const maxCalories = this.getCurrentPortionNutritionMax(getProductMaxCaloriesPerBaseForUnit(baseUnit));
        const maxNutrient = this.getCurrentPortionNutritionMax(getProductMaxNutrientPerBaseForUnit(baseUnit));
        return (
            values.calories > maxCalories ||
            values.proteins > maxNutrient ||
            values.fats > maxNutrient ||
            values.carbs > maxNutrient ||
            values.fiber > maxNutrient ||
            values.alcohol > maxNutrient
        );
    }

    private calculateMacroDistribution(): NutritionMacroState {
        const form = this.form();
        const proteins = this.getNumberValue(form.proteinsPerBase().value());
        const fats = this.getNumberValue(form.fatsPerBase().value());
        const carbs = this.getNumberValue(form.carbsPerBase().value());
        return calculateMacroBarState(proteins, fats, carbs);
    }

    private getNumberValue(value: number | null): number {
        if (value === null) {
            return 0;
        }

        return Number.isFinite(value) ? Math.max(0, value) : 0;
    }

    private getFieldError(field: NutritionEditorSignalForm[keyof NutritionEditorSignalForm]): string | null {
        if (field().errors()[0]?.kind === 'required') {
            return null;
        }

        if (this.nutritionMode() === 'portion') {
            const unit = this.form().baseUnit().value();
            const max = this.getCurrentPortionNutritionMax(
                field === this.form().caloriesPerBase
                    ? getProductMaxCaloriesPerBaseForUnit(unit)
                    : getProductMaxNutrientPerBaseForUnit(unit),
            );
            if (this.getNumberValue(field().value()) > max) {
                return this.translateService.instant('PRODUCT_MANAGE.LIMIT', {
                    max: getLocalizedNumberFormatter(this.language(), 0, PORTION_DIGITS).format(max),
                });
            }
        }
        return resolveSignalFormFieldError(field, this.validationErrors, this.translateService);
    }
}

type ProductNutritionValues = {
    alcohol: number;
    calories: number;
    carbs: number;
    fats: number;
    fiber: number;
    proteins: number;
};
