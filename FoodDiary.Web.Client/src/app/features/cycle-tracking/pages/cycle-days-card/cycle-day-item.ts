import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { CycleDayCarePromptsComponent } from '../cycle-day-care-prompts/cycle-day-care-prompts';
import type { CycleDayViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';
import { CycleDayBleedingSummaryComponent } from './cycle-day-bleeding-summary';
import { CycleDayObservationsComponent } from './cycle-day-observations';

@Component({
    selector: 'fd-cycle-day-item',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        CycleDayBleedingSummaryComponent,
        CycleDayCarePromptsComponent,
        CycleDayObservationsComponent,
    ],
    templateUrl: './cycle-day-item.html',
    styleUrl: '../cycle-tracking-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleDayItemComponent {
    public readonly item = input.required<CycleDayViewModel>();
    public readonly isClearing = input(false);
    public readonly isConfirming = input(false);
    public readonly isMutationPending = input(false);
    public readonly isRequestPending = input(false);
    public readonly editDay = output<string>();
    public readonly clearDay = output<string>();
    public readonly confirmPeriodStart = output<string>();
}
