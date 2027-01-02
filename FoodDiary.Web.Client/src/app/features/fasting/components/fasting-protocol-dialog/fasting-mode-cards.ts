import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { HOURS_PER_DAY } from '../../../../shared/lib/time.constants';
import type { FastingMode } from '../../../../shared/models/fasting.data';
import { DEFAULT_FASTING_PLAN, type FastingPlanSelection } from '../../lib/fasting-plan';
import { FastingModeArtComponent } from './fasting-mode-art';
import { dayUnit, MODE_LABELS } from './fasting-wizard.model';

const MODES = [
    { mode: 'intermittent', hint: 'FASTING.WIZARD.DAILY_HINT' },
    { mode: 'extended', hint: 'FASTING.WIZARD.ONCE_HINT' },
    { mode: 'cyclic', hint: 'FASTING.WIZARD.CYCLE_HINT' },
] as const;

@Component({
    selector: 'fd-fasting-mode-cards',
    imports: [FdUiCardSurfaceDirective, FastingModeArtComponent, FdUiIconComponent, TranslatePipe],
    templateUrl: './fasting-mode-cards.html',
    styleUrl: './fasting-mode-cards.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingModeCardsComponent {
    private readonly language = injectCurrentLanguage();

    public readonly plan = input<FastingPlanSelection>(DEFAULT_FASTING_PLAN);
    public readonly selectedMode = input<FastingMode>();
    public readonly chosen = output<FastingMode>();

    protected readonly choices = computed(() => {
        const plan = this.plan();
        const language = this.language();
        const examples = {
            intermittent: [
                { value: plan.intermittentHours, unit: 'FASTING.HOURS' },
                { value: HOURS_PER_DAY - plan.intermittentHours, unit: 'FASTING.HOURS' },
            ],
            extended: [{ value: plan.extendedHours, unit: 'FASTING.HOURS' }],
            cyclic: [
                { value: plan.fastDays, unit: dayUnit(plan.fastDays, language) },
                { value: plan.eatDays, unit: dayUnit(plan.eatDays, language) },
            ],
        };

        return MODES.map(({ mode, hint }) => ({
            mode,
            hint,
            title: MODE_LABELS[mode],
            example: examples[mode],
            selected: mode === this.selectedMode(),
        }));
    });
}
