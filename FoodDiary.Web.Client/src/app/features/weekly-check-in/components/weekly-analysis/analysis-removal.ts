import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';

@Component({
    selector: 'fd-analysis-removal',
    imports: [TranslatePipe, FdUiButtonComponent],
    templateUrl: './analysis-removal.html',
    styleUrl: './analysis-removal.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'fd-row fd-wrap fd-gap-card-item fd-justify-end' },
})
export class AnalysisRemovalComponent {
    protected readonly vm = inject(WeeklyAnalysisFacade);
    public readonly compact = input(false);
}
