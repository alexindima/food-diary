import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiFocusWhenDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { AiInputActionBarComponent } from '../../../../../components/shared/ai-input-bar/ai-input-action-bar';
import type { AiInputBarResult } from '../../../../../components/shared/ai-input-bar/ai-input-bar.types';
import type { Meal, MealAiSessionManageDto } from '../../../../../shared/models/meal.data';
import type { Product } from '../../../../../shared/models/product.data';
import { type MealAiSessionRemoval, MealAiSessionsComponent } from '../meal-ai-sessions/meal-ai-sessions';
import { type MealItemAmountChange, MealItemsListComponent, type MealItemsListItemState } from '../meal-items-list/meal-items-list';
import type { MealItemFormValues } from '../meal-manage-lib/meal-manage.types';

const RECENT_LIMIT = 3;
export type MealItemRestore = { item: MealItemFormValues; index: number };

@Component({
    selector: 'fd-meal-items-section',
    imports: [
        TranslatePipe,
        AiInputActionBarComponent,
        MealItemsListComponent,
        MealAiSessionsComponent,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiFocusWhenDirective,
    ],
    templateUrl: './meal-items-section.html',
    styleUrl: './meal-items-section.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealItemsSectionComponent {
    public readonly items = input.required<readonly MealItemsListItemState[]>();
    public readonly aiSessions = input.required<MealAiSessionManageDto[]>();
    public readonly mealId = input<Meal['id'] | null>(null);
    public readonly selectedMealType = input.required<string | null>();
    public readonly isProcessing = input.required<boolean>();
    public readonly itemsError = input<string | null>(null);
    public readonly renderVersion = input.required<number>();
    public readonly recentProducts = input<readonly Product[]>([]);

    public readonly mealRecognized = output<AiInputBarResult>();
    public readonly addItem = output();
    public readonly addRecent = output<Product>();
    public readonly editItem = output<number>();
    public readonly removeItem = output<MealItemFormValues>();
    public readonly restoreItem = output<MealItemRestore>();
    public readonly amountChange = output<MealItemAmountChange>();
    public readonly openItemSelect = output<number>();
    public readonly editSession = output<MealAiSessionManageDto>();
    public readonly deleteSession = output<MealAiSessionRemoval>();

    protected readonly count = computed(
        () =>
            this.items().filter(({ formItem }) => formItem.product !== null || formItem.recipe !== null).length + this.aiSessions().length,
    );
    protected readonly recent = computed(() => this.recentProducts().slice(0, RECENT_LIMIT));
    protected readonly expanded = linkedSignal(() => this.mealId() === null);
    protected readonly entryVisible = computed(() => this.count() === 0 || this.expanded());
    protected readonly removed = linkedSignal({
        source: this.mealId,
        computation: (): MealItemRestore | null => null,
    });

    protected remove(item: MealItemFormValues): void {
        const index = this.items().findIndex(row => row.formItem === item);
        if (index === -1) {
            return;
        }
        this.removed.set({ item, index });
        this.removeItem.emit(item);
    }

    protected restore(removal: MealItemRestore): void {
        if (this.removed() !== removal) {
            return;
        }
        this.removed.set(null);
        this.restoreItem.emit(removal);
    }
}
