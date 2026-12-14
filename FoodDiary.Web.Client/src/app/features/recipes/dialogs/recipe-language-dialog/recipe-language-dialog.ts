import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiButtonComponent, FdUiDialogComponent, FdUiDialogFooterDirective, FdUiDialogRef } from 'fd-ui-kit';

export type RecipeLanguageChoice = 'change' | 'keep';
export type RecipeLanguageDialogData = { detected: string; selected: string };

@Component({
    selector: 'fd-recipe-language-dialog',
    imports: [TranslatePipe, FdUiDialogComponent, FdUiDialogFooterDirective, FdUiButtonComponent],
    templateUrl: './recipe-language-dialog.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeLanguageDialogComponent {
    private readonly data = inject<RecipeLanguageDialogData>(FD_UI_DIALOG_DATA);
    private readonly translate = inject(TranslateService);
    protected readonly dialog = inject(FdUiDialogRef<RecipeLanguageDialogComponent, RecipeLanguageChoice>);
    protected readonly languageNames = computed(() => ({
        detected: this.translate.instant(`RECIPE_LANGUAGE.${this.data.detected.toUpperCase()}`),
        selected: this.translate.instant(`RECIPE_LANGUAGE.${this.data.selected.toUpperCase()}`),
    }));
}
