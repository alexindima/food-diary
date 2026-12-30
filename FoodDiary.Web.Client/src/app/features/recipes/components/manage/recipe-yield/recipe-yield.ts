import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent, FdUiInputComponent } from 'fd-ui-kit';
import { FD_VALIDATION_ERRORS, type FdValidationErrors, resolveSignalFormFieldError } from 'fd-ui-kit/form-error/fd-ui-form-error';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import type { RecipeFormValues } from '../recipe-manage-lib/recipe-manage.types';
import {
    RECIPE_MAX_COOKED_WEIGHT,
    RECIPE_MAX_INTEGER_VALUE,
    RECIPE_MIN_COOKED_WEIGHT,
} from '../recipe-manage-lib/recipe-manage-form.mapper';

@Component({
    selector: 'fd-recipe-yield',
    imports: [FormField, TranslatePipe, LocalizedNumberPipe, FdUiCardComponent, FdUiIconComponent, FdUiInputComponent, FdUiButtonComponent],
    templateUrl: './recipe-yield.html',
    styleUrl: './recipe-yield.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeYieldComponent {
    private readonly translate = inject(TranslateService);
    private readonly errors = inject<FdValidationErrors>(FD_VALIDATION_ERRORS, { optional: true });
    public readonly form = input.required<FieldTree<RecipeFormValues>>();
    protected readonly locale = injectCurrentLanguage();
    protected readonly maxServings = RECIPE_MAX_INTEGER_VALUE;
    protected readonly perServing = computed(() => {
        const tree = this.form();
        const weight = tree.cookedWeightGrams().value();
        const count = tree.servings().value();
        return weight !== null &&
            weight >= RECIPE_MIN_COOKED_WEIGHT &&
            weight <= RECIPE_MAX_COOKED_WEIGHT &&
            count > 0 &&
            Number.isInteger(count)
            ? weight / count
            : null;
    });
    protected readonly servingError = computed(() => {
        this.locale();
        const control = this.form().servings;
        if (control().touched() && control().getError('integer') !== undefined) {
            return this.translate.instant('RECIPE_MANAGE.SERVINGS_INTEGER_ERROR');
        }
        return resolveSignalFormFieldError(control, this.errors, this.translate);
    });
    protected readonly weightError = computed(() => {
        this.locale();
        const control = this.form().cookedWeightGrams();
        return control.invalid() && (control.touched() || control.dirty())
            ? this.translate.instant('RECIPE_MANAGE.EDITOR.WEIGHT_ERROR')
            : null;
    });
    protected adjust(delta: number): void {
        const field = this.form().servings();
        const current = field.value();
        field.value.set(Number.isInteger(current) ? Math.max(1, Math.min(this.maxServings, current + delta)) : 1);
        field.markAsDirty();
        field.markAsTouched();
    }
}
