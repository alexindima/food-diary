import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, Injector, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { MealDaySummary } from '../../../../shared/models/meal.data';
import type { RepeatNutrition } from '../../lib/detail/meal-repeat-preview';

const MACROS = [
    { key: 'proteins', label: 'PROTEIN', total: 'totalProteins', goal: 'proteinGoal' },
    { key: 'fats', label: 'FAT', total: 'totalFats', goal: 'fatGoal' },
    { key: 'carbs', label: 'CARB', total: 'totalCarbs', goal: 'carbGoal' },
    { key: 'fiber', label: 'FIBER', total: 'totalFiber', goal: 'fiberGoal' },
] as const;
const TENTHS = 10;
const PERCENT = 100;

function known(day: MealDaySummary | undefined, key: string, value: number | undefined): number | null {
    return value === undefined || !Number.isFinite(value) || day?.unknownNutrients?.includes(`${key}PerBase`) === true ? null : value;
}

type Balance = Record<'before' | 'adding' | 'total' | 'goal' | 'delta' | 'difference', number | null>;

function balance(before: number | null, adding: number | null, target: number | null | undefined, scale: number): Balance {
    const goal = target !== null && target !== undefined && target > 0 ? target : null;
    const total = before === null || adding === null ? null : before + adding;
    // Compare at the displayed precision, so a fraction cannot show as "0 left" or "0 over".
    const delta = total === null || goal === null ? null : (Math.round(goal * scale) - Math.round(total * scale)) / scale;
    return { before, adding, total, goal, delta, difference: delta === null ? null : Math.abs(delta) };
}

function balanceLabel({ total, delta }: Balance, calories = false): string {
    if (delta === null) {
        if (calories) {
            return 'MEAL_REPEAT.TOTALS.DETAILS';
        }
        return total === null ? 'MEAL_REPEAT.TOTALS.UNKNOWN' : 'MEAL_REPEAT.TOTALS.NO_GOAL';
    }
    if (delta <= 0) {
        return delta === 0 ? 'MEAL_REPEAT.TOTALS.MET' : 'MEAL_REPEAT.TOTALS.OVER';
    }
    return calories ? 'MEAL_REPEAT.TOTALS.REMAINING' : 'MEAL_REPEAT.TOTALS.LEFT';
}

@Component({
    selector: 'fd-meal-repeat-totals',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiIconComponent, SkeletonComponent],
    templateUrl: './meal-repeat-totals.html',
    styleUrl: './meal-repeat-totals.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealRepeatTotalsComponent {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    protected readonly language = injectCurrentLanguage();
    public readonly nutrition = input.required<RepeatNutrition>();
    public readonly grams = input<number | null>(null);
    public readonly day = input<MealDaySummary>();
    public readonly loading = input(false);
    protected readonly expanded = signal(false);
    protected readonly macros = computed(() => {
        const day = this.day();
        const nutrition = this.nutrition();
        return MACROS.map(({ key, label, total, goal }) => {
            const values = balance(known(day, key, day?.[total]), nutrition[key], day?.[goal], TENTHS);
            return { key, label, ...values, status: balanceLabel(values) };
        });
    });
    protected readonly calories = computed(() => {
        const day = this.day();
        const values = balance(known(day, 'calories', day?.totalCalories), this.nutrition().calories, day?.calorieGoal, 1);
        return { ...values, status: balanceLabel(values, true) };
    });
    protected readonly meter = computed(() => {
        const { before, total, goal } = this.calories();
        if (before === null || total === null || goal === null) {
            return null;
        }
        const width = PERCENT / Math.max(total, goal);
        const prior = Math.min(before, goal);
        return { prior: prior * width, adding: (Math.min(total, goal) - prior) * width, over: Math.max(0, total - goal) * width };
    });

    protected toggle(): void {
        this.expanded.update(open => !open);
        if (this.expanded()) {
            afterNextRender(
                () => {
                    this.host.nativeElement.scrollIntoView({ block: 'nearest' });
                },
                { injector: this.injector },
            );
        }
    }
}
