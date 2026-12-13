import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { CyclePredictionViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';

@Component({
    selector: 'fd-cycle-prediction-card',
    imports: [TranslatePipe, FdUiCardComponent, FdUiIconComponent, FdUiButtonComponent],
    templateUrl: './cycle-prediction-card.html',
    styleUrl: '../cycle-tracking-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class CyclePredictionCardComponent {
    public readonly predictionView = input.required<CyclePredictionViewModel | null>();
    public readonly revisionCount = input.required<number>();
    public readonly historyRequested = output();
}
