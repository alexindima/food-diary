import { HttpStatusCode } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, form, max, min, required } from '@angular/forms/signals';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize } from 'rxjs';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { getRecordProperty } from '../../../shared/lib/unknown-value.utils';
import { RecipeVisibility } from '../../../shared/models/recipe.data';
import type { RecipeId } from '../../../shared/models/semantics/entity-id';
import { RecipeService } from '../api/recipe.service';
import { RECIPE_MAX_COOKED_WEIGHT, RECIPE_MIN_COOKED_WEIGHT } from '../components/manage/recipe-manage-lib/recipe-manage-form.mapper';
import { canWeighRecipe } from './recipe-weight';

@Injectable()
export class RecipeWeightFacade {
    public readonly dialog = inject(FdUiDialogRef<unknown, boolean>);
    private readonly id = inject<{ recipeId: RecipeId }>(FD_UI_DIALOG_DATA).recipeId;
    private readonly api = inject(RecipeService);
    private readonly translate = inject(TranslateService);
    private readonly toast = inject(FdUiToastService);
    private readonly destroy = inject(DestroyRef);
    public readonly locale = injectCurrentLanguage();
    public readonly saving = signal(false);
    public readonly stale = signal(false);
    public readonly source = rxResource({ stream: () => this.api.getForEdit(this.id) });
    public readonly recipe = computed(() => (this.source.hasValue() ? this.source.value() : null));
    public readonly unavailable = computed(() => {
        const recipe = this.recipe();
        if (this.source.error() !== undefined) {
            return 'RECIPE_DETAIL.EDIT_LOAD_ERROR';
        }
        if (recipe?.isOwnedByCurrentUser !== true || (recipe.revision?.trim() ?? '') === '' || recipe.id !== this.id) {
            return 'RECIPE_DETAIL.EDIT_UNAVAILABLE';
        }
        return canWeighRecipe(recipe) ? null : 'RECIPE_DETAIL.EDIT_IN_USE';
    });
    public readonly moderated = computed(
        () => this.recipe()?.visibility === RecipeVisibility.Public || Boolean(this.recipe()?.publicationStatus),
    );
    public readonly grams = linkedSignal(() => this.recipe()?.cookedWeightGrams ?? null);
    public readonly weight = form(this.grams, path => {
        disabled(path, { when: () => this.saving() || this.stale() });
        required(path);
        min(path, RECIPE_MIN_COOKED_WEIGHT);
        max(path, RECIPE_MAX_COOKED_WEIGHT);
    });
    public readonly invalid = computed(() => this.weight().invalid() || !Number.isFinite(this.grams()));
    public readonly perServing = computed(() => {
        const count = this.recipe()?.servings ?? 0;
        const value = this.grams();
        return value !== null && count > 0 && !this.invalid() ? value / count : null;
    });
    public readonly unchanged = computed(() => this.grams() === this.recipe()?.cookedWeightGrams);

    public save(): void {
        const recipe = this.recipe();
        const grams = this.grams();
        if (
            grams === null ||
            typeof recipe?.revision !== 'string' ||
            this.saving() ||
            this.stale() ||
            this.unavailable() !== null ||
            this.unchanged() ||
            this.invalid()
        ) {
            this.weight().markAsTouched();
            return;
        }
        this.saving.set(true);
        this.api
            .updateCookedWeight(recipe, grams, recipe.revision)
            .pipe(
                takeUntilDestroyed(this.destroy),
                finalize(() => {
                    this.saving.set(false);
                }),
            )
            .subscribe({
                next: result => {
                    const key = Boolean(result.publicationStatus)
                        ? 'RECIPE_MANAGE.QUICK_WEIGHT.PENDING'
                        : 'RECIPE_MANAGE.QUICK_WEIGHT.SAVED';
                    this.toast.success(this.translate.instant(key));
                    this.dialog.close(true);
                },
                error: (error: unknown) => {
                    if (getRecordProperty(error, 'status') === HttpStatusCode.Conflict) {
                        this.stale.set(true);
                        return;
                    }
                    this.toast.error(this.translate.instant('RECIPE_MANAGE.QUICK_WEIGHT.FAILED'));
                },
            });
    }
}
