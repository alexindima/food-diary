import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCheckboxComponent } from 'fd-ui-kit/checkbox/fd-ui-checkbox';

import { caloriesFromFat, sampleServing } from '../../lib/meal-samples';

const dressingGrams = 10;
const ingredients = [
    { key: 'PUBLIC_PAGES.AI.CHICKEN', grams: 100 },
    { key: 'PUBLIC_PAGES.AI.AVOCADO', grams: 50 },
    { key: 'PUBLIC_PAGES.AI.VEGETABLES', grams: 100 },
];

@Component({
    selector: 'fd-recognition-example',
    imports: [FdUiCheckboxComponent, NgOptimizedImage, TranslatePipe],
    templateUrl: './recognition-example.html',
    styleUrl: './recognition-example.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecognitionExampleComponent {
    public readonly method = input.required<string>();
    public readonly photo = input.required<string>();
    protected readonly oilGrams = dressingGrams;
    protected readonly dressingId = 'include-dressing';
    protected readonly dressing = linkedSignal(() => this.method() === 'THIRD');
    protected readonly selection = computed(() => `PUBLIC_PAGES.AI.PREVIEW.${this.method()}`);
    private readonly servings = computed(() => (this.method() === 'SECOND' ? 2 : 1));
    protected readonly recognized = computed(() => ingredients.map(item => ({ key: item.key, grams: item.grams * this.servings() })));
    protected readonly result = computed(() => {
        const salad = sampleServing('salad', this.servings());
        const oil = this.dressing() ? dressingGrams : 0;
        return { grams: salad.grams + oil, calories: salad.calories + caloriesFromFat(oil) };
    });
}
