import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { Nutrition } from '../../lib/builder/plan-draft';

@Component({
    selector: 'fd-builder-nutrition',
    imports: [TranslatePipe, LocalizedNumberPipe],
    templateUrl: './builder-nutrition.html',
    styleUrl: './builder-nutrition.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuilderNutritionComponent {
    public readonly nutrition = input.required<Nutrition>();
    public readonly goal = input<number | null>(null);
    protected readonly language = injectCurrentLanguage();
    protected readonly metrics = [
        { key: 'calories', label: 'GENERAL.NUTRIENTS.CALORIES', unit: 'GENERAL.UNITS.KCAL' },
        { key: 'proteins', label: 'GENERAL.NUTRIENTS.PROTEIN', unit: 'GENERAL.UNITS.G' },
        { key: 'fats', label: 'GENERAL.NUTRIENTS.FAT', unit: 'GENERAL.UNITS.G' },
        { key: 'carbs', label: 'GENERAL.NUTRIENTS.CARB', unit: 'GENERAL.UNITS.G' },
    ] as const;
}
