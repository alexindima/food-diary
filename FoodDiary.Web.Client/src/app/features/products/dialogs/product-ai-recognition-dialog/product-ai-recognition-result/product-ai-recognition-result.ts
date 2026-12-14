import { ChangeDetectionStrategy, Component, computed, inject, input, model } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';

import { productUnitOptions } from '../../../lib/product-unit-options';
import type { ProductAiRecognitionFormModel } from '../product-ai-recognition-dialog.types';

@Component({
    selector: 'fd-product-ai-recognition-result',
    imports: [FormField, TranslatePipe, FdUiInputComponent, FdUiSelectComponent],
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
    public readonly useAsCover = model(false);
    public readonly replacementAccepted = model(false);
    protected readonly hasMultipleItems = computed(() => this.itemNames().length > 1);
    protected readonly unitOptions = productUnitOptions(this.translateService);
}
