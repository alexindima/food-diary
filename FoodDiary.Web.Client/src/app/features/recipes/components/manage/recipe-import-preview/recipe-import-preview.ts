import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, InjectionToken, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FD_UI_DIALOG_DATA,
    FdUiButtonComponent,
    FdUiDialogComponent,
    FdUiDialogFooterDirective,
    FdUiDialogRef,
    FdUiDialogService,
    FdUiInlineAlertComponent,
} from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';

import { ItemSelectDialogComponent } from '../../../../../shared/dialogs/item-select-dialog/item-select-dialog';
import type {
    ItemSelectDialogData,
    ItemSelection,
} from '../../../../../shared/dialogs/item-select-dialog/item-select-dialog-lib/item-select-dialog.types';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { afterOwnedDialogClosed } from '../../../../../shared/ui/after-owned-dialog-closed';
import { parseRecipeAmount } from '../../../lib/recipe-amount';
import { prepareRecipeImport, type RecipeImportPreview } from '../recipe-manage-lib/recipe-import-merge';
import type { IngredientFormValues, RecipeFormValues } from '../recipe-manage-lib/recipe-manage.types';
import { createRecipeIngredientValue } from '../recipe-manage-lib/recipe-manage-form.mapper';

type ImportPatch = Partial<RecipeFormValues>;

export const RECIPE_IMPORT_PREVIEW = new InjectionToken<ReturnType<typeof injectRecipeImportPreview>>('Recipe import preview');

export function injectRecipeImportPreview(): (draft: ImportPatch, current: RecipeFormValues) => Promise<ImportPatch | null> {
    const dialogs = inject(FdUiDialogService);
    const owner = inject(DestroyRef);
    return async (draft, current) => {
        const dialog = dialogs.open<RecipeImportPreviewComponent, RecipeImportPreview, ImportPatch>(RecipeImportPreviewComponent, {
            size: 'md',
            data: prepareRecipeImport(draft, current),
        });
        return (await firstValueFrom(afterOwnedDialogClosed(dialog, owner), { defaultValue: null })) ?? null;
    };
}

@Component({
    selector: 'fd-recipe-import-preview',
    imports: [
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiButtonComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiInlineAlertComponent,
    ],
    templateUrl: './recipe-import-preview.html',
    styleUrl: './recipe-import-preview.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeImportPreviewComponent {
    private readonly dialogs = inject(FdUiDialogService);
    private readonly owner = inject(DestroyRef);
    protected readonly data = inject<RecipeImportPreview>(FD_UI_DIALOG_DATA);
    protected readonly dialog = inject(FdUiDialogRef<RecipeImportPreviewComponent, ImportPatch>);
    protected readonly language = injectCurrentLanguage();
    protected readonly steps = signal(this.data.draft.steps ?? []);
    protected readonly mismatch = signal<IngredientFormValues | null>(null);
    protected readonly instructions = computed(() => this.steps().filter(step => step.description.trim().length > 0));
    protected readonly ingredients = computed(() =>
        this.steps().flatMap(step =>
            step.ingredients.map(item => ({
                item,
                amount: parseRecipeAmount(item.amountText ?? ''),
                unitKey: ingredientUnit(item),
            })),
        ),
    );
    protected readonly hasText = computed(() => this.ingredients().some(row => typeof row.item.textName === 'string'));

    protected async linkProductAsync(item: IngredientFormValues): Promise<void> {
        const amountText = item.amountText ?? '';
        const amount = parseRecipeAmount(amountText);
        if (amount === null || typeof item.textName !== 'string') {
            return;
        }
        const picker = this.dialogs.open<ItemSelectDialogComponent, ItemSelectDialogData, ItemSelection | null>(ItemSelectDialogComponent, {
            size: 'lg',
            data: {
                initialTab: 'Product',
                lockInitialTab: true,
                initialQuery: item.textName.trim(),
                initialAmount: amount.amount,
                requiredUnit: amount.unit,
                hideAmount: true,
            },
        });
        const selection = await firstValueFrom(afterOwnedDialogClosed(picker, this.owner), { defaultValue: null });
        if (selection?.type !== 'Product' || this.owner.destroyed) {
            return;
        }
        if (selection.product.baseUnit !== amount.unit) {
            this.mismatch.set(item);
            return;
        }
        this.mismatch.set(null);
        const linked: IngredientFormValues = {
            ...createRecipeIngredientValue({ food: selection.product, amount: amount.amount }),
            linkedFrom: { name: item.textName, amountText },
        };
        this.steps.update(steps =>
            steps.map(step => ({
                ...step,
                ingredients: step.ingredients.map(ingredient => (ingredient === item ? linked : ingredient)),
            })),
        );
    }

    protected apply(): void {
        this.dialog.close({ ...this.data.draft, steps: this.steps() });
    }
}

function ingredientUnit(item: IngredientFormValues): string {
    if (item.food !== null) {
        return `PRODUCT_AMOUNT_UNITS_SHORT.${item.food.baseUnit}`;
    }
    return item.nestedRecipeId === null ? '' : 'RECIPE_MANAGE.STEP_SERVINGS_UNIT';
}
