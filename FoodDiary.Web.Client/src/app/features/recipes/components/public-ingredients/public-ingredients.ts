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
import { scaleIngredient } from '../../lib/public-recipe.utils';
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
const UNIT_KEYS = new Map([
    ['g', 'PUBLIC_RECIPES.GRAMS'],
    ['Gram', 'PUBLIC_RECIPES.GRAMS'],
    ['G', 'PUBLIC_RECIPES.GRAMS'],
    ['ml', 'PUBLIC_RECIPES.ML'],
    ['Milliliter', 'PUBLIC_RECIPES.ML'],
    ['Ml', 'PUBLIC_RECIPES.ML'],
    ['ML', 'PUBLIC_RECIPES.ML'],
    ['serving', 'PUBLIC_RECIPES.SERVINGS'],
    ['Piece', 'PUBLIC_RECIPES.PIECES'],
    ['piece', 'PUBLIC_RECIPES.PIECES'],
    ['PCS', 'PUBLIC_RECIPES.PIECES'],
]);

type IngredientRow = PublicRecipeIngredient & { scaledAmount: number | null; unitKey: string | null };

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
    public readonly addedIngredients = input<ReadonlySet<number>>(new Set());
    public readonly shoppingAdd = output<{ index: number; item: ShoppingListItemDto }>();
    public readonly shoppingAddAll = output<Array<{ index: number; item: ShoppingListItemDto }>>();
    public readonly shoppingChange = output();
    protected readonly hasAvailableIngredients = computed(() =>
        this.ingredients().some(ingredient => ingredient.isAvailable && ingredient.name !== null && ingredient.name.length > 0),
    );
    protected readonly remaining = computed(() =>
        this.ingredients()
            .map((ingredient, index) => ({ ingredient, index }))
            .filter(
                ({ ingredient, index }) =>
                    ingredient.isAvailable && ingredient.name !== null && ingredient.name.length > 0 && !this.addedIngredients().has(index),
            ),
    );
    protected addAll(): void {
        this.shoppingAddAll.emit(this.remaining().map(({ ingredient, index }) => ({ index, item: this.shoppingItem(ingredient) })));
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
        this.shoppingAdd.emit({ index, item: this.shoppingItem(ingredient) });
    }
    private shoppingItem(ingredient: IngredientRow): ShoppingListItemDto {
        const unit = SHOPPING_UNITS.get(ingredient.unit?.toLowerCase() ?? '') ?? null;
        return {
            name: ingredient.name,
            productId: ingredient.productId ?? null,
            amount: ingredient.amountText !== null ? null : ingredient.scaledAmount,
            unit: ingredient.amountText !== null ? null : unit,
            note: this.shoppingNote(ingredient, unit),
            isChecked: false,
        };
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
        return recipe.steps.flatMap(step =>
            step.ingredients.map((ingredient): IngredientRow => ({
                ...ingredient,
                scaledAmount: scaleIngredient(ingredient, servings, recipe.servings),
                unitKey: UNIT_KEYS.get(ingredient.unit ?? '') ?? null,
            })),
        );
    });

    protected changeServings(delta: number): void {
        this.servings.set(Math.min(this.maxServings(), Math.max(1, this.servings() + delta)));
    }
}
