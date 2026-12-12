import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { resolveTranslateLanguage } from '../../../../shared/i18n/translate-language.utils';
import { formatDateValue } from '../../../../shared/lib/local-date.utils';
import { MeasurementUnitPipe, MeasurementValuePipe } from '../../../../shared/measurements/measurement-display.pipe';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type { WaistGoalHistoryItem } from '../../../../shared/models/user.data';

const PERCENT_MAX = 100;
const DAYS_PER_WEEK = 7;
const MILLISECONDS_PER_DAY = 86_400_000;

@Component({
    selector: 'fd-waist-history-goal-card',
    imports: [
        LocalizedNumberPipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        MeasurementUnitPipe,
        MeasurementValuePipe,
        TranslatePipe,
    ],
    templateUrl: './waist-history-goal-card.html',
    styleUrl: '../../pages/waist-history-page/waist-history-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WaistHistoryGoalCardComponent {
    protected readonly measurements = inject(MeasurementSystemService);
    private readonly translateService = inject(TranslateService);

    protected readonly locale = injectCurrentLanguage();
    public readonly currentWaist = input.required<number | null>();
    public readonly currentWaistDate = input.required<string | null>();
    public readonly desiredWaistCm = input.required<number | null>();
    public readonly startWaistCm = input.required<number | null>();
    public readonly startedAtUtc = input.required<string | null>();
    public readonly hasGoalHistory = input.required<boolean>();
    public readonly lastCompletedGoal = input.required<WaistGoalHistoryItem | null>();
    public readonly configureGoal = output();
    public readonly viewGoalHistory = output();

    protected readonly startDateLabel = computed(() =>
        formatDateValue(this.startedAtUtc(), resolveTranslateLanguage(this.translateService), {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
        })?.replace(/\s*г\.$/u, ''),
    );

    protected readonly lastGoalSummary = computed(() => {
        const goal = this.lastCompletedGoal();
        if (goal === null) {
            return null;
        }
        const language = resolveTranslateLanguage(this.translateService);
        const options = { day: 'numeric', month: 'short', year: 'numeric' } as const;
        const change = goal.endWaistCm === null ? null : goal.endWaistCm - goal.startWaistCm;
        return {
            ...goal,
            startDateLabel: formatDateValue(goal.startedAtUtc, language, options),
            endDateLabel: formatDateValue(goal.endedAtUtc, language, options),
            change,
        };
    });

    protected readonly progress = computed(() => {
        const current = this.currentWaist();
        const goal = this.desiredWaistCm();
        const start = this.startWaistCm();
        if (current === null || goal === null || start === null) {
            return null;
        }
        const direction = Math.sign(goal - start);
        const totalDistance = Math.abs(goal - start);
        const completedDistance = (current - start) * direction;
        const percent =
            totalDistance === 0
                ? current === goal
                    ? PERCENT_MAX
                    : 0
                : Math.min(PERCENT_MAX, Math.max(0, (completedDistance / totalDistance) * PERCENT_MAX));
        const remaining = direction === 0 ? Math.abs(goal - current) : Math.max(0, (goal - current) * direction);
        const daysElapsed = this.daysBetweenEntries();
        const weeklyRate = daysElapsed > 0 ? (completedDistance / daysElapsed) * DAYS_PER_WEEK : 0;
        const daysToGoal = weeklyRate > 0 ? Math.ceil((remaining / weeklyRate) * DAYS_PER_WEEK) : null;
        return { percent, change: current - start, remaining, weeklyRate, daysToGoal, startWaistCm: start, currentWaist: current };
    });

    private daysBetweenEntries(): number {
        const latest = this.currentWaistDate();
        const oldest = this.startedAtUtc();
        if (latest === null || oldest === null) {
            return 0;
        }
        const difference = new Date(latest).getTime() - new Date(oldest).getTime();
        return Number.isFinite(difference) ? Math.max(0, difference / MILLISECONDS_PER_DAY) : 0;
    }
}
