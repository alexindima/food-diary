import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { DAILY_NUTRITION } from '../../../../shared/lib/daily-nutrition';
import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';

const PERCENT = 100;

@Component({
    selector: 'fd-ai-daily-balance',
    imports: [TranslatePipe, LocalizedNumberPipe],
    templateUrl: './ai-daily-balance.html',
    styleUrl: './ai-daily-balance.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AiDailyBalanceComponent {
    private readonly fetchDay = inject(DAILY_NUTRITION, { optional: true });
    private readonly invalidation = inject(NutritionDataInvalidationService);
    protected readonly language = injectCurrentLanguage();
    public readonly date = input.required<string>();
    public readonly zone = input<string>();
    public readonly calories = input.required<number>();
    private readonly day = rxResource({
        params: () => {
            const date = parseLocalDateInputValue(this.date());
            if (date === null || this.fetchDay === null || formatDateInputValue(date) !== this.date()) {
                return undefined;
            }
            return {
                date,
                zone: this.zone() ?? new Intl.DateTimeFormat().resolvedOptions().timeZone,
                revision: this.invalidation.statisticsVersion(),
            };
        },
        stream: ({ params }) => {
            if (this.fetchDay === null) {
                throw new Error('Daily nutrition unavailable');
            }
            return this.fetchDay(params.date, params.zone);
        },
    });
    protected readonly balance = computed(() => {
        if (!this.day.hasValue() || this.day.isLoading()) {
            return null;
        }
        const day = this.day.value();
        if (day === null || day === 'incomplete') {
            return null;
        }
        const consumed = day.calorieGoal - day.calories;
        const after = Math.round(consumed + this.calories());
        const goal = Math.round(day.calorieGoal);
        const remaining = goal - after;
        return {
            goal,
            after,
            remaining: Math.abs(remaining),
            over: remaining < 0,
            beforeWidth: goal > 0 ? Math.min(PERCENT, (PERCENT * consumed) / goal) : 0,
            extraWidth: goal > 0 ? Math.max(0, (PERCENT * Math.min(day.calories, this.calories())) / goal) : 0,
        };
    });
    protected readonly message = computed(() => {
        if (this.day.error() !== undefined) {
            return 'AI_REVIEW.BALANCE_ERROR';
        }
        if (this.day.isLoading()) {
            return 'AI_REVIEW.BALANCE_LOADING';
        }
        if (!this.day.hasValue()) {
            return null;
        }
        return this.day.value() === 'incomplete' ? 'AI_REVIEW.INCOMPLETE' : 'AI_REVIEW.NO_GOAL';
    });
}
