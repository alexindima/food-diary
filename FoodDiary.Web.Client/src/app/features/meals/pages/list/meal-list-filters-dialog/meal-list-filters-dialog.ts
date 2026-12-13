import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiChipSelectComponent, type FdUiChipSelectOption, FdUiDateRangeInputComponent, type FdUiDateRangeValue } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { MEAL_TYPE_OPTIONS, type MealTypeOption, normalizeMealType } from '../../../../../shared/lib/meal-type.util';

export type MealListFiltersDialogData = {
    dateRange: FdUiDateRangeValue | null;
    mealTypes: string[];
    caloriesFrom: number | null;
    caloriesTo: number | null;
    hasImage: boolean | null;
    hasAiSession: boolean | null;
};

export type MealListFiltersDialogResult = {
    dateRange: FdUiDateRangeValue | null;
    mealTypes: string[];
    caloriesFrom: number | null;
    caloriesTo: number | null;
    hasImage: boolean | null;
    hasAiSession: boolean | null;
};

@Component({
    selector: 'fd-meal-list-filters-dialog',
    imports: [
        FormField,
        FdUiFormDirective,
        TranslatePipe,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiButtonComponent,
        FdUiDateRangeInputComponent,
        FdUiChipSelectComponent,
        FdUiInputComponent,
        FdUiSegmentedToggleComponent,
    ],
    templateUrl: './meal-list-filters-dialog.html',
    styleUrl: './meal-list-filters-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealListFiltersDialogComponent {
    private readonly dialogRef = inject(FdUiDialogRef<MealListFiltersDialogComponent, MealListFiltersDialogResult | null>);
    private readonly data = inject<MealListFiltersDialogData>(FD_UI_DIALOG_DATA);
    private readonly translate = inject(TranslateService);

    private readonly language = injectCurrentLanguage();
    protected readonly formModel = signal({
        dateRange: this.data.dateRange ?? null,
    });
    protected readonly form = form(this.formModel);
    protected readonly mealTypeOptions = computed<FdUiChipSelectOption[]>(() => {
        this.language();
        return MEAL_TYPE_OPTIONS.map(type => ({
            value: type,
            label: this.translate.instant(`MEAL_TYPES.${type}`),
        }));
    });
    protected readonly selectedMealTypes = signal<string[]>(this.normalizeMealTypes(this.data.mealTypes));
    protected readonly caloriesFromValue = signal<number | string | null>(this.data.caloriesFrom ?? null);
    protected readonly caloriesToValue = signal<number | string | null>(this.data.caloriesTo ?? null);
    protected readonly caloriesError = signal('');
    protected readonly binaryOptions = computed<FdUiSegmentedToggleOption[]>(() => {
        this.language();
        return [
            { value: 'any', label: this.translate.instant('MEAL_LIST.FILTER_ANY') },
            { value: 'yes', label: this.translate.instant('MEAL_LIST.FILTER_YES') },
            { value: 'no', label: this.translate.instant('MEAL_LIST.FILTER_NO') },
        ];
    });
    protected readonly imageValue = signal(this.toBinaryValue(this.data.hasImage ?? null));
    protected readonly aiValue = signal(this.toBinaryValue(this.data.hasAiSession ?? null));

    protected readonly canReset = computed(() => {
        const range = this.formModel().dateRange;
        const caloriesFrom = this.caloriesFromValue();
        const caloriesTo = this.caloriesToValue();
        return [
            Boolean(range?.start),
            Boolean(range?.end),
            this.selectedMealTypes().length > 0,
            caloriesFrom !== null && caloriesFrom !== '',
            caloriesTo !== null && caloriesTo !== '',
            this.imageValue() !== 'any',
            this.aiValue() !== 'any',
        ].includes(true);
    });

    protected onReset(): void {
        this.form.dateRange().value.set(null);
        this.selectedMealTypes.set([]);
        this.caloriesFromValue.set(null);
        this.caloriesToValue.set(null);
        this.caloriesError.set('');
        this.imageValue.set('any');
        this.aiValue.set('any');
    }

    protected onApply(): void {
        const caloriesFrom = this.toNumberOrNull(this.caloriesFromValue());
        const caloriesTo = this.toNumberOrNull(this.caloriesToValue());
        if (caloriesFrom === undefined || caloriesTo === undefined) {
            this.caloriesError.set('MEAL_LIST.FILTER_CALORIES_INVALID');
            return;
        }
        if (caloriesFrom !== null && caloriesTo !== null && caloriesFrom > caloriesTo) {
            this.caloriesError.set('MEAL_LIST.FILTER_CALORIES_ORDER');
            return;
        }
        this.caloriesError.set('');
        this.dialogRef.close({
            dateRange: this.formModel().dateRange,
            mealTypes: this.selectedMealTypes(),
            caloriesFrom,
            caloriesTo,
            hasImage: this.fromBinaryValue(this.imageValue()),
            hasAiSession: this.fromBinaryValue(this.aiValue()),
        });
    }

    protected onSubmit(event: SubmitEvent): void {
        event.preventDefault();
        this.onApply();
    }

    protected onCancel(): void {
        this.dialogRef.close(null);
    }

    protected onSelectedMealTypesChange(values: string[]): void {
        this.selectedMealTypes.set(this.normalizeMealTypes(values));
    }

    protected onImageChange(value: string): void {
        this.imageValue.set(this.normalizeBinaryValue(value));
    }

    protected onAiChange(value: string): void {
        this.aiValue.set(this.normalizeBinaryValue(value));
    }

    private toNumberOrNull(value: number | string | null): number | null | undefined {
        if (value === null || (typeof value === 'string' && value.trim() === '')) {
            return null;
        }

        const numericValue = typeof value === 'number' ? value : Number(value);
        return Number.isFinite(numericValue) && numericValue >= 0 ? numericValue : undefined;
    }

    private toBinaryValue(value: boolean | null): 'any' | 'yes' | 'no' {
        return value === true ? 'yes' : value === false ? 'no' : 'any';
    }

    private fromBinaryValue(value: 'any' | 'yes' | 'no'): boolean | null {
        return value === 'any' ? null : value === 'yes';
    }

    private normalizeBinaryValue(value: string): 'any' | 'yes' | 'no' {
        return value === 'yes' || value === 'no' ? value : 'any';
    }

    private normalizeMealTypes(values: readonly string[]): string[] {
        return [...new Set(values.map(value => normalizeMealType(value)).filter((value): value is MealTypeOption => value !== null))];
    }
}
