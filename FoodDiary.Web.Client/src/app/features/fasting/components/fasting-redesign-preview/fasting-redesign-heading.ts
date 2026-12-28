import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { FastingTimeline } from '../../../../shared/lib/fasting-timeline';
import { formatFastingDuration } from '../../../../shared/lib/fasting-timer-card-state';
import type { FastingMode, FastingSession } from '../../../../shared/models/fasting.data';
import type { FastingScheduleView } from './fasting-redesign-strip';

const SECONDS_SUFFIX_LENGTH = 3;
@Component({
    selector: 'fd-fasting-heading',
    imports: [FdUiIconComponent, TranslatePipe],
    templateUrl: './fasting-redesign-heading.html',
    styleUrl: './fasting-redesign-heading.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingHeadingComponent {
    public readonly planMode = input.required<FastingMode>();
    public readonly session = input.required<FastingSession | null>();
    public readonly schedule = input<FastingScheduleView | null>(null);
    public readonly targetText = input.required<string>();
    protected readonly icons = { intermittent: 'dark_mode', extended: 'timer', cyclic: 'calendar_today' };
    public readonly nextPhaseLabelKey = input<string | null>(null);
    public readonly timeline = input.required<FastingTimeline>();
    public readonly protocolLabel = input.required<string>();
    public readonly isPastTarget = input.required<boolean>();
    public readonly elapsedFormatted = input.required<string>();
    public readonly remainingFormatted = input.required<string>();
    protected readonly showElapsed = linkedSignal({ source: computed(() => this.session()?.id), computation: () => false });
    protected readonly clock = computed(() => {
        const time = this.showElapsed()
            ? this.elapsedFormatted()
            : this.isPastTarget()
              ? formatFastingDuration(-this.timeline().remainingMs)
              : this.remainingFormatted();
        return { main: time.slice(0, -SECONDS_SUFFIX_LENGTH), seconds: time.slice(-SECONDS_SUFFIX_LENGTH) };
    });

    protected readonly clockLabel = computed(() => {
        if (this.showElapsed()) {
            return 'FASTING.REDESIGN.ELAPSED';
        }
        if (this.isPastTarget()) {
            return 'FASTING.PLAN.OVERTIME';
        }
        return this.timeline().eating ? 'FASTING.PLAN.UNTIL_DAY' : 'FASTING.PLAN.UNTIL_END';
    });
}
