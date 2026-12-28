import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { HOURS_PER_DAY } from '../../../../shared/lib/time.constants';
import { FASTING_PROTOCOLS } from '../../../../shared/models/fasting.data';
import type { FastingPlanSelection } from '../../lib/fasting-plan';

const PRESETS = FASTING_PROTOCOLS.filter(option => option.value !== 'Custom' && option.value !== 'CustomIntermittent');

export function customSelections(plan: FastingPlanSelection): { intermittent: boolean; extended: boolean } {
    return {
        intermittent: !PRESETS.some(option => option.category === 'intermittent' && option.hours === plan.intermittentHours),
        extended: !PRESETS.some(option => option.category === 'extended' && option.hours === plan.extendedHours),
    };
}

@Component({
    selector: 'fd-fasting-presets',
    imports: [FdUiButtonComponent, TranslatePipe],
    templateUrl: './fasting-presets.html',
    styleUrl: './fasting-presets.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingPresetsComponent {
    public readonly plan = input.required<FastingPlanSelection>();
    public readonly custom = input.required<boolean>();
    public readonly selected = output<number | undefined>();
    protected readonly presets = computed(() => {
        const plan = this.plan();
        if (plan.mode === 'cyclic') {
            return null;
        }
        const daily = plan.mode === 'intermittent';
        const custom = this.custom();
        const value = daily ? plan.intermittentHours : plan.extendedHours;
        const options = PRESETS.filter(option => option.category === plan.mode).map(({ hours }) => ({
            hours,
            label: daily ? `${hours}:${HOURS_PER_DAY - hours}` : String(hours),
            selected: !custom && hours === value,
        }));
        return { title: daily ? 'FASTING.WIZARD.SCHEDULE' : 'FASTING.WIZARD.DURATION', daily, custom, options };
    });
}
