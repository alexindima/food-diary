import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { TdeeInsight } from '../../../../shared/models/tdee-insight.data';
import { compareEnergy, trackingProgress, trackingUnit } from '../../lib/tdee-tracking';
import { TdeeInsightCardDetailsComponent } from './tdee-insight-card-details/tdee-insight-card-details';
import { TdeeTrackingNoteComponent } from './tdee-tracking-note';

@Component({
    selector: 'fd-tdee-tracking',
    imports: [
        DecimalPipe,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        TdeeTrackingNoteComponent,
        TdeeInsightCardDetailsComponent,
    ],
    templateUrl: './tdee-tracking.html',
    styleUrl: './tdee-tracking.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TdeeTrackingComponent {
    protected readonly locale = injectCurrentLanguage();
    public readonly insight = input.required<TdeeInsight | null>();
    public readonly mealAction = output();
    public readonly weightAction = output();
    public readonly profileAction = output();
    protected readonly active = signal<'food' | 'weight' | null>(null);
    protected readonly progress = computed(() => trackingProgress(this.insight()?.tracking));
    protected readonly rows = computed(() =>
        this.progress()?.rows.map(row => {
            const enough = row.count >= row.required;
            const pluralCount = enough ? row.count : 0;
            return { ...row, enough, unitKey: trackingUnit(pluralCount, this.locale(), row.id) };
        }),
    );
    protected readonly comparison = computed(() => {
        const insight = this.insight();
        return insight !== null && insight.adaptiveTdee !== null && insight.estimatedTdee !== null
            ? compareEnergy(insight.estimatedTdee, insight.adaptiveTdee)
            : null;
    });
    protected toggle(row: 'food' | 'weight'): void {
        this.active.update(current => (current === row ? null : row));
    }
}
