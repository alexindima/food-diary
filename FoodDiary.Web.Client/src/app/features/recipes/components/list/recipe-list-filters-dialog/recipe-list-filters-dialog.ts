import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiSelectComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { RECIPE_FILTER_MAX_TOTAL_TIME, recipeSort, recipeSortOptions } from '../../../lib/list/recipe-list-query';
import { injectRecipeCategoryOptions } from '../../../lib/recipe-category-options';
import type {
    RecipeLibraryFiltersData,
    RecipeLibraryFiltersResult,
    RecipeListFiltersDialogData,
    RecipeListFiltersDialogResult,
} from './recipe-list-filters-dialog.types';

@Component({
    selector: 'fd-recipe-list-filters-dialog',
    imports: [
        TranslatePipe,
        FdUiSelectComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiSegmentedToggleComponent,
    ],
    templateUrl: './recipe-list-filters-dialog.html',
    styleUrl: './recipe-list-filters-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeListFiltersDialogComponent {
    private readonly dialogRef = inject(
        FdUiDialogRef<RecipeListFiltersDialogComponent, RecipeLibraryFiltersResult | RecipeListFiltersDialogResult | null>,
    );
    private readonly translate = inject(TranslateService);
    private readonly data = inject<RecipeListFiltersDialogData | RecipeLibraryFiltersData>(FD_UI_DIALOG_DATA);

    private readonly language = injectCurrentLanguage();
    protected readonly library = 'scope' in this.data ? this.data : null;
    protected readonly perServing = this.library !== null || ('perServing' in this.data && this.data.perServing === true);
    protected sortBy: string = this.library?.sortBy ?? 'newest';
    protected readonly sortOptions = computed(() => {
        this.language();
        return recipeSortOptions(this.library?.scope === 'recent').map(({ value, labelKey }) => ({
            value,
            label: this.translate.instant(labelKey),
        }));
    });
    protected readonly visibilityOptions = computed<FdUiSegmentedToggleOption[]>(() => {
        this.language();
        return [
            { value: 'all', label: this.translate.instant('RECIPE_LIST.FILTER_ALL_RECIPES') },
            { value: 'mine', label: this.translate.instant('RECIPE_LIST.FILTER_MY_RECIPES') },
        ];
    });
    protected readonly imageOptions = computed<FdUiSegmentedToggleOption[]>(() => {
        this.language();
        return [
            { value: 'any', label: this.translate.instant('RECIPE_LIST.FILTER_IMAGE_ANY') },
            { value: 'with', label: this.translate.instant('RECIPE_LIST.FILTER_IMAGE_WITH') },
            { value: 'without', label: this.translate.instant('RECIPE_LIST.FILTER_IMAGE_WITHOUT') },
        ];
    });

    protected visibilityValue: 'all' | 'mine' = 'onlyMine' in this.data && this.data.onlyMine ? 'mine' : 'all';
    protected readonly categoryOptions = injectRecipeCategoryOptions(true);
    protected categoryValue: string = this.data.category ?? '';
    protected maxTotalTimeValue: string | number | null = this.data.maxTotalTime;
    protected caloriesFromValue: string | number | null = this.data.caloriesFrom;
    protected caloriesToValue: string | number | null = this.data.caloriesTo;
    protected readonly caloriesFromError = signal<string | null>(null);
    protected readonly caloriesToError = signal<string | null>(null);
    protected readonly maxTotalTimeError = signal(false);
    protected readonly maxTotalTimeMaximum = RECIPE_FILTER_MAX_TOTAL_TIME;
    protected imageValue: 'any' | 'with' | 'without' =
        this.data.hasImage === true ? 'with' : this.data.hasImage === false ? 'without' : 'any';

    protected onVisibilityChange(value: string): void {
        this.visibilityValue = value === 'mine' ? 'mine' : 'all';
    }

    protected onImageChange(value: string): void {
        this.imageValue = value === 'with' || value === 'without' ? value : 'any';
    }

    protected onApply(): void {
        const from = this.toNumberOrNull(this.caloriesFromValue);
        const to = this.toNumberOrNull(this.caloriesToValue);
        const maxTotalTime = this.toNumberOrNull(this.maxTotalTimeValue);
        const fromError = this.calorieBoundError(this.caloriesFromValue, from);
        const invalidRange = this.isReversed(from, to);
        const toError =
            this.calorieBoundError(this.caloriesToValue, to) ?? (invalidRange ? 'RECIPE_LIST.FILTER_CALORIES_ORDER_ERROR' : null);
        this.caloriesFromError.set(fromError);
        this.caloriesToError.set(toError);
        this.maxTotalTimeError.set(this.hasInvalidMaxTime(maxTotalTime));
        if (fromError !== null || toError !== null || this.maxTotalTimeError()) {
            return;
        }
        const category = this.categoryValue.trim();
        this.dialogRef.close({
            ...(this.library === null ? { onlyMine: this.visibilityValue === 'mine' } : { sortBy: recipeSort(this.sortBy) }),
            category: category.length > 0 ? category : null,
            maxTotalTime,
            caloriesFrom: from,
            caloriesTo: to,
            hasImage: this.imageValue === 'any' ? null : this.imageValue === 'with',
        });
    }

    protected onCancel(): void {
        this.dialogRef.close(null);
    }

    private isReversed(from: number | null, to: number | null): boolean {
        return from !== null && to !== null && from > to;
    }

    private hasInvalidMaxTime(value: number | null): boolean {
        return (
            this.maxTotalTimeValue !== null &&
            String(this.maxTotalTimeValue).trim().length > 0 &&
            (value === null || value <= 0 || !Number.isInteger(value) || value > RECIPE_FILTER_MAX_TOTAL_TIME)
        );
    }

    private calorieBoundError(raw: string | number | null, parsed: number | null): string | null {
        return parsed === null && raw !== null && String(raw).trim().length > 0 ? 'FORM_ERRORS.INVALID_NUMBER' : null;
    }

    private toNumberOrNull(value: string | number | null): number | null {
        if (value === null || value === '') {
            return null;
        }

        const numericValue = Number(value);
        return Number.isFinite(numericValue) && numericValue >= 0 ? numericValue : null;
    }
}
