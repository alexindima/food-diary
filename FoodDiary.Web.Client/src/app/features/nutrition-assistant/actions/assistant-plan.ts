import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    input,
    linkedSignal,
    signal,
    untracked,
} from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiInputComponent } from 'fd-ui-kit';

import { type PersonalPlanDraft, PersonalPlanFacade } from '../../meal-plans/contracts/personal-plan';
import { type AssistantAction, type AssistantMeal, MAX_SERVINGS, WEEK_LENGTH } from './assistant-action';
import { AssistantPlanReviewComponent } from './assistant-plan-review';
import { AssistantRecipePicker } from './assistant-recipe-picker';

export type MealSlot = AssistantMeal & { index: number; recipeId: string; recipeName: string };

export function selectPlanRecipe(slots: readonly MealSlot[], index: number, recipe: { id: string; name: string }): MealSlot[] {
    const selected = slots[index];
    return slots.map(slot => {
        const repeat = selected?.recipeId === '' && slot.recipeId === '' && slot.title === selected.title;
        return repeat || slot.index === index ? { ...slot, recipeId: recipe.id, recipeName: recipe.name } : slot;
    });
}

export function personalDraft(name: string, slots: readonly MealSlot[]): PersonalPlanDraft | null {
    if (
        slots.length === 0 ||
        slots.some(slot => slot.recipeId === '' || !Number.isInteger(slot.servings) || slot.servings < 1 || slot.servings > MAX_SERVINGS)
    ) {
        return null;
    }
    return { name, meals: slots.map(({ day, mealType, recipeId, servings }) => ({ day, mealType, recipeId, servings })) };
}

@Component({
    selector: 'fd-assistant-plan',
    imports: [TranslatePipe, RouterLink, FormField, FdUiInputComponent, FdUiButtonComponent, AssistantPlanReviewComponent],
    templateUrl: './assistant-plan.html',
    providers: [PersonalPlanFacade, AssistantRecipePicker],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantPlanComponent {
    private readonly picker = inject(AssistantRecipePicker);
    private readonly destroyRef = inject(DestroyRef);
    protected readonly plan = inject(PersonalPlanFacade);
    public readonly proposal = input.required<AssistantAction>();
    public readonly operation = input.required<string>();
    protected readonly picking = signal(false);
    protected readonly rows = linkedSignal(() =>
        this.proposal().meals.map((meal, index) => ({
            day: meal.day,
            mealType: meal.mealType,
            title: meal.title,
            servings: meal.servings,
            index,
            recipeId: '',
            recipeName: '',
        })),
    );
    protected readonly fields = form(this.rows);
    protected readonly draft = computed(() => personalDraft(this.proposal().title, this.rows()));
    protected readonly days = computed(() =>
        Array.from({ length: WEEK_LENGTH }, (_, index) => ({
            day: index + 1,
            slots: this.rows().filter(slot => slot.day === index + 1),
        })),
    );
    public constructor() {
        effect(() => {
            this.draft();
            untracked(() => {
                this.plan.reset();
            });
        });
    }

    protected async chooseAsync(index: number): Promise<void> {
        if (this.picking() || this.plan.busy() || this.plan.saved() !== null) {
            return;
        }
        const key = this.operation();
        this.picking.set(true);
        try {
            const recipe = await this.picker.pickAsync();
            if (recipe !== null && !this.destroyRef.destroyed && key === this.operation()) {
                this.rows.update(slots => selectPlanRecipe(slots, index, recipe));
            }
        } finally {
            this.picking.set(false);
        }
    }

    protected preview(): void {
        const draft = this.draft();
        if (draft !== null && !this.picking()) {
            this.plan.review(draft);
        }
    }
}
