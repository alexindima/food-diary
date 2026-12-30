import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import type { SampleMeal, sampleServing } from '../../../lib/meal-samples';
import { PortionMacrosComponent } from './portion-macros';

const soupIngredients = { CHICKEN: 100, POTATO: 120, CARROT: 50, HERBS: 10 };
const referenceWeight = 100;
@Component({
    selector: 'fd-portion-result',
    imports: [DecimalPipe, TranslatePipe, PortionMacrosComponent],
    templateUrl: './portion-result.html',
    styleUrl: './portion-result.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PortionResultComponent {
    private readonly translate = inject(TranslateService);
    public readonly recipe = input.required<SampleMeal>();
    public readonly meal = input.required<ReturnType<typeof sampleServing>>();
    public readonly withGranola = input.required<boolean>();
    public readonly portions = input.required<number>();
    protected readonly language = computed(() => this.translate.currentLang() ?? 'en');
    protected readonly ingredients = computed(() =>
        Object.entries(soupIngredients).map(([key, grams]) => ({ key, amount: grams * this.portions() })),
    );
    protected readonly proteinPerHundred = computed(() => (referenceWeight * this.meal().protein) / this.meal().grams);
}
