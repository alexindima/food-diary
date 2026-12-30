import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FD_VALIDATION_ERRORS, type FdValidationErrors, resolveSignalFormFieldError } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiSelectComponent, type FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';

import { RecipeVisibility } from '../../../../../shared/models/recipe.data';
import type { RecipeFormValues } from '../recipe-manage-lib/recipe-manage.types';

@Component({
    selector: 'fd-recipe-notes',
    imports: [FormField, TranslatePipe, FdUiCardComponent, FdUiIconComponent, FdUiTextareaComponent, FdUiSelectComponent],
    templateUrl: './recipe-notes.html',
    styleUrl: './recipe-notes.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeNotesComponent {
    private readonly translateService = inject(TranslateService);
    private readonly validationErrors = inject<FdValidationErrors>(FD_VALIDATION_ERRORS, { optional: true });
    private readonly languageChange = toSignal(this.translateService.onLangChange);

    public readonly form = input.required<FieldTree<RecipeFormValues>>();
    public readonly privateOnly = input(false);
    protected readonly selectedVisibility = this.translateService.translate(() => this.visibilityKey(this.form().visibility().value()));
    protected readonly visibilitySelectOptions = computed<Array<FdUiSelectOption<RecipeVisibility>>>(() => {
        this.languageChange();
        return Object.values(RecipeVisibility).map(value => ({ value, label: this.translateService.instant(this.visibilityKey(value)) }));
    });

    protected readonly fieldErrors = computed(() => {
        this.languageChange();
        const form = this.form();
        return {
            description: resolveSignalFormFieldError(form.description, this.validationErrors, this.translateService),
            visibility: resolveSignalFormFieldError(form.visibility, this.validationErrors, this.translateService),
            comment: resolveSignalFormFieldError(form.comment, this.validationErrors, this.translateService),
        };
    });
    private visibilityKey(visibility: RecipeVisibility): string {
        return `RECIPE_VISIBILITY.${visibility}`;
    }
}
