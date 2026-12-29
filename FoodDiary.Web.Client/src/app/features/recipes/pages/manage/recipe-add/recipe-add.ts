import { ChangeDetectionStrategy, Component, input, viewChild } from '@angular/core';

import { canLeaveEditor, type UnsavedEditor } from '../../../../../shared/forms/unsaved-editor';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import { RecipeManageComponent } from '../../../components/manage/recipe-manage/recipe-manage';

@Component({
    selector: 'fd-recipe-add',
    imports: [RecipeManageComponent],
    templateUrl: './recipe-add.html',
    styleUrl: './recipe-add.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeAddComponent implements UnsavedEditor {
    private readonly editor = viewChild(RecipeManageComponent);
    public readonly draft = input<Recipe | null>(null);

    // eslint-disable-next-line local/prefer-protected-template-members -- Public editor departure contract used by the router and parent view queries.
    public async canLeaveAsync(): Promise<boolean> {
        return canLeaveEditor(this.editor());
    }
}
