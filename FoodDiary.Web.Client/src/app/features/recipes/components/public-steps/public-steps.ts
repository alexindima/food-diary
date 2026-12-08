import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit';

import { capitalizeFirstLetter } from '../../../../shared/lib/text-display.utils';
import type { PublicRecipe, PublicRecipeStep } from '../../models/public-recipe.data';
import { PublicRecipeGalleryComponent } from '../public-gallery/public-gallery';

@Component({
    selector: 'fd-public-steps',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './public-steps.html',
    styleUrl: './public-steps.scss',
    imports: [TranslatePipe, FdUiButtonComponent, PublicRecipeGalleryComponent],
})
export class PublicStepsComponent {
    public readonly recipe = input.required<PublicRecipe>();
    protected readonly cooking = signal(false);
    protected readonly stepIndex = linkedSignal({
        source: () => this.recipe().id,
        computation: () => 0,
    });
    protected readonly visibleSteps = computed(() =>
        this.cooking() ? this.recipe().steps.slice(this.stepIndex(), this.stepIndex() + 1) : this.recipe().steps,
    );
    protected toggleCooking(): void {
        this.cooking.update(value => !value);
        this.stepIndex.set(0);
    }
    protected moveStep(delta: number): void {
        this.stepIndex.update(value => Math.max(0, Math.min(this.recipe().steps.length - 1, value + delta)));
    }
    protected stepNumber(step: PublicRecipeStep): string {
        return String(step.stepNumber).padStart(2, '0');
    }
    protected ingredientNames(step: PublicRecipeStep): string {
        return [
            ...new Set(
                step.ingredients.filter(item => item.isAvailable && item.name !== null).map(item => capitalizeFirstLetter(item.name)),
            ),
        ].join(' · ');
    }
}
