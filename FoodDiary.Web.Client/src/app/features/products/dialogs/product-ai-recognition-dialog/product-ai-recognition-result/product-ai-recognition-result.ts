import { ChangeDetectionStrategy, Component, computed, inject, input, model } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardTitleDirective, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';

import { productUnitOptions } from '../../../lib/product-unit-options';
import type { ProductAiRecognitionFormModel } from '../product-ai-recognition-dialog.types';

@Component({
    selector: 'fd-product-ai-recognition-result',
    imports: [FdUiCardTitleDirective, FormField, TranslatePipe, FdUiIconComponent, FdUiInputComponent, FdUiSelectComponent],
    templateUrl: './product-ai-recognition-result.html',
    styleUrl: '../product-ai-recognition-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductAiRecognitionResultComponent {
    private readonly translateService = inject(TranslateService);

    public readonly form = input.required<FieldTree<ProductAiRecognitionFormModel>>();
    public readonly itemNames = input.required<readonly string[]>();
    public readonly fromLabel = input(false);
    public readonly isValid = input(true);
    public readonly hasExistingData = input(false);
    public readonly replacementAccepted = model(false);
    protected readonly nutrients = [
        {
            key: 'caloriesPerBase',
            icon: 'local_fire_department',
            color: 'var(--fd-color-text)',
            label: 'PRODUCT_MANAGE.CALORIES',
            unit: 'PRODUCT_LIST.KCAL',
        },
        {
            key: 'proteinsPerBase',
            icon: 'circle',
            color: 'var(--fd-color-nutrition-proteins)',
            label: 'NUTRITION_EDITOR.FIELD_LABELS.PROTEINS',
            unit: 'PRODUCT_LIST.GRAMS',
        },
        {
            key: 'fatsPerBase',
            icon: 'circle',
            color: 'var(--fd-color-nutrition-fats)',
            label: 'NUTRITION_EDITOR.FIELD_LABELS.FATS',
            unit: 'PRODUCT_LIST.GRAMS',
        },
        {
            key: 'carbsPerBase',
            icon: 'circle',
            color: 'var(--fd-color-nutrition-carbs)',
            label: 'NUTRITION_EDITOR.FIELD_LABELS.CARBS',
            unit: 'PRODUCT_LIST.GRAMS',
        },
        {
            key: 'fiberPerBase',
            icon: 'circle',
            color: 'var(--fd-color-nutrition-fiber)',
            label: 'PRODUCT_MANAGE.FIBER',
            unit: 'PRODUCT_LIST.GRAMS',
        },
        {
            key: 'alcoholPerBase',
            icon: 'circle',
            color: 'var(--fd-color-nutrition-alcohol)',
            label: 'PRODUCT_MANAGE.ALCOHOL',
            unit: 'PRODUCT_LIST.GRAMS',
        },
    ] as const;
    protected readonly hasMultipleItems = computed(() => this.itemNames().length > 1);
    protected readonly unitOptions = productUnitOptions(this.translateService);
}
