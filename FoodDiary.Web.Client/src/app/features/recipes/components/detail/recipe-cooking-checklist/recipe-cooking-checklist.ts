import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCheckboxComponent } from 'fd-ui-kit';

import type { Recipe } from '../../../../../shared/models/recipe.data';
import { resolveServingsUnitKey } from '../../../lib/recipe-servings.utils';
import { RecipeCookModeComponent } from '../recipe-cook-mode/recipe-cook-mode';

const PERCENT = 100;

@Component({
    selector: 'fd-recipe-cooking-checklist',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiCheckboxComponent, RecipeCookModeComponent],
    templateUrl: './recipe-cooking-checklist.html',
    styleUrl: './recipe-cooking-checklist.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeCookingChecklistComponent {
    public readonly recipe = input.required<Recipe>();
    public readonly servings = input.required<number>();
    protected readonly servingKey = computed(() => resolveServingsUnitKey(this.servings()));
    protected readonly guided = signal(false);
    protected readonly position = signal(0);
    protected readonly checked = signal<ReadonlySet<string>>(new Set());
    protected readonly steps = computed(() =>
        [...this.recipe().steps].sort((a, b) => a.stepNumber - b.stepNumber).map(step => ({ ...step, done: this.checked().has(step.id) })),
    );
    protected readonly done = computed(() => this.steps().filter(step => step.done).length);
    protected readonly ready = computed(() => this.done() > 0 && this.done() === this.steps().length);
    protected readonly progress = computed(() => (this.done() * PERCENT) / Math.max(1, this.steps().length));

    protected mark(id: string, done: boolean): void {
        const next = new Set(this.checked());
        if (done) {
            next.add(id);
        } else {
            next.delete(id);
        }
        this.checked.set(next);
    }
}
