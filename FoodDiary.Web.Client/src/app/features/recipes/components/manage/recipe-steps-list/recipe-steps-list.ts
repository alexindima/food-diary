import { type CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardFooterDirective, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import {
    type RecipeIngredientItemType,
    RecipeIngredientsComponent,
    type RecipeIngredientSelectEvent,
} from '../recipe-ingredients/recipe-ingredients';
import type { StepFormValues } from '../recipe-manage-lib/recipe-manage.types';
import {
    type RecipeIngredientChoice,
    RecipeStepCardComponent,
    type RecipeStepCardState,
    type RecipeStepFieldBlur,
} from '../recipe-step-card/recipe-step-card';

export type StepFieldBlurEvent = { stepIndex: number } & RecipeStepFieldBlur;

export type StepIngredientEvent = {
    stepIndex: number;
    ingredientIndex: number;
};

export type StepIngredientSelectEvent = StepIngredientEvent & {
    itemType: RecipeIngredientItemType;
};

export type StepDropEvent = {
    previousIndex: number;
    currentIndex: number;
};

export type RecipeStepListItem = {
    readonly key: FieldTree<StepFormValues, number>;
    state: RecipeStepCardState;
};

@Component({
    selector: 'fd-recipe-steps-list',
    imports: [
        FdUiCardFooterDirective,
        TranslatePipe,
        LocalizedNumberPipe,
        DragDropModule,
        FdUiButtonComponent,
        RecipeStepCardComponent,
        RecipeIngredientsComponent,
        FdUiCardComponent,
        FdUiIconComponent,
    ],
    templateUrl: './recipe-steps-list.html',
    styleUrl: './recipe-steps-list.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeStepsListComponent {
    protected readonly focusRequest = signal<{ index: number; target: 'actions' | 'description' } | null>(null);
    public readonly steps = input.required<readonly RecipeStepListItem[]>();
    public readonly expandedSteps = input.required<ReadonlySet<number>>();

    public readonly section = input('main');
    public readonly optional = input(false);
    public readonly assign = output<StepIngredientEvent & { target: number }>();
    public readonly pickIngredient = output();
    protected readonly language = injectCurrentLanguage();
    public readonly energy = input<number | null>(null);
    protected readonly hasIngredients = computed(() => this.steps().some(step => step.state.ingredients.length > 0));
    protected readonly choices = computed<RecipeIngredientChoice[]>(() =>
        this.steps().flatMap(({ state }, stepIndex) =>
            state.ingredients.flatMap((item, ingredientIndex) => {
                const label = (item.textName ?? item.foodName.value ?? '').trim();
                return label.length > 0 ? [{ key: item.key ?? item, stepIndex, ingredientIndex, label }] : [];
            }),
        ),
    );
    public readonly addStep = output();
    public readonly removeStep = output<number>();
    public readonly stepDrop = output<StepDropEvent>();
    public readonly stepExpandedToggle = output<number>();
    public readonly addIngredient = output<number>();
    public readonly removeIngredient = output<StepIngredientEvent>();
    public readonly selectProduct = output<StepIngredientSelectEvent>();
    public readonly stepTitleChange = output<StepFieldEvent<string | null>>();
    public readonly stepPhotosChange = output<StepFieldEvent<NonNullable<RecipeStepCardState['images']>>>();
    public readonly photosUploading = output<boolean>();
    protected readonly uploadingSteps = signal<ReadonlySet<number>>(new Set());
    public readonly fieldBlur = output<StepFieldBlurEvent>();
    public readonly stepDescriptionChange = output<StepFieldEvent<string>>();
    public readonly ingredientTextChange = output<StepIngredientEvent & { field: 'textName' | 'amountText'; value: string }>();
    public readonly ingredientAmountChange = output<StepIngredientAmountEvent>();

    protected onPhotosUploading(index: number, uploading: boolean): void {
        const steps = new Set(this.uploadingSteps());
        if (uploading) {
            steps.add(index);
        } else {
            steps.delete(index);
        }
        this.uploadingSteps.set(steps);
        this.photosUploading.emit(steps.size > 0);
    }

    protected onToggleStepExpanded(index: number): void {
        this.stepExpandedToggle.emit(index);
    }

    protected onStepDrop(event: Pick<CdkDragDrop<readonly RecipeStepListItem[]>, 'previousIndex' | 'currentIndex'>): void {
        if (event.previousIndex === event.currentIndex) {
            return;
        }

        this.stepDrop.emit({
            previousIndex: event.previousIndex,
            currentIndex: event.currentIndex,
        });
    }

    protected onRemoveStep(index: number): void {
        this.removeStep.emit(index);
    }

    protected onMoveStep(previousIndex: number, direction: -1 | 1): void {
        const currentIndex = previousIndex + direction;
        if (currentIndex < 0 || currentIndex >= this.steps().length || this.uploadingSteps().size > 0) {
            return;
        }
        this.onStepDrop({ previousIndex, currentIndex });
        this.focusRequest.set({ index: currentIndex, target: 'actions' });
    }

    protected onAddStep(): void {
        const index = this.steps().length;
        this.addStep.emit();
        this.focusRequest.set({ index, target: 'description' });
    }

    protected onAddIngredient(stepIndex: number): void {
        this.addIngredient.emit(stepIndex);
    }

    protected onRemoveIngredient(stepIndex: number, ingredientIndex: number): void {
        this.removeIngredient.emit({ stepIndex, ingredientIndex });
    }

    protected onSelectProduct(stepIndex: number, event: RecipeIngredientSelectEvent): void {
        this.selectProduct.emit({ stepIndex, ingredientIndex: event.ingredientIndex, itemType: event.itemType });
    }

    protected onStepTitleChange(stepIndex: number, value: string | null): void {
        this.stepTitleChange.emit({ stepIndex, value });
    }

    protected onStepDescriptionChange(stepIndex: number, value: string): void {
        this.stepDescriptionChange.emit({ stepIndex, value });
    }

    protected onIngredientAmountChange(stepIndex: number, event: { ingredientIndex: number; amount: number | null }): void {
        this.ingredientAmountChange.emit({ stepIndex, ingredientIndex: event.ingredientIndex, amount: event.amount });
    }
}

export type StepFieldEvent<T> = {
    stepIndex: number;
    value: T;
};

export type StepIngredientAmountEvent = StepIngredientEvent & {
    amount: number | null;
};
