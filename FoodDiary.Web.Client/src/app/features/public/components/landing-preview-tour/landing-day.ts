import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiProgressRingComponent } from 'fd-ui-kit/progress-ring/fd-ui-progress-ring';

import { buildHeroSummaryCard } from './landing-preview-tour-data.mapper';

@Component({
    selector: 'fd-landing-day',
    imports: [TranslatePipe, FdUiIconComponent, FdUiProgressRingComponent],
    templateUrl: './landing-day.html',
    styleUrl: './landing-day.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LandingDayComponent {
    public readonly expanded = output();
    protected readonly day = buildHeroSummaryCard(key => key);
    protected readonly metrics = this.day.nutrientBars.map(bar => ({ ...bar, fraction: Math.min(1, bar.current / bar.target) }));
}
