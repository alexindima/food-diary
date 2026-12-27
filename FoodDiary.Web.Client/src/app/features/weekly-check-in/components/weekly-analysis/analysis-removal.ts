import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';

@Component({
    selector: 'fd-analysis-removal',
    imports: [TranslatePipe, FdUiButtonComponent],
    templateUrl: './analysis-removal.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisRemovalComponent {
    protected readonly vm = inject(WeeklyAnalysisFacade);
}
