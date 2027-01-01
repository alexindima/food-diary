import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
    untracked,
    viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardHeaderDirective, FdUiCardTitleDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';

import { AiInputActionBarComponent } from '../../../../../components/shared/ai-input-bar/ai-input-action-bar';
import type { AiInputBarResult } from '../../../../../components/shared/ai-input-bar/ai-input-bar.types';
import { isIncludedMealAiItem } from '../../../../../shared/lib/meal-ai-item.utils';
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
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        TranslatePipe,
        AiInputActionBarComponent,
        MealItemsListComponent,
        MealAiSessionsComponent,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
    ],
    templateUrl: './meal-items-section.html',
    styleUrl: './meal-items-section.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealItemsSectionComponent {
    private readonly injector = inject(Injector);
    private readonly translate = inject(TranslateService);
    private readonly toasts = inject(FdUiToastService);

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

    private readonly composer = viewChild(AiInputActionBarComponent);
    // eslint-disable-next-line local/prefer-protected-template-members -- The editor queries pending recognition before saving and leaving.
    public readonly hasDraft = computed(() => this.composer()?.hasDraft() ?? false);

    protected readonly unfinishedInput = linkedSignal({ source: this.hasDraft, computation: () => false });

    protected readonly includedSessions = computed(() => this.aiSessions().filter(session => session.items.some(isIncludedMealAiItem)));
    protected readonly count = computed(
        () =>
            this.items().filter(({ formItem }) => formItem.product !== null || formItem.recipe !== null).length +
            this.includedSessions().reduce((sum, session) => sum + session.items.filter(isIncludedMealAiItem).length, 0),
    );
    protected readonly recent = computed(() => this.recentProducts().slice(0, RECENT_LIMIT));
    protected readonly expanded = linkedSignal(() => this.mealId() === null);
    protected readonly entryVisible = computed(() => this.count() === 0 || this.expanded());
    protected readonly removed = linkedSignal({
        source: this.mealId,
        computation: (): MealItemRestore | null => null,
    });

    public constructor() {
        effect(onCleanup => {
            const removal = this.removed();
            if (removal === null) {
                return;
            }
            if (this.isProcessing()) {
                this.removed.set(null);
                return;
            }
            const name = removal.item.product?.name ?? removal.item.recipe?.name;
            const toast = untracked(() =>
                this.toasts.open(this.translate.instant('MEAL_COMPOSITION.REMOVED', { name }), {
                    key: 'meal-editor-remove',
                    icon: 'delete',
                    messageLines: 2,
                    action: this.translate.instant('MEAL_COMPOSITION.UNDO'),
                }),
            );
            const undo = toast.onAction().subscribe(() => {
                this.restore(removal);
            });
            onCleanup(() => {
                undo.unsubscribe();
                toast.dismiss();
            });
        });
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- The editor reveals a collapsed draft when submission is blocked.
    public revealDraft(): void {
        this.expanded.set(true);
        this.unfinishedInput.set(true);
        afterNextRender(() => this.composer()?.focus(), { injector: this.injector });
    }

    protected remove(item: MealItemFormValues): void {
        const index = this.items().findIndex(row => row.formItem === item);
        if (index === -1) {
            return;
        }
        this.removed.set({ item, index });
        this.removeItem.emit(item);
    }

    private restore(removal: MealItemRestore): void {
        if (this.removed() !== removal) {
            return;
        }
        this.removed.set(null);
        this.restoreItem.emit(removal);
    }
}
