import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiMenuComponent, FdUiMenuItemComponent, FdUiMenuTriggerDirective } from 'fd-ui-kit/menu';

import { ProductVisibility } from '../../../../../shared/models/product.data';
import { ViewportService } from '../../../../../shared/platform/viewport.service';
import type { ProductFormValues } from '../product-manage-lib/product-manage-form.types';

@Component({
    selector: 'fd-product-visibility',
    imports: [TranslatePipe, FdUiIconComponent, FdUiButtonComponent, FdUiMenuComponent, FdUiMenuItemComponent, FdUiMenuTriggerDirective],
    templateUrl: './product-visibility.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductVisibilityComponent {
    protected readonly mobile = inject(ViewportService).isMobile;
    public readonly form = input.required<FieldTree<ProductFormValues>>();
    protected readonly choices = Object.values(ProductVisibility).map(value => ({
        value,
        label: `PRODUCT_MANAGE.VISIBILITY_OPTIONS.${value.toUpperCase()}`,
    }));
    protected readonly selected = computed(() => this.form().visibility().value());
    protected readonly label = computed(() => `PRODUCT_MANAGE.VISIBILITY_OPTIONS.${this.selected().toUpperCase()}`);
    protected readonly isPrivate = computed(() => this.selected() === ProductVisibility.Private);
    protected choose(value: ProductVisibility): void {
        if (this.selected() === value) {
            return;
        }
        const field = this.form().visibility();
        field.value.set(value);
        field.markAsDirty();
        field.markAsTouched();
    }
}
