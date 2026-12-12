import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiButtonComponent, FdUiDialogComponent, FdUiDialogFooterDirective, FdUiDialogRef } from 'fd-ui-kit';

export type RecipePublicationChoice = 'publish' | 'text';
export type RecipePublicationDialogData = { names: readonly string[]; canPublish: boolean };

@Component({
    selector: 'fd-recipe-publication-dialog',
    imports: [TranslatePipe, FdUiDialogComponent, FdUiDialogFooterDirective, FdUiButtonComponent],
    templateUrl: './recipe-publication-dialog.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipePublicationDialogComponent {
    protected readonly data = inject<RecipePublicationDialogData>(FD_UI_DIALOG_DATA);
    protected readonly dialog = inject(FdUiDialogRef<RecipePublicationDialogComponent, RecipePublicationChoice>);
}
