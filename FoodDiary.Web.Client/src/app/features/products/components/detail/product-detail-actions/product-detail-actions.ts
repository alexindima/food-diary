import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiMenuComponent, FdUiMenuItemComponent, FdUiMenuTriggerDirective } from 'fd-ui-kit/menu';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { isConsumedQuantity } from '../../../../../shared/models/semantics/meal-quantity';
import { ProductDetailFacade } from '../../../lib/detail/product-detail.facade';

@Component({
    selector: 'fd-product-detail-actions',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        FdUiHintDirective,
        LocalizedNumberPipe,
    ],
    templateUrl: './product-detail-actions.html',
    styleUrl: './product-detail-actions.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductDetailActionsComponent {
    protected readonly detail = inject(ProductDetailFacade);
    protected readonly language = injectCurrentLanguage();
    public readonly catalog = input.required<boolean>();
    public readonly inDraft = input.required<boolean>();
    public readonly busy = input.required<boolean>();
    public readonly amount = input.required<number | null>();
    public readonly remove = output();
    protected readonly favoriteLabel = computed(() =>
        this.detail.isFavorite() ? 'PRODUCT_DETAIL.REMOVE_FAVORITE' : 'PRODUCT_DETAIL.ADD_FAVORITE',
    );
    protected readonly available = computed(() => !this.busy() && !this.detail.failed());
    protected readonly validAmount = computed(() => isConsumedQuantity(this.amount()));
    protected readonly canStar = computed(() => this.available() && (this.detail.isFavorite() || this.validAmount()));
    protected readonly canRemember = computed(
        () => this.available() && this.validAmount() && this.detail.product().preferredPortionAmount !== this.amount(),
    );
    protected readonly canDelete = computed(() => this.detail.product().isOwnedByCurrentUser && this.detail.product().usageCount === 0);
    protected readonly editLabel = computed(() => (this.canDelete() ? 'PRODUCT_DETAIL.EDIT_BUTTON' : 'PRODUCT_MANAGE.VISIBILITY'));
    protected readonly hasMenu = computed(() => this.catalog() || this.inDraft() || this.canRemember());
    protected remember(): void {
        const amount = this.amount();
        if (amount !== null && this.canRemember()) {
            this.detail.rememberPortion(amount);
        }
    }
}
