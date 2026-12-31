import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit';

import { AuthService } from '../../../services/auth.service';
import { normalizeMealType } from '../../../shared/lib/meal-type.util';
import { QuickMealService } from '../../meals/contracts/quick-meal';
import { RecipeSuggestion } from '../../recipes/contracts/recipe-suggestion';
import { type AssistantAction, personalRecipeDraft, validAction } from './assistant-action';
import { AssistantPlanComponent } from './assistant-plan';
import { AssistantRecipePicker } from './assistant-recipe-picker';
import { AssistantShoppingComponent } from './assistant-shopping';

@Component({
    selector: 'fd-assistant-actions',
    imports: [TranslatePipe, FdUiButtonComponent, AssistantPlanComponent, AssistantShoppingComponent],
    templateUrl: './assistant-actions.html',
    styleUrl: './assistant-actions.scss',
    providers: [AssistantRecipePicker],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantActionsComponent {
    private readonly router = inject(Router);
    private readonly auth = inject(AuthService);
    private readonly quick = inject(QuickMealService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly picker = inject(AssistantRecipePicker);
    private readonly owner = this.auth.getUserId();
    public readonly action = input.required<AssistantAction>();
    public readonly messageId = input.required<string>();
    protected readonly valid = computed(() => this.owner !== null && this.auth.getUserId() === this.owner && validAction(this.action()));
    protected readonly key = computed(() => `assistant:${this.messageId()}:${this.action().kind}`);
    private readonly activeCard = linkedSignal({
        source: () => (this.valid() ? this.key() : null),
        computation: (): symbol | null => null,
    });
    protected readonly expanded = computed(() => this.activeCard() !== null);
    protected readonly ready = linkedSignal({ source: this.activeCard, computation: () => false });
    protected readonly busy = signal(false);
    protected readonly hasDraft = this.quick.hasItems;

    protected toggle(): void {
        // A delayed selection from a previous opening must never populate a new draft.
        this.activeCard.update(open => (open === null && this.valid() ? Symbol() : null));
    }

    protected async openRecipeAsync(): Promise<void> {
        if (this.busy() || !this.expanded() || !this.valid() || this.action().kind !== 'recipe' || this.owner === null) {
            return;
        }
        this.busy.set(true);
        try {
            const info = new RecipeSuggestion(this.owner, this.key(), personalRecipeDraft(this.action()));
            await this.router.navigate(['/recipes/add'], { info });
        } finally {
            this.busy.set(false);
        }
    }

    private canStageMeal(): boolean {
        return !this.destroyRef.destroyed && this.expanded() && !this.hasDraft() && this.valid() && this.action().kind === 'meal';
    }

    protected async mealDraftAsync(): Promise<void> {
        if (this.busy() || !this.canStageMeal()) {
            return;
        }
        const card = this.activeCard();
        this.busy.set(true);
        try {
            const recipe = await this.picker.pickAsync();
            if (recipe === null || !this.canStageMeal() || this.activeCard() !== card) {
                return;
            }
            this.quick.addRecipe(recipe, this.action().servings);
            const mealType = normalizeMealType(this.action().meals[0]?.mealType);
            if (mealType !== null) {
                this.quick.updateDetails({ mealType });
            }
            this.ready.set(true);
        } finally {
            this.busy.set(false);
        }
    }
}
