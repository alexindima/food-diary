import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { form, FormField, max, min, required, validate } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCheckboxComponent } from 'fd-ui-kit/checkbox/fd-ui-checkbox';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { type SampleMeal, sampleServing } from '../../../lib/meal-samples';
import { PublicLocaleChange } from '../../../lib/public-locale-change';
import { PortionResultComponent } from './portion-result';

const maxPortions = 6;
const batchSize = 3;
const half = 0.5;
const bowl = sampleServing('bowl');
const weightStep = bowl.grams * half;
const maxWeight = bowl.grams * maxPortions;
const granola = sampleServing('granola');
const meals: Readonly<Record<string, SampleMeal>> = {
    PROTEIN_TRACKER_PAGE: 'salad',
    MACRO_TRACKER_PAGE: 'yogurt',
    MEAL_PREP_PLANNER_PAGE: 'soup',
};

@Component({
    selector: 'fd-portion-example',
    imports: [
        FormField,
        TranslatePipe,
        NgOptimizedImage,
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiCheckboxComponent,
        PortionResultComponent,
    ],
    templateUrl: './portion-example.html',
    styleUrl: './portion-example.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PortionExampleComponent {
    private readonly router = inject(Router);
    private readonly destroyRef = inject(DestroyRef);
    private readonly weightInput = viewChild(FdUiInputComponent);
    public readonly topic = input.required<string>();
    protected readonly granolaId = 'add-granola';
    protected readonly recipe = computed(() => meals[this.topic()] ?? 'bowl');
    protected readonly batch = computed(() => this.recipe() === 'soup');
    protected readonly calculator = computed(() => this.recipe() === 'bowl');
    protected readonly withGranola = linkedSignal({ source: this.topic, computation: () => false });
    protected readonly portions = linkedSignal({ source: this.recipe, computation: (dish): number => (dish === 'soup' ? batchSize : 1) });
    private readonly grams = signal(this.initialGrams());
    protected readonly weight = form(this.grams, path => {
        required(path);
        min(path, 1);
        max(path, maxWeight);
        validate(path, ({ value }) => (Number.isInteger(value()) ? undefined : { kind: 'wholeGrams' }));
    });
    protected readonly invalid = computed(() => this.calculator() && this.weight().invalid());
    protected readonly step = computed(() => (this.batch() ? 1 : half));
    protected readonly minimum = computed(() =>
        this.calculator() ? this.invalid() || this.grams() === 1 : this.portions() <= this.step(),
    );
    protected readonly maximum = computed(() =>
        this.calculator() ? this.invalid() || this.grams() === maxWeight : this.portions() >= maxPortions,
    );
    protected readonly food = computed(() => {
        const grams = this.grams();
        const amount = grams !== null && this.calculator() && !this.invalid() ? grams / bowl.grams : this.portions();
        const meal = sampleServing(this.recipe(), amount);
        if (this.recipe() !== 'yogurt' || !this.withGranola()) {
            return meal;
        }
        return {
            ...meal,
            grams: meal.grams + granola.grams,
            calories: meal.calories + granola.calories,
            protein: meal.protein + granola.protein,
            fat: meal.fat + granola.fat,
            carbs: meal.carbs + granola.carbs,
        };
    });
    protected readonly photos = computed(() => {
        const photo = this.food().photo;
        return this.recipe() === 'yogurt' && this.withGranola() ? [photo, granola.photo] : [photo];
    });

    public constructor() {
        this.destroyRef.onDestroy(() => {
            const change = this.router.currentNavigation()?.extras.info;
            if (change instanceof PublicLocaleChange && this.calculator()) {
                change.portionGrams = this.grams();
            }
        });
    }

    protected resetGrams(): void {
        this.grams.set(bowl.grams);
        this.weightInput()?.focus();
    }
    protected adjust(direction: number): void {
        if (this.calculator()) {
            const grams = this.grams();
            if (grams !== null && !this.invalid()) {
                this.grams.set(Math.max(1, Math.min(maxWeight, grams + direction * weightStep)));
            }
            return;
        }
        this.portions.update(count => Math.min(maxPortions, Math.max(this.step(), count + direction * this.step())));
    }

    private initialGrams(): number | null {
        const navigation = this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation();
        const change = navigation?.extras.info;
        return change instanceof PublicLocaleChange && change.portionGrams !== undefined ? change.portionGrams : bowl.grams;
    }
}
