import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiCardActionsDirective } from 'fd-ui-kit/card/fd-ui-card-actions.directive';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { DynamicProgressBarComponent } from '../dynamic-progress-bar/dynamic-progress-bar';
import { calculateDailyProgressPercent, calculateRemainingCalories, resolveDailyProgressMotivationKey } from './daily-progress-card.utils';

@Component({
    selector: 'fd-daily-progress-card',
    imports: [
        DecimalPipe,
        TranslatePipe,
        FdUiHintDirective,
        FdUiCardComponent,
        DynamicProgressBarComponent,
        FdUiButtonComponent,
        FdUiCardActionsDirective,
    ],
    templateUrl: './daily-progress-card.html',
    styleUrl: './daily-progress-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DailyProgressCardComponent {
    protected readonly locale = injectCurrentLanguage();

    public readonly date = input.required<Date>();
    public readonly consumed = input<number>(0);
    public readonly goal = input<number>(0);
    public readonly settingsClick = output();
    public readonly setGoalClick = output();

    protected readonly hasGoal = computed(() => this.goal() > 0);

    protected readonly progressPercent = computed(() => calculateDailyProgressPercent(this.consumed(), this.goal()));

    protected readonly remaining = computed(() => calculateRemainingCalories(this.consumed(), this.goal()));

    protected readonly motivationKey = computed(() => resolveDailyProgressMotivationKey(this.consumed(), this.goal()));
}
