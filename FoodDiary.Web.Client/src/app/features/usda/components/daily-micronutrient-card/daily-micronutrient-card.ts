import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { DailyMicronutrient } from '../../../../shared/models/usda.data';
import { buildDailyMicronutrientViews } from '../../lib/usda-micronutrient.mapper';

@Component({
    selector: 'fd-daily-micronutrient-card',
    imports: [DecimalPipe, TranslatePipe],
    templateUrl: './daily-micronutrient-card.html',
    styleUrl: './daily-micronutrient-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DailyMicronutrientCardComponent {
    protected readonly locale = injectCurrentLanguage();

    public readonly nutrients = input<DailyMicronutrient[]>([]);
    public readonly linkedCount = input(0);
    public readonly totalCount = input(0);

    protected readonly keyNutrients = computed(() => buildDailyMicronutrientViews(this.nutrients()));
}
