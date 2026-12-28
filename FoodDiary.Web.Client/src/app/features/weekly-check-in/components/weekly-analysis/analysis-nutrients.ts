import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { AnalysisReport } from '../../models/weekly-analysis.data';

@Component({
    selector: 'fd-analysis-nutrients',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiIconComponent],
    templateUrl: './analysis-nutrients.html',
    styleUrl: './analysis-nutrients.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisNutrientsComponent {
    public readonly report = input.required<AnalysisReport>();
    protected readonly language = injectCurrentLanguage();
    protected readonly rows = computed(() =>
        this.report().quality?.nutrients.map(item => ({
            ...item,
            unit: item.metric === 'vitamin_b12_ug' ? 'MCG' : 'MG',
            referenceLabel: item.metric === 'sodium_mg' ? 'LIMIT' : 'REFERENCE',
        })),
    );
}
