import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { Recipe } from '../../../../../../shared/models/recipe.data';
import type { RecipeCardViewModel } from '../../../../lib/recipe-list.types';
import { RecipeLibraryCardComponent } from './recipe-library-card';
import { RecipeListRecentComponent } from './recipe-list-recent';

const emptyLabels = {
    mine: { title: 'EMPTY_TITLE', copy: 'EMPTY_COPY', button: 'ADD_FIRST_RECIPE_BUTTON', action: 'recipeAdd' },
    favorites: { title: 'FAVORITES_EMPTY', copy: 'FAVORITES_HINT', button: 'TO_MINE', action: 'showMine' },
    recent: { title: 'RECENT_EMPTY', copy: 'RECENT_HINT', button: 'TO_MINE', action: 'showMine' },
    'no-results': { title: 'NO_RESULTS_TITLE', copy: 'NO_RESULTS_COPY', button: 'RESET_SEARCH', action: 'resetSearch' },
} as const;

@Component({
    selector: 'fd-recipe-list-results',
    imports: [
        FdUiCardSurfaceDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        RecipeLibraryCardComponent,
        RecipeListRecentComponent,
    ],
    templateUrl: './recipe-list-results.html',
    styleUrl: './recipe-results-view.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeListResultsComponent {
    public readonly recentRecipeItems = input.required<readonly RecipeCardViewModel[]>();
    public readonly allRecipeItems = input.required<readonly RecipeCardViewModel[]>();
    public readonly compact = input(false);
    protected readonly collapsed = signal(false);
    public readonly cook = output<Recipe>();
    public readonly edit = output<Recipe>();
    public readonly weigh = output<Recipe>();
    public readonly createFrom = output<Recipe>();
    public readonly resetSearch = output();
    public readonly showMine = output();
    protected readonly emptyCopy = computed(() => emptyLabels[this.emptyState()]);
    public readonly emptyState = input.required<RecipeListEmptyState>();
    public readonly favoriteLoadingIds = input.required<ReadonlySet<string>>();
    protected readonly showRecentSection = computed(() => this.recentRecipeItems().length > 0);
    protected readonly hasVisibleRecipes = computed(() => this.showRecentSection() || this.allRecipeItems().length > 0);

    public readonly recipeOpen = output<Recipe>();
    public readonly recipeAddToMeal = output<Recipe>();
    public readonly recipeAddToPlan = output<Recipe>();
    public readonly recipeFavoriteToggle = output<Recipe>();
    public readonly recipeAdd = output();

    protected onEmptyAction(): void {
        this[this.emptyCopy().action].emit();
    }
}

export type RecipeListEmptyState = 'mine' | 'favorites' | 'recent' | 'no-results';
