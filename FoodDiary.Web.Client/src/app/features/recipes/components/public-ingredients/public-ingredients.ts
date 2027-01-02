import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, model, output, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { ProductId } from '../../../../shared/models/semantics/entity-id';
import type { ShoppingListItemDto } from '../../../../shared/models/shopping-list.data';
import { CapitalizeFirstLetterPipe } from '../../../../shared/ui/capitalize-first-letter.pipe';
import { PublicProductPreviewService } from '../../../products/contracts/public-product-preview';
import { publicIngredientUnit, scaleIngredient } from '../../lib/public-recipe.utils';
import type { PublicRecipe, PublicRecipeIngredient } from '../../models/public-recipe.data';

const DEFAULT_MAX_SERVINGS = 50;
const SHOPPING_UNITS = new Map([
    ['g', 'G'],
    ['gram', 'G'],
    ['ml', 'Ml'],
    ['milliliter', 'Ml'],
    ['pcs', 'Pcs'],
    ['piece', 'Pcs'],
]);

type IngredientRow = PublicRecipeIngredient & {
    scaledAmount: number | null;
    unitKey: string | null;
    added: boolean;
    topUp: boolean;
};
type ShoppingEntry = { index: number; item: ShoppingListItemDto; requiredAmount?: number };

@Component({
    selector: 'fd-public-ingredients',
    imports: [DecimalPipe, RouterLink, TranslatePipe, CapitalizeFirstLetterPipe, FdUiButtonComponent, FdUiHintDirective],
    templateUrl: './public-ingredients.html',
    styleUrl: './public-ingredients.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicIngredientsComponent {
    private readonly destroyRef = inject(DestroyRef);
    private readonly productPreview = inject(PublicProductPreviewService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    protected readonly locale = injectCurrentLanguage();

    public readonly recipe = input.required<PublicRecipe>();
    public readonly servings = model.required<number>();
    public readonly shoppingBusy = input(false);
    public readonly shoppingTarget = input<string | null>(null);
    public readonly shoppingMessage = input<string | null>(null);
    public readonly addedAmounts = input<ReadonlyArray<number | undefined>>([]);
    public readonly shoppingAdd = output<ShoppingEntry>();
    public readonly shoppingAddAll = output<ShoppingEntry[]>();
    public readonly shoppingChange = output();
    private readonly availableIngredients = computed(() =>
        this.ingredients()
            .map((ingredient, index) => ({ ingredient, index }))
            .filter(({ ingredient }) => ingredient.isAvailable && ingredient.name !== null && ingredient.name.length > 0),
    );
    protected readonly hasAvailableIngredients = computed(() => this.availableIngredients().length > 0);
    protected readonly allAdded = computed(() => this.availableIngredients().every(({ ingredient }) => ingredient.added));
    protected readonly bulkLabel = computed(() => {
        if (this.allAdded()) {
            return 'PUBLIC_RECIPES.SHOPPING_ALL_ADDED';
        }
        return this.availableIngredients().some(({ ingredient }) => ingredient.topUp)
            ? 'RECIPE_DETAIL.ADD_MISSING'
            : 'PUBLIC_RECIPES.SHOPPING_ADD_ALL';
    });
    protected addAll(): void {
        this.shoppingAddAll.emit(this.availableIngredients().map(({ ingredient, index }) => this.shoppingEntry(index, ingredient)));
    }
    public constructor() {
        effect(() => {
            if (this.shoppingMessage() === 'PUBLIC_RECIPES.SHOPPING_ERROR') {
                untracked(() => {
                    this.toast.error(this.translate.instant('PUBLIC_RECIPES.SHOPPING_ERROR'));
                });
            }
        });
    }
    protected viewProduct(productId: ProductId): void {
        const recipe = this.recipe();
        void this.productPreview.openAsync(productId, this.destroyRef, () => this.recipe() === recipe);
    }
    protected add(index: number, ingredient: IngredientRow): void {
        this.shoppingAdd.emit(this.shoppingEntry(index, ingredient));
    }
    private shoppingEntry(index: number, ingredient: IngredientRow): ShoppingEntry {
        const unit = SHOPPING_UNITS.get(ingredient.unit?.toLowerCase() ?? '') ?? null;
        const item: ShoppingListItemDto = {
            name: ingredient.name,
            productId: ingredient.productId ?? null,
            amount: ingredient.amountText !== null ? null : ingredient.scaledAmount,
            unit: ingredient.amountText !== null ? null : unit,
            note: this.shoppingNote(ingredient, unit),
            isChecked: false,
        };
        return { index, item, requiredAmount: item.amount ?? undefined };
    }
    private shoppingNote(ingredient: IngredientRow, unit: string | null): string | null {
        if (ingredient.amountText !== null) {
            return ingredient.amountText;
        }
        if (unit !== null || ingredient.unit === null) {
            return null;
        }
        return this.translate.instant(ingredient.unitKey ?? ingredient.unit);
    }
    protected readonly maxServings = computed(() => Math.max(DEFAULT_MAX_SERVINGS, this.recipe().servings));
    protected readonly servingsWidth = computed(() => `${String(this.maxServings()).length}ch`);
    protected readonly ingredients = computed(() => {
        const recipe = this.recipe();
        const servings = this.servings();
        const amounts = this.addedAmounts();
        return recipe.steps
            .flatMap(step => step.ingredients)
            .map((ingredient, index): IngredientRow => {
                const scaledAmount = scaleIngredient(ingredient, servings, recipe.servings);
                const unit = publicIngredientUnit(ingredient.unit, scaledAmount, this.locale());
                const saved = amounts[index];
                const topUp = saved !== undefined && ingredient.amountText === null && scaledAmount !== null && scaledAmount > saved;
                return {
                    ...ingredient,
                    scaledAmount,
                    unitKey: unit === undefined ? null : `PUBLIC_RECIPE_UNITS.${unit}`,
                    added: saved !== undefined && !topUp,
                    topUp,
                };
            });
    });

    protected changeServings(delta: number): void {
        this.servings.set(Math.min(this.maxServings(), Math.max(1, this.servings() + delta)));
    }
}
