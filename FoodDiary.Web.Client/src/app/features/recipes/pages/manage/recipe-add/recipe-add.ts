import { ChangeDetectionStrategy, Component, computed, inject, input, viewChild } from '@angular/core';
import { Router } from '@angular/router';

import { AuthService } from '../../../../../services/auth.service';
import { canLeaveEditor, type UnsavedEditor } from '../../../../../shared/forms/unsaved-editor';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import { RecipeManageComponent } from '../../../components/manage/recipe-manage/recipe-manage';
import { RecipeSuggestion } from '../../../contracts/recipe-suggestion';

@Component({
    selector: 'fd-recipe-add',
    imports: [RecipeManageComponent],
    templateUrl: './recipe-add.html',
    styleUrl: './recipe-add.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeAddComponent implements UnsavedEditor {
    private readonly info = inject(Router).currentNavigation()?.extras.info;
    private readonly auth = this.info instanceof RecipeSuggestion ? inject(AuthService) : null;
    private readonly editor = viewChild(RecipeManageComponent);
    public readonly draft = input<Recipe | null>(null);
    public readonly mode = input<string>();
    protected readonly suggestion = computed(() => (this.draft() === null && this.info instanceof RecipeSuggestion ? this.info : null));
    protected readonly canEdit = computed(() => {
        const suggestion = this.suggestion();
        return suggestion === null || suggestion.owner === this.auth?.getUserId();
    });

    // eslint-disable-next-line local/prefer-protected-template-members -- Public editor departure contract used by the router and parent view queries.
    public async canLeaveAsync(): Promise<boolean> {
        return canLeaveEditor(this.editor());
    }
}
