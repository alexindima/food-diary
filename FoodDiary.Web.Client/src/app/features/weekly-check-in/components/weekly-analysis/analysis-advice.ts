import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
@Component({
    selector: 'fd-analysis-advice',
    imports: [TranslatePipe, FdUiIconComponent],
    templateUrl: './analysis-advice.html',
    styleUrl: './analysis-advice.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisAdviceComponent {
    protected readonly vm = inject(WeeklyAnalysisFacade);
}
