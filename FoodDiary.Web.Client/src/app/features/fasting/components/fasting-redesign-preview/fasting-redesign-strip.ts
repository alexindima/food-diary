import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { FastingInterval } from '../../../../shared/lib/fasting-phase';
import type { FastingMode, FastingSession } from '../../../../shared/models/fasting.data';

export type FastingScheduleView = {
    subtitle: string | undefined;
    ratio: number;
    end: string;
    middle: string | null;
    label: string;
    left: string;
    right: string;
};
@Component({
    selector: 'fd-fasting-strip',
    imports: [FdUiIconComponent, TranslatePipe],
    templateUrl: './fasting-redesign-strip.html',
    styleUrl: './fasting-redesign-strip.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingStripComponent {
    public readonly planMode = input.required<FastingMode>();
    public readonly session = input.required<FastingSession | null>();
    public readonly schedule = input<FastingScheduleView | null>(null);
    public readonly targetText = input.required<string>();
    public readonly startText = input.required<string>();
    public readonly progress = input.required<number>();
    public readonly phaseLabelKey = input.required<string>();
    public readonly eating = input(false);
    public readonly interval = input<FastingInterval | null>(null);
    public readonly isStarting = input(false);
    public readonly elapsedFormatted = input.required<string>();
    public readonly editStartRequested = output();
    protected readonly elapsedParts = computed(() => {
        const [hours, minutes] = this.elapsedFormatted().split(':');
        return { hours: Number(hours), minutes: Number(minutes) };
    });
}
