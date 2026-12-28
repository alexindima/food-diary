import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { FastingSession } from '../../../../../shared/models/fasting.data';
import { cycleTargets } from '../../../lib/fasting-cycle-action';

@Component({
    selector: 'fd-fasting-active-basic-controls',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './fasting-active-basic-controls.html',
    styleUrl: '../fasting-controls.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        style: 'display: contents',
    },
})
export class FastingActiveBasicControlsComponent {
    public readonly session = input.required<FastingSession>();
    public readonly isUpdatingCycle = input.required<boolean>();
    public readonly isEnding = input.required<boolean>();

    public readonly skip = output();
    public readonly postpone = output();

    protected readonly cycle = computed(() => {
        const session = this.session();
        const targets = cycleTargets(session);
        if (targets === null) {
            return null;
        }
        const { nextDay, phaseDay, total, eating } = targets;
        const phase = {
            id: 'fasting-next-phase',
            day: phaseDay,
            eating: !eating,
            label: eating ? 'FASTING.START_FAST_NOW' : 'FASTING.SKIP_FASTING_PERIOD',
            event: this.skip,
        };
        const actions =
            nextDay === null
                ? [phase]
                : [{ id: 'fasting-next-day', day: nextDay, eating, label: 'FASTING.SKIP_DAY', event: this.postpone }, phase];
        return { day: targets.currentDay, eating, total, actions };
    });
    protected readonly cyclicActionDisabled = computed(() => this.isUpdatingCycle() || this.isEnding());
}
