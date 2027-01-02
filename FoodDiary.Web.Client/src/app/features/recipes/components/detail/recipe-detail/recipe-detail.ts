import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiHintDirective, FdUiSegmentedToggleComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogHeaderDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-header.directive';
import { FdUiMenuComponent, FdUiMenuItemComponent, FdUiMenuTriggerDirective } from 'fd-ui-kit/menu';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';

import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { injectImagePreviews } from '../../../../../shared/lib/image-owner-preview';
import { recipePhotoSources, recipeUsesOwnerImagePreviews } from '../../../../../shared/lib/recipe-image.util';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import { ViewportService } from '../../../../../shared/platform/viewport.service';
import { ShoppingListAddFacade } from '../../../../shopping-lists/contracts/shopping-list-add';
import { RecipeDetailFacade } from '../../../lib/detail/recipe-detail.facade';
import { RecipePortionFacade } from '../../../lib/detail/recipe-portion.facade';
import { buildRecipeShoppingItems } from '../../../lib/detail/recipe-shopping-items';
import { recipeIllustration } from '../../../lib/recipe-illustration';
import { injectRecipePlan } from '../../../lib/recipe-plan';
import { injectRecipeWeight } from '../../../lib/recipe-weight-dialog';
import { PublicRecipeGalleryComponent } from '../../public-gallery/public-gallery';
import { RecipeCookingChecklistComponent } from '../recipe-cooking-checklist/recipe-cooking-checklist';
import { RecipeDetailIngredientPreviewComponent } from '../recipe-detail-ingredient-preview/recipe-detail-ingredient-preview';
import { buildRecipeDetailViewModel } from '../recipe-detail-lib/recipe-detail-nutrition.mapper';
import { RecipeDetailSummaryComponent } from '../recipe-detail-summary/recipe-detail-summary';
import { RecipePortionComponent } from '../recipe-portion/recipe-portion';
import { RecipePublicationNoticeComponent } from '../recipe-publication-notice/recipe-publication-notice';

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
        RecipePortionComponent,
        LocalizedNumberPipe,
        RecipeDetailIngredientPreviewComponent,
        RecipePublicationNoticeComponent,
        RecipeCookingChecklistComponent,
        PublicRecipeGalleryComponent,
    ],
    templateUrl: './recipe-detail.html',
    styleUrl: './recipe-detail.scss',
    providers: [RecipeDetailFacade, RecipePortionFacade, ShoppingListAddFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeDetailComponent {
    protected readonly portion = inject(RecipePortionFacade);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly recipeDetailFacade = inject(RecipeDetailFacade);
    protected readonly shopping = inject(ShoppingListAddFacade);
    protected readonly mobile = inject(ViewportService).isMobile;
    protected readonly recipe = this.portion.recipe;
    protected readonly countKey = computed(() => {
        const count = this.viewModel().ingredientCount;
        const plural = new Intl.PluralRules(this.portion.language()).select(count);
        return `RECIPE_DETAIL.COUNT_${(plural === 'other' ? 'many' : plural).toUpperCase()}`;
    });
    protected readonly openPlan = injectRecipePlan(() => {
        this.recipeDetailFacade.planSaved(this.recipe());
    });
    protected readonly openWeight = injectRecipeWeight(() => {
        this.recipeDetailFacade.weightSaved(this.recipe());
    });
    protected readonly illustration = recipeIllustration(this.recipe().category, this.recipe().id);
    protected readonly servings = signal(Math.max(1, this.recipe().servings));
    protected readonly atHome = signal<ReadonlySet<number>>(new Set());
    protected readonly shoppingItems = computed(() => {
        this.translate.currentLang();
        return buildRecipeShoppingItems(this.recipe(), key => this.translate.instant(key), this.servings());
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
    protected readonly busy = computed(() => this.shopping.busy() || this.isFavoriteLoading() || this.portion.checking());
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
        computed(() => recipePhotoSources(this.recipe(), recipeUsesOwnerImagePreviews(this.recipe()))),
    );
    protected readonly coverImages = computed(() => this.coverPreviews.urls().filter((url): url is string => url !== null));
    protected readonly viewModel = computed(() => {
        this.translate.currentLang();
        return buildRecipeDetailViewModel(this.recipe(), this.translate.instant('RECIPE_DETAIL.UNKNOWN_INGREDIENT'), this.servings());
    });
    protected readonly cookingRecipe = computed(() => recipeForCooking(this.recipe()));
    protected readonly tabs = computed(() => {
        const compact = this.mobile();
        const options = [
            { value: 'portion', labelKey: 'RECIPE_PORTION.MINE', icon: compact ? undefined : 'restaurant' },
            { value: 'summary', labelKey: 'RECIPE_DETAIL.SUMMARY.INGREDIENTS', icon: compact ? undefined : 'format_list_bulleted' },
        ];
        if (this.cookingRecipe() !== null) {
            options.push({ value: 'cook', labelKey: 'RECIPE_DETAIL.TABS.COOK', icon: compact ? undefined : 'soup_kitchen' });
        }
        return options;
    });
    protected readonly activeTab = this.portion.tab;
    protected readonly canModify = computed(() => this.recipe().isOwnedByCurrentUser && this.recipe().usageCount === 0);
    protected readonly warningMessage = computed(() =>
        this.recipe().isOwnedByCurrentUser ? 'RECIPE_DETAIL.WARNING_IN_USE' : 'RECIPE_DETAIL.WARNING_NOT_OWNER',
    );
    protected readonly inPortion = computed(() => this.activeTab() === 'portion');
    protected readonly disabled = computed(() => this.busy() || (this.inPortion() && !this.portion.draft.valid()));
    protected readonly actionLabel = computed(() =>
        !this.inPortion()
            ? 'RECIPE_PORTION.CHOOSE'
            : this.portion.mode() === 'replace'
              ? 'RECIPE_PORTION.REPLACE_WITH'
              : 'PRODUCT_PORTION.ADD',
    );
    public constructor() {
        if (this.activeTab() === 'cook' && this.cookingRecipe() === null) {
            this.activeTab.set('summary');
        }
        this.recipeDetailFacade.initialize(this.recipe(), this.portion.initial.onFavoriteChange);
        effect(() => {
            const r = this.recipe();
            untracked(() => {
                this.shopping.setScope(`${r.id}:${r.servingRevision ?? ''}`, r.name);
                this.atHome.set(new Set());
                this.servings.set(Math.max(1, r.servings));
            });
        });
        effect(() => {
            if (this.shopping.message() === 'PUBLIC_RECIPES.SHOPPING_ERROR') {
                untracked(() => this.toast.error(this.translate.instant('RECIPE_DETAIL.SHOPPING_LIST_ERROR')));
            }
        });
    }

    protected close(): void {
        this.recipeDetailFacade.close(this.recipe());
    }

    protected refreshPublication(): void {
        this.recipeDetailFacade.refreshPublication(this.recipe());
    }

    protected onEdit(): void {
        if (this.canModify()) {
            this.recipeDetailFacade.edit(this.recipe());
        }
    }

    protected onDelete(): void {
        if (this.canModify()) {
            this.recipeDetailFacade.delete(this.recipe());
        }
    }

    protected onDuplicate(): void {
        this.recipeDetailFacade.duplicate(this.recipe());
    }

    protected async onAddToMealAsync(): Promise<void> {
        if (this.disabled()) {
            return;
        }
        if (!this.inPortion()) {
            this.activeTab.set('portion');
            return;
        }
        await this.portion.applyAsync();
    }

    protected toggleFavorite(): void {
        this.recipeDetailFacade.toggleFavorite(this.recipe());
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
