import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { AnalysisReport } from '../../models/weekly-analysis.data';

const FULL_WIDTH = 100;

@Component({
    selector: 'fd-analysis-facts',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiIconComponent],
    templateUrl: './analysis-facts.html',
    styleUrl: './analysis-facts.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisFactsComponent {
    protected readonly language = injectCurrentLanguage();
    public readonly report = input.required<AnalysisReport>();
    protected readonly rows = computed(() => {
        const values = this.report().comparisons.filter(item => item.days > 0 && item.goal > 0);
        // All metrics share a relative scale so the goal markers stay aligned.
        const maximum = Math.max(1, ...values.map(item => item.recorded / item.goal));
        return values.map(item => ({
            ...item,
            width: Math.max(0, item.recorded / item.goal / maximum) * FULL_WIDTH,
            target: FULL_WIDTH / maximum,
        }));
    });
}
