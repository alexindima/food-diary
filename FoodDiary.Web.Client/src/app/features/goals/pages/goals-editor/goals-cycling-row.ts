import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, model, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    type FdUiBarChartCategory,
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiFormErrorComponent,
    FdUiIconComponent,
    FdUiSwitchComponent,
    FdUiTrendChartComponent,
} from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { MS_PER_DAY } from '../../../../shared/lib/time.constants';
import { type DayCalorieKey, DAYS_OF_WEEK } from '../../../../shared/models/goals.data';
import { GoalsCyclingDayComponent } from './goals-cycling-day';
import { calculateWeeklyCalories, type GoalNumberKey } from './goals-editor.models';

const MONDAY_UTC = Date.parse('2024-01-01T00:00:00Z');
const WEEKDAY_COUNT = 5;
const CALORIE_STEP = 50;

@Component({
    selector: 'fd-goals-cycling-row',
    imports: [
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiSwitchComponent,
        FdUiFormErrorComponent,
        FdUiTrendChartComponent,
        GoalsCyclingDayComponent,
    ],
    templateUrl: './goals-cycling-row.html',
    styleUrl: './goals-cycling-row.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsCyclingRowComponent {
    public readonly enabled = model.required<boolean>();
    public readonly todayKey = input.required<DayCalorieKey>();
    public readonly baseCalories = input.required<number>();
    public readonly dayCalories = input.required<Record<DayCalorieKey, number>>();
    public readonly incompleteNumbers = input.required<ReadonlySet<GoalNumberKey>>();
    public readonly dayCaloriesChange = output<{ key: DayCalorieKey; value: number | null }>();

    protected readonly language = injectCurrentLanguage();
    protected readonly total = computed(() => calculateWeeklyCalories(this.dayCalories()));
    protected readonly hasFiniteTotal = computed(() => Number.isFinite(this.total()));
    protected readonly average = computed(() => Math.round(this.total() / DAYS_OF_WEEK.length));
    protected readonly selectedKey = linkedSignal(() => this.todayKey());
    protected readonly days = computed(() => {
        const locale = this.language();
        const long = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
        const short = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
        const capitalize = (name: string): string => name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
        return DAYS_OF_WEEK.map(({ key }, index) => {
            const instant = MONDAY_UTC + index * MS_PER_DAY;
            return { key, name: capitalize(long.format(instant)), label: capitalize(short.format(instant)) };
        });
    });
    protected readonly selectedName = computed(() => this.days().find(day => day.key === this.selectedKey())?.name);
    protected readonly selectedIncomplete = computed(() => this.incompleteNumbers().has(this.selectedKey()));
    protected readonly cannotDecrease = computed(() => this.selectedIncomplete() || this.dayCalories()[this.selectedKey()] <= 0);
    protected readonly incompleteNames = computed(() =>
        this.days()
            .filter(day => this.incompleteNumbers().has(day.key))
            .map(day => day.name)
            .join(', '),
    );
    protected readonly showAverage = computed(() => this.hasFiniteTotal() && this.incompleteNames() === '');
    protected readonly categories = computed<readonly FdUiBarChartCategory[]>(() =>
        this.days().map(day => {
            const highlighted = day.key === this.selectedKey();
            const color = highlighted ? 'var(--fd-bg-primary)' : 'color-mix(in srgb, var(--fd-bg-primary) 45%, var(--fd-bg-surface))';
            return {
                label: day.label,
                highlighted,
                values: [{ label: day.name, value: this.incompleteNumbers().has(day.key) ? null : this.dayCalories()[day.key], color }],
            };
        }),
    );

    protected selectDay(index: number): void {
        const day = DAYS_OF_WEEK[index];
        if (day !== undefined) {
            this.selectedKey.set(day.key);
        }
    }

    protected changeDay(change: { key: DayCalorieKey; value: number | null }): void {
        this.selectedKey.set(change.key);
        this.dayCaloriesChange.emit(change);
    }

    protected step(direction: -1 | 1): void {
        const key = this.selectedKey();
        const value = Math.max(0, this.dayCalories()[key] + direction * CALORIE_STEP);
        this.dayCaloriesChange.emit({ key, value });
    }

    protected repeatWeekdays(): void {
        const value = this.dayCalories()[this.selectedKey()];
        for (const day of DAYS_OF_WEEK.slice(0, WEEKDAY_COUNT)) {
            if (day.key !== this.selectedKey()) {
                this.dayCaloriesChange.emit({ key: day.key, value });
            }
        }
    }

    protected resetDays(): void {
        for (const day of DAYS_OF_WEEK) {
            this.dayCaloriesChange.emit({ key: day.key, value: this.baseCalories() });
        }
    }
}
