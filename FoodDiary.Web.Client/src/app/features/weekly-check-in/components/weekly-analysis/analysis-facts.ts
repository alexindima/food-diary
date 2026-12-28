import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { AnalysisReport } from '../../models/weekly-analysis.data';

@Component({
    selector: 'fd-analysis-facts',
    imports: [TranslatePipe, LocalizedNumberPipe],
    templateUrl: './analysis-facts.html',
    styleUrl: './analysis-facts.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisFactsComponent {
    protected readonly language = injectCurrentLanguage();
    public readonly report = input.required<AnalysisReport>();
}
