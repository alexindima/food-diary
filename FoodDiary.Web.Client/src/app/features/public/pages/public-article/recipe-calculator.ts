import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSegmentedToggleComponent } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

const sample = { calories: 900, cooked: 600, serving: 150 };
const presets = { small: 150, regular: 300, large: 450 };
const maxAmount = 1000000;

@Component({
    selector: 'fd-recipe-calculator',
    imports: [FormField, TranslatePipe, FdUiInputComponent, FdUiSegmentedToggleComponent],
    templateUrl: './recipe-calculator.html',
    styleUrl: './recipe-calculator.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeCalculatorComponent {
    private readonly translate = inject(TranslateService);
    private readonly amounts = signal({ ...sample });
    private readonly numberFormat = computed(
        () => new Intl.NumberFormat(this.translate.currentLang() ?? 'en', { maximumSignificantDigits: 16 }),
    );
    protected readonly fields = form(this.amounts);
    protected readonly keys = ['calories', 'cooked', 'serving'] as const;
    protected readonly presets = Object.values(presets).map(grams => ({
        value: String(grams),
        labelKey: `PUBLIC_PAGES.RECIPE_GUIDE.MATH.PRESETS.${grams}`,
    }));
    protected readonly selected = computed(() => String(this.amounts().serving));
    protected readonly result = computed(() => {
        const values = this.amounts();
        const { calories, cooked, serving } = values;
        const format = this.numberFormat();
        const invalid = this.keys.find(key => !Number.isFinite(values[key]) || values[key] <= 0 || values[key] > maxAmount);
        if (invalid !== undefined) {
            return {
                error: `PUBLIC_PAGES.RECIPE_GUIDE.MATH.INVALID.${invalid}`,
                limit: format.format(invalid === 'serving' ? cooked : maxAmount),
            };
        }
        if (serving > cooked) {
            return { error: 'PUBLIC_PAGES.RECIPE_GUIDE.MATH.TOO_LARGE', limit: format.format(cooked) };
        }
        return {
            calories: format.format(calories),
            cooked: format.format(cooked),
            serving: format.format(serving),
            total: format.format(Math.round((calories * serving) / cooked)),
        };
    });

    protected setServing(value: string): void {
        this.fields.serving().value.set(Number(value));
    }
}
