import { NgOptimizedImage, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { WeeklyCheckInFacade } from '../../lib/weekly-check-in.facade';
import { formatWeekRange } from '../../lib/weekly-dates';
import type { WeekSummary } from '../../models/weekly-check-in.data';

const MILLILITRES_PER_LITRE = 1000;
const PREFIX = 'WEEKLY_CHECK_IN.PAGE.';

function countForm(count: number, language: string): string {
    const category = new Intl.PluralRules(language).select(count);
    return category === 'one' ? 'ONE' : category === 'few' ? 'FEW' : 'MANY';
}

function comparisonKey(current: boolean, last: number | undefined, delta: number, language: string): string {
    if (current) {
        return 'ONGOING';
    }
    if (last === undefined || last === 0) {
        return 'NO_COMPARISON';
    }
    if (delta === 0) {
        return 'EQUAL';
    }
    return (delta > 0 ? 'MORE_' : 'LESS_') + countForm(Math.abs(delta), language);
}

@Component({
    selector: 'fd-weekly-overview',
    imports: [
        TranslatePipe,
        FdUiIconComponent,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiHintDirective,
        NgOptimizedImage,
        NgTemplateOutlet,
        LocalizedNumberPipe,
    ],
    templateUrl: './weekly-overview.html',
    styleUrl: './weekly-overview.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeeklyOverviewComponent {
    protected readonly vm = inject(WeeklyCheckInFacade);
    public readonly week = input.required<WeekSummary>();
    public readonly details = output();
    public readonly editGoal = output();
    protected readonly language = injectCurrentLanguage();
    protected readonly range = computed(() => formatWeekRange(this.vm.selectedWeek(), this.language()));
    protected readonly goal = this.vm.selectedWeekGoal;
    protected readonly summary = computed(() => {
        const count = this.week().daysLogged;
        const last = this.vm.lastWeek()?.daysLogged;
        const delta = count - (last ?? 0);
        const current = !this.vm.isSelectedWeekPast();
        const amount = Math.abs(delta);
        const note = comparisonKey(current, last, delta, this.language());
        const previous = this.vm.isSelectedWeekPast() && !this.vm.isGoalPeriodClosed();
        return {
            heading: PREFIX + (count === 0 ? 'EMPTY' : `COVERAGE_${countForm(count, this.language())}`),
            comparison: PREFIX + (count === 0 ? 'EMPTY_HINT' : note),
            amount,
            period: current ? 'WEEKLY_CHECK_IN.WEEK_PICKER.CURRENT' : previous ? `${PREFIX}PREVIOUS` : `${PREFIX}PAST`,
        };
    });
    protected readonly metrics = computed(() => {
        const w = this.week();
        const water = {
            key: 'WATER',
            value: w.totalHydrationMl > 0 ? w.avgDailyHydrationMl / MILLILITRES_PER_LITRE : null,
            icon: 'water_drop',
            unit: `${PREFIX}LITRES`,
            digits: 2,
        };
        if (w.daysLogged === 0) {
            return water.value === null ? [] : [water];
        }
        return [
            {
                key: 'CALORIES',
                value: w.avgDailyCalories,
                icon: 'local_fire_department',
                unit: 'GENERAL.UNITS.KCAL',
                digits: 0,
            },
            { key: 'PROTEIN', value: w.avgProteins, icon: 'fitness_center', unit: 'GENERAL.UNITS.G', digits: 1 },
            { key: 'FAT', value: w.avgFats, icon: 'water_drop', unit: 'GENERAL.UNITS.G', digits: 1 },
            { key: 'CARBS', value: w.avgCarbs, icon: 'grass', unit: 'GENERAL.UNITS.G', digits: 1 },
            water,
        ];
    });
}
