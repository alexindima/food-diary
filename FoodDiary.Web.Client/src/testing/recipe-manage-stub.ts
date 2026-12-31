import { Component, input } from '@angular/core';
import { vi } from 'vitest';

import { RecipeManageComponent } from '../app/features/recipes/components/manage/recipe-manage/recipe-manage';
import type { RecipeSuggestion } from '../app/features/recipes/contracts/recipe-suggestion';
import type { Recipe } from '../app/shared/models/recipe.data';

@Component({
    selector: 'fd-recipe-manage',
    templateUrl: './recipe-manage-stub.html',
    providers: [{ provide: RecipeManageComponent, useExisting: RecipeEditorStubComponent }],
})
export class RecipeEditorStubComponent {
    public readonly recipe = input<Recipe | null>(null);
    public readonly draft = input<Recipe | null>(null);
    public readonly importFirst = input(false);
    public readonly suggestion = input<RecipeSuggestion | null>(null);

    protected readonly canLeaveAsync = vi.fn<RecipeManageComponent['canLeaveAsync']>().mockResolvedValue(false);
}
