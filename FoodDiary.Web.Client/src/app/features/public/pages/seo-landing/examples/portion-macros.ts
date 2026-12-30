import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { type SampleMeal, sampleServing } from '../../../lib/meal-samples';

@Component({
    selector: 'fd-portion-macros',
    imports: [DecimalPipe, TranslatePipe],
    templateUrl: './portion-macros.html',
    styleUrl: './portion-macros.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PortionMacrosComponent {
    private readonly translate = inject(TranslateService);
    public readonly recipe = input.required<SampleMeal>();
    public readonly meal = input.required<ReturnType<typeof sampleServing>>();
    public readonly withGranola = input.required<boolean>();
    protected readonly language = computed(() => this.translate.currentLang() ?? 'en');

    protected readonly granola = sampleServing('granola');
    protected readonly label = computed(() => {
        if (this.recipe() !== 'yogurt') {
            return 'SEO_PAGE.SERVING_WEIGHT';
        }
        return this.withGranola() ? 'SEO_PAGE.WITH_GRANOLA' : 'SEO_PAGE.WITHOUT_GRANOLA';
    });
    protected readonly measures = computed(() => {
        const food = this.meal();
        return [
            { label: 'SEO_PAGE.PROTEIN', value: food.protein, delta: this.granola.protein },
            { label: 'SEO_PAGE.FAT', value: food.fat, delta: this.granola.fat },
            { label: 'SEO_PAGE.CARBS', value: food.carbs, delta: this.granola.carbs },
        ];
    });
}
