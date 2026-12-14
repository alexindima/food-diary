import { DecimalPipe, formatNumber } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiActivateDirective } from 'fd-ui-kit';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';

const TREND_EPSILON = 0.01;

@Component({
    selector: 'fd-weight-summary-card',
    imports: [FdUiActivateDirective, FdUiCardComponent, TranslatePipe, DecimalPipe],
    templateUrl: './weight-summary-card.html',
    styleUrl: './weight-summary-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeightSummaryCardComponent {
    private readonly translateService = inject(TranslateService);
    protected readonly measurements = inject(MeasurementSystemService);
    protected readonly locale = injectCurrentLanguage();

    public readonly latest = input<number | null>(null);
    public readonly previous = input<number | null>(null);
    public readonly desired = input<number | null>(null);
    public readonly cardClick = output();
    protected readonly displayLatest = computed(() => {
        const latest = this.latest();
        return latest === null ? null : this.measurements.displayWeight(latest);
    });

    protected readonly metaText = computed(() => {
        const locale = this.locale();
        const desiredValue = this.desired();
        if (desiredValue !== null) {
            return this.translateService.instant('WEIGHT_CARD.GOAL', {
                value: formatNumber(this.measurements.displayWeight(desiredValue), locale, '1.0-1'),
                unit: this.translateService.instant(this.measurements.weightUnitKey()),
            });
        }

        return this.translateService.instant('WEIGHT_CARD.META_EMPTY');
    });

    protected readonly trend = computed(() => {
        const locale = this.locale();
        const latest = this.latest();
        const previous = this.previous();
        if (latest === null || previous === null) {
            return {
                label: this.translateService.instant('WEIGHT_CARD.NO_PREVIOUS'),
                status: 'neutral',
            };
        }

        const diff = latest - previous;
        if (Math.abs(diff) < TREND_EPSILON) {
            return {
                label: this.translateService.instant('WEIGHT_CARD.NO_CHANGE'),
                status: 'neutral',
            };
        }

        const direction = diff > 0 ? '↗' : '↘';
        const desired = this.desired();

        let status: TrendStatus = 'neutral';
        if (desired !== null) {
            const isImproving = (diff < 0 && latest > desired) || (diff > 0 && latest < desired);
            status = isImproving ? 'positive' : 'negative';
        }

        const change = formatNumber(Math.abs(this.measurements.displayWeight(diff)), locale, '1.1-1');
        return {
            label: `${direction} ${change} ${this.translateService.instant(this.measurements.weightUnitKey())}`,
            status,
        };
    });
}

type TrendStatus = 'positive' | 'negative' | 'neutral';
