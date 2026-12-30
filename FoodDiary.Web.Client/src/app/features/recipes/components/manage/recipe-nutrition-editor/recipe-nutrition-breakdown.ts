import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { getLocalizedNumberFormatter } from '../../../../../shared/i18n/localized-number-formatter';
import {
    ALCOHOL_CALORIES_PER_GRAM,
    CARB_CALORIES_PER_GRAM,
    DEFAULT_NUTRITION_BASE_AMOUNT,
    FAT_CALORIES_PER_GRAM,
    PROTEIN_CALORIES_PER_GRAM,
} from '../../../../../shared/lib/nutrition.constants';
import type { NutritionScaleMode, RecipeFormValues } from '../recipe-manage-lib/recipe-manage.types';
import { RECIPE_MAX_COOKED_WEIGHT, RECIPE_MIN_COOKED_WEIGHT } from '../recipe-manage-lib/recipe-manage-form.mapper';

type NutritionView = NutritionScaleMode | 'hundred';
const SHORT_CALORIES_LENGTH = 4;

@Component({
    selector: 'fd-recipe-nutrition-breakdown',
    imports: [TranslatePipe, FdUiSegmentedToggleComponent],
    templateUrl: './recipe-nutrition-breakdown.html',
    styleUrl: './recipe-nutrition-breakdown.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeNutritionBreakdownComponent {
    private readonly language = injectCurrentLanguage();

    public readonly form = input.required<FieldTree<RecipeFormValues>>();
    public readonly cookedWeightGrams = input.required<number | null>();
    public readonly inputScale = input.required<NutritionScaleMode>();
    protected readonly view = signal<NutritionView>('portion');
    protected readonly options: Array<FdUiSegmentedToggleOption<NutritionView>> = [
        { value: 'portion', labelKey: 'RECIPE_MANAGE.NUTRITION_VIEW.PORTION' },
        { value: 'hundred', labelKey: 'RECIPE_MANAGE.NUTRITION_VIEW.HUNDRED' },
        { value: 'recipe', labelKey: 'RECIPE_MANAGE.NUTRITION_VIEW.TOTAL' },
    ];

    // Previewing a different basis never mutates the input fields or the recipe totals.
    private readonly displayFactor = computed(() => {
        const servings = this.form().servings().value();
        const count = Number.isInteger(servings) && servings > 0 ? servings : 1;
        const total = this.inputScale() === 'portion' ? count : 1;
        if (this.view() === 'hundred') {
            const weight = this.cookedWeightGrams();
            return weight !== null && Number.isFinite(weight) && weight >= RECIPE_MIN_COOKED_WEIGHT && weight <= RECIPE_MAX_COOKED_WEIGHT
                ? (total * DEFAULT_NUTRITION_BASE_AMOUNT) / weight
                : null;
        }
        return this.view() === 'portion' ? total / count : total;
    });

    protected readonly breakdown = computed(() => {
        const factor = this.displayFactor();
        if (factor === null) {
            return null;
        }
        const form = this.form();
        const kcal = getLocalizedNumberFormatter(this.language());
        const grams = getLocalizedNumberFormatter(this.language(), 0, 1);
        const format = (value: number | null, formatter: Intl.NumberFormat): string | null =>
            value !== null && Number.isFinite(value) && value >= 0 ? formatter.format(value * factor) : null;
        const calories = format(form.manualCalories().value(), kcal);
        const proteins = form.manualProteins().value();
        const fats = form.manualFats().value();
        const carbs = form.manualCarbs().value();
        const alcohol = form.manualAlcohol().value();
        const rows = [
            { key: 'PROTEINS', value: format(proteins, grams) },
            { key: 'FATS', value: format(fats, grams) },
            { key: 'CARBS', value: format(carbs, grams) },
            { key: 'FIBER', value: format(form.manualFiber().value(), grams) },
        ];
        if (alcohol !== null && alcohol > 0) {
            rows.push({ key: 'ALCOHOL', value: format(alcohol, grams) });
        }
        return {
            calories,
            compact: (calories?.length ?? 0) > SHORT_CALORIES_LENGTH,
            rows,
            ring: ringStops(proteins, fats, carbs, alcohol),
        };
    });
}

function ringStops(
    proteins: number | null,
    fats: number | null,
    carbs: number | null,
    alcohol: number | null,
): { empty: boolean; proteins: number; fats: number; carbs: number } {
    const safe = (value: number | null): number => (value !== null && Number.isFinite(value) && value > 0 ? value : 0);
    const p = safe(proteins) * PROTEIN_CALORIES_PER_GRAM;
    const pf = p + safe(fats) * FAT_CALORIES_PER_GRAM;
    const pfc = pf + safe(carbs) * CARB_CALORIES_PER_GRAM;
    const energy = pfc + safe(alcohol) * ALCOHOL_CALORIES_PER_GRAM;
    return {
        empty: energy === 0,
        proteins: p / (energy === 0 ? 1 : energy),
        fats: pf / (energy === 0 ? 1 : energy),
        carbs: pfc / (energy === 0 ? 1 : energy),
    };
}
