import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { HOURS_PER_DAY, MS_PER_HOUR } from '../../../../shared/lib/time.constants';
import type { FastingPlanSelection } from '../../lib/fasting-plan';
import { dialPosition } from './fasting-schedule';
import { dayUnit } from './fasting-wizard.model';

const CLOCK_DEGREES = 360;
const DAY_GAP = 0.004;

type Tone = 'food' | 'fast' | 'once';

type Arc = { tone: Tone; label: string; transform: string; dash: string };

function arc(tone: Tone, start: number, length: number, label: string): Arc {
    return {
        tone,
        label,
        transform: `rotate(${start * CLOCK_DEGREES} 140 140)`,
        dash: `${length} ${1 - length}`,
    };
}

@Component({
    selector: 'fd-fasting-schedule-dial',
    imports: [FdUiIconComponent, TranslatePipe],
    templateUrl: './fasting-schedule-dial.html',
    styleUrl: './fasting-schedule-dial.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.cycle]': "plan().mode === 'cyclic'" },
})
export class FastingScheduleDialComponent {
    private readonly language = injectCurrentLanguage();
    public readonly plan = input.required<FastingPlanSelection>();
    public readonly start = input.required<Date>();
    public readonly timeZone = input<string>();
    protected readonly face = computed(() => {
        const plan = this.plan();
        switch (plan.mode) {
            case 'extended': {
                const session = arc('once', 0, 1, 'FASTING.WIZARD.SESSION');
                return {
                    arcs: [session],
                    legend: [session],
                    pins: [session],
                    icon: 'timer',
                    tone: 'once',
                    value: plan.extendedHours,
                    unit: 'FASTING.HOURS',
                    caption: 'FASTING.WIZARD.NO_REPEAT',
                };
            }
            case 'cyclic': {
                const total = plan.fastDays + plan.eatDays;
                const fast = arc('fast', 0, plan.fastDays / total, 'FASTING.WIZARD.FAST');
                const food = arc('food', plan.fastDays / total, plan.eatDays / total, 'FASTING.WIZARD.FOOD_DAYS');
                const segments = Array.from({ length: total }, (_, i) =>
                    arc(i < plan.fastDays ? 'fast' : 'food', i / total + DAY_GAP / 2, 1 / total - DAY_GAP, ''),
                );
                return {
                    arcs: segments,
                    legend: [fast, food],
                    pins: [],
                    icon: 'calendar_month',
                    tone: 'food',
                    value: total,
                    unit: dayUnit(total, this.language()),
                    caption: 'FASTING.WIZARD.IN_CYCLE',
                };
            }
            case 'intermittent': {
                const start = dialPosition(this.start(), this.timeZone());
                const end = dialPosition(new Date(this.start().getTime() + plan.intermittentHours * MS_PER_HOUR), this.timeZone());
                // On a daylight saving transition the local clock may skip or repeat an hour.
                const span = end === start ? plan.intermittentHours / HOURS_PER_DAY : (end - start + 1) % 1;
                const fast = arc('fast', start, span, 'FASTING.WIZARD.FAST');
                const food = arc('food', start + span, 1 - span, 'FASTING.WIZARD.FOOD');
                const parts = [fast, food];
                return {
                    arcs: parts,
                    legend: parts,
                    pins: parts,
                    icon: 'dark_mode',
                    tone: 'fast',
                    value: `${plan.intermittentHours}:${HOURS_PER_DAY - plan.intermittentHours}`,
                    unit: null,
                    caption: 'FASTING.WIZARD.EVERY_DAY',
                };
            }
        }
    });
}
