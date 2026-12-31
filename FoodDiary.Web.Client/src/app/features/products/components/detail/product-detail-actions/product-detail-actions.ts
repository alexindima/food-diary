import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

@Component({
    selector: 'fd-product-detail-actions',
    imports: [TranslatePipe, FdUiButtonComponent],
    templateUrl: './product-detail-actions.html',
    styleUrl: './product-detail-actions.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductDetailActionsComponent {
    public readonly canChangeVisibility = input(false);
    public readonly canModify = input.required<boolean>();
    public readonly warningMessage = input.required<string | null>();
    public readonly isDuplicateInProgress = input.required<boolean>();

    public readonly addToMeal = output();
    public readonly edit = output();
    public readonly delete = output();
    public readonly duplicate = output();
}
