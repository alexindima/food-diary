import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import type { TdeeInsight } from '../../../../../shared/models/tdee-insight.data';
import { buildTdeeHintKey, getTdeeWeightTrendKg, hasMeaningfulTdeeSuggestion } from '../../../lib/tdee-insight-view.mapper';
import { TdeeInsightCardDetailsComponent } from '../tdee-insight-card-details/tdee-insight-card-details';

@Component({
    selector: 'fd-tdee-insight-card-content',
    imports: [DecimalPipe, FdUiButtonComponent, TdeeInsightCardDetailsComponent, TranslatePipe],
    templateUrl: './tdee-insight-card-content.html',
    styleUrl: './tdee-insight-card-content.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TdeeInsightCardContentComponent {
    protected readonly locale = injectCurrentLanguage();

    public readonly insight = input.required<TdeeInsight | null>();
    public readonly effectiveTdee = input.required<number>();
    public readonly refreshing = input(false);
    public readonly isApplyingGoal = input(false);
    public readonly applyGoal = output<Event>();

    protected readonly confidenceLabel = computed(() => {
        const insight = this.insight();
        return insight !== null && insight.confidence !== 'none' ? `TDEE_CARD.CONFIDENCE.${insight.confidence.toUpperCase()}` : null;
    });
    protected readonly weightTrendKgPerWeek = computed(() => getTdeeWeightTrendKg(this.insight()?.weightTrendPerWeek));
    protected readonly hintKey = computed(() => buildTdeeHintKey(this.insight()?.goalAdjustmentHint));
    protected readonly showSuggestion = computed(() => hasMeaningfulTdeeSuggestion(this.insight()));
}
