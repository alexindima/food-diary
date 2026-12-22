import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { TdeeInsight } from '../../../../shared/models/tdee-insight.data';
import { type TrackingProgress, trackingUnit } from '../../lib/tdee-tracking';

@Component({
    selector: 'fd-tdee-tracking-note',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './tdee-tracking-note.html',
    styleUrl: './tdee-tracking-note.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'fd-row fd-align-center fd-justify-between fd-gap-xs fd-ui-text-muted' },
})
export class TdeeTrackingNoteComponent {
    protected readonly locale = injectCurrentLanguage();
    public readonly insight = input.required<TdeeInsight | null>();
    public readonly progress = input.required<TrackingProgress | null>();
    public readonly active = input.required<'food' | 'weight' | null>();
    public readonly mealAction = output();
    public readonly weightAction = output();
    public readonly profileAction = output();
    protected readonly foodUnit = computed(() => trackingUnit(this.progress()?.foodLeft ?? 0, this.locale(), 'food'));
    protected readonly weightUnit = computed(() => trackingUnit(this.progress()?.weightLeft ?? 0, this.locale(), 'weight'));
    protected readonly note = computed(() => {
        const progress = this.progress();
        if (progress === null || (this.insight()?.adaptiveTdee ?? 0) > 0) {
            return 'TDEE_CARD.SOURCE_DETAILS';
        }
        if (progress.foodLeft > 0 && progress.weightLeft > 0) {
            return 'TDEE_CARD.MISSING_BOTH';
        }
        if (progress.foodLeft > 0) {
            return 'TDEE_CARD.MISSING_FOOD';
        }
        if (progress.weightLeft > 0) {
            return 'TDEE_CARD.MISSING_WEIGHT';
        }
        if (progress.needsSpan) {
            return 'TDEE_CARD.SPAN';
        }
        return 'TDEE_CARD.ESTIMATE_ONLY';
    });
}
