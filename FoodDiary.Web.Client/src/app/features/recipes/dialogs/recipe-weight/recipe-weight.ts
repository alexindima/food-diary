import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiInputComponent } from 'fd-ui-kit';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { RecipeWeightFacade } from '../../lib/recipe-weight.facade';

@Component({
    selector: 'fd-recipe-weight-dialog',
    imports: [
        TranslatePipe,
        LocalizedNumberPipe,
        FormField,
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        SkeletonComponent,
    ],
    templateUrl: './recipe-weight.html',
    styleUrl: './recipe-weight.scss',
    providers: [RecipeWeightFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeWeightDialogComponent {
    protected readonly editor = inject(RecipeWeightFacade);
}
