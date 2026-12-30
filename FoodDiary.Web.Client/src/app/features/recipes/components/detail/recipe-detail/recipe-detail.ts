import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiHintDirective, FdUiSegmentedToggleComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogHeaderDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-header.directive';
import { FdUiMenuComponent, FdUiMenuItemComponent, FdUiMenuTriggerDirective } from 'fd-ui-kit/menu';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';

import { injectImagePreviews } from '../../../../../shared/lib/image-owner-preview';
import { recipePhotoSources, recipeUsesOwnerImagePreviews } from '../../../../../shared/lib/recipe-image.util';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import { ShoppingListAddFacade } from '../../../../shopping-lists/contracts/shopping-list-add';
import { RecipeDetailFacade } from '../../../lib/detail/recipe-detail.facade';
import { buildRecipeShoppingItems } from '../../../lib/detail/recipe-shopping-items';
import { recipeIllustration } from '../../../lib/recipe-illustration';
import { injectRecipePlan } from '../../../lib/recipe-plan';
import { injectRecipeWeight } from '../../../lib/recipe-weight-dialog';
import { PublicRecipeGalleryComponent } from '../../public-gallery/public-gallery';
import { RecipeCookingChecklistComponent } from '../recipe-cooking-checklist/recipe-cooking-checklist';
import { RecipeDetailIngredientPreviewComponent } from '../recipe-detail-ingredient-preview/recipe-detail-ingredient-preview';
import { buildRecipeDetailViewModel } from '../recipe-detail-lib/recipe-detail-nutrition.mapper';
import { RecipeDetailSummaryComponent } from '../recipe-detail-summary/recipe-detail-summary';
import { RecipePublicationNoticeComponent } from '../recipe-publication-notice/recipe-publication-notice';

type RecipeDetailData = Recipe & { openCooking?: boolean; onFavoriteChange?: (changed: boolean) => void };

@Component({
    selector: 'fd-recipe-detail',
    imports: [
        TranslatePipe,
        FdUiHintDirective,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiDialogHeaderDirective,
        FdUiButtonComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        FdUiSegmentedToggleComponent,
        RecipeDetailSummaryComponent,
        RecipeDetailIngredientPreviewComponent,
        RecipePublicationNoticeComponent,
        RecipeCookingChecklistComponent,
        PublicRecipeGalleryComponent,
    ],
    templateUrl: './recipe-detail.html',
    styleUrl: './recipe-detail.scss',
    providers: [RecipeDetailFacade, ShoppingListAddFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeDetailComponent {
    protected readonly recipe = inject<RecipeDetailData>(FD_UI_DIALOG_DATA);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly recipeDetailFacade = inject(RecipeDetailFacade);
    protected readonly shopping = inject(ShoppingListAddFacade);
    protected readonly openPlan = injectRecipePlan(() => {
        this.recipeDetailFacade.planSaved(this.recipe);
    });
    protected readonly openWeight = injectRecipeWeight(() => {
        this.recipeDetailFacade.weightSaved(this.recipe);
    });
    protected readonly illustration = recipeIllustration(this.recipe.category, this.recipe.id);
    protected readonly servings = signal(Math.max(1, this.recipe.servings));
    protected readonly atHome = signal<ReadonlySet<number>>(new Set());
    protected readonly shoppingItems = computed(() => {
        this.translate.currentLang();
        return buildRecipeShoppingItems(this.recipe, key => this.translate.instant(key), this.servings());
    });
    protected readonly needed = computed(() => this.shoppingItems().filter(({ index }) => !this.atHome().has(index)));
    private readonly shoppingAmounts = computed(() =>
        this.needed().map(({ index, requiredAmount }) => ({
            requested: requiredAmount ?? 0,
            added: this.shopping.addedAmount(index),
        })),
    );
    protected readonly shoppingItemsAdded = computed(
        () => this.needed().length > 0 && this.shoppingAmounts().every(({ requested, added }) => added !== undefined && added >= requested),
    );
    private readonly canTopUp = computed(() =>
        this.shoppingAmounts().some(({ requested, added }) => added !== undefined && requested > added),
    );
    protected readonly shoppingLabel = computed(() =>
        this.canTopUp() ? 'RECIPE_DETAIL.ADD_MISSING' : 'RECIPE_DETAIL.ADD_TO_SHOPPING_LIST',
    );
    protected readonly shoppingNotice = computed(() => {
        if (this.canTopUp()) {
            return 'RECIPE_DETAIL.SHOPPING_INCREASE';
        }
        if (this.shoppingAmounts().some(({ requested, added }) => added !== undefined && requested < added)) {
            return 'RECIPE_DETAIL.SHOPPING_DECREASE';
        }
        return this.shoppingItemsAdded() ? 'RECIPE_DETAIL.ADDED_TO_SHOPPING_LIST' : '';
    });
    protected readonly shoppingDisabledReason = computed(() =>
        this.needed().length === 0 ? 'RECIPE_DETAIL.ALL_AT_HOME' : 'PUBLIC_RECIPES.SHOPPING_ALL_ADDED',
    );

    protected readonly isFavorite = this.recipeDetailFacade.isFavorite;
    protected readonly isFavoriteLoading = this.recipeDetailFacade.isFavoriteLoading;
    protected readonly busy = computed(() => this.shopping.busy() || this.isFavoriteLoading());
    protected readonly publicationStatus = this.recipeDetailFacade.publicationStatus;
    protected readonly publicationReason = this.recipeDetailFacade.publicationReason;
    protected readonly publicationLoading = this.recipeDetailFacade.publicationLoading;
    protected readonly publicationRefreshFailed = this.recipeDetailFacade.publicationRefreshFailed;
    protected readonly versionChanged = this.recipeDetailFacade.versionChanged;
    protected readonly favoriteIcon = computed(() => (this.isFavorite() ? 'star' : 'star_border'));
    protected readonly favoriteAriaLabelKey = computed(() =>
        this.isFavorite() ? 'RECIPE_DETAIL.REMOVE_FAVORITE' : 'RECIPE_DETAIL.ADD_FAVORITE',
    );

    private readonly coverPreviews = injectImagePreviews(
        computed(() => recipePhotoSources(this.recipe, recipeUsesOwnerImagePreviews(this.recipe))),
    );
    protected readonly coverImages = computed(() => this.coverPreviews.urls().filter((url): url is string => url !== null));
    protected readonly viewModel = computed(() => {
        this.translate.currentLang();
        return buildRecipeDetailViewModel(this.recipe, this.translate.instant('RECIPE_DETAIL.UNKNOWN_INGREDIENT'), this.servings());
    });
    protected readonly tabs = [
        { value: 'summary', labelKey: 'RECIPE_DETAIL.SUMMARY.INGREDIENTS' },
        { value: 'cook', labelKey: 'RECIPE_DETAIL.TABS.COOK' },
    ];
    protected readonly cookingRecipe = recipeForCooking(this.recipe);
    protected readonly activeTab = signal(this.cookingRecipe !== null && this.recipe.openCooking === true ? 'cook' : 'summary');
    protected readonly canModify = this.recipe.isOwnedByCurrentUser && this.recipe.usageCount === 0;
    protected readonly warningMessage = this.recipe.isOwnedByCurrentUser
        ? 'RECIPE_DETAIL.WARNING_IN_USE'
        : 'RECIPE_DETAIL.WARNING_NOT_OWNER';

    public constructor() {
        this.shopping.setScope(this.recipe.id, this.recipe.name);
        this.recipeDetailFacade.initialize(this.recipe, this.recipe.onFavoriteChange);
        effect(() => {
            if (this.shopping.message() === 'PUBLIC_RECIPES.SHOPPING_ERROR') {
                untracked(() => this.toast.error(this.translate.instant('RECIPE_DETAIL.SHOPPING_LIST_ERROR')));
            }
        });
    }

    protected close(): void {
        this.recipeDetailFacade.close(this.recipe);
    }

    protected refreshPublication(): void {
        this.recipeDetailFacade.refreshPublication(this.recipe);
    }

    protected onEdit(): void {
        if (this.canModify) {
            this.recipeDetailFacade.edit(this.recipe);
        }
    }

    protected onDelete(): void {
        if (this.canModify) {
            this.recipeDetailFacade.delete(this.recipe);
        }
    }

    protected onDuplicate(): void {
        this.recipeDetailFacade.duplicate(this.recipe);
    }

    protected onAddToMeal(): void {
        this.recipeDetailFacade.addToMeal(this.recipe);
    }

    protected toggleFavorite(): void {
        this.recipeDetailFacade.toggleFavorite(this.recipe);
    }
}

function recipeForCooking(recipe: Recipe): Recipe | null {
    // A private recipe may store its ingredients as a group before the instructions.
    const steps = recipe.steps.filter(
        step =>
            step.instruction.trim().length > 0 ||
            (step.title?.trim().length ?? 0) > 0 ||
            recipePhotoSources(step, recipeUsesOwnerImagePreviews(recipe)).length > 0,
    );
    if (steps.length === 0) {
        return null;
    }
    if (steps.length === recipe.steps.length) {
        return recipe;
    }
    return {
        ...recipe,
        steps: steps.sort((a, b) => a.stepNumber - b.stepNumber).map((step, index) => ({ ...step, stepNumber: index + 1 })),
    };
}
