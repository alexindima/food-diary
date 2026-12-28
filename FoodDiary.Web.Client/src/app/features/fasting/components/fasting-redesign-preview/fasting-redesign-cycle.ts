import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { buildFastingCycle } from '../../../../shared/lib/fasting-timeline';
import type { FastingSession } from '../../../../shared/models/fasting.data';

const MAX_DAYS_WITH_ICONS = 7;

@Component({
    selector: 'fd-fasting-cycle',
    imports: [FdUiIconComponent, TranslatePipe],
    templateUrl: './fasting-redesign-cycle.html',
    styleUrl: './fasting-redesign-cycle.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingCycleComponent {
    public readonly session = input.required<FastingSession>();
    public readonly onBreak = input.required<boolean>();
    protected readonly days = computed(() => buildFastingCycle(this.session()));
    protected readonly current = computed(() => this.days().find(day => day.current));
    protected readonly compact = computed(() => this.days().length > MAX_DAYS_WITH_ICONS);
}
