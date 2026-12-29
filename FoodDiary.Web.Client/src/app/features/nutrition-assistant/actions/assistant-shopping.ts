import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCheckboxComponent, FdUiInputComponent } from 'fd-ui-kit';

import { ShoppingListAddFacade } from '../../shopping-lists/contracts/shopping-list-add';
import type { AssistantIngredient } from './assistant-action';

@Component({
    selector: 'fd-assistant-shopping',
    imports: [TranslatePipe, RouterLink, FormField, FdUiButtonComponent, FdUiCheckboxComponent, FdUiInputComponent],
    templateUrl: './assistant-shopping.html',
    providers: [ShoppingListAddFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantShoppingComponent {
    protected readonly shopping = inject(ShoppingListAddFacade);
    public readonly ingredients = input.required<readonly AssistantIngredient[]>();
    public readonly title = input.required<string>();
    public readonly operation = input.required<string>();
    protected readonly rows = linkedSignal(() => this.ingredients().map((item, index) => ({ ...item, index, selected: true })));
    protected readonly fields = form(this.rows);
    protected readonly chosen = computed(() =>
        this.rows()
            .filter(row => row.selected)
            .map(row => ({
                name: row.name.trim(),
                amountText: row.amount.trim() === '' ? null : row.amount.trim(),
            })),
    );

    public constructor() {
        effect(() => {
            this.shopping.setScope(this.operation(), this.title());
        });
    }

    protected async confirmAsync(): Promise<void> {
        await this.shopping.confirmAsync(this.chosen(), this.operation());
    }
}
