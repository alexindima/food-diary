import { HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, type Observable } from 'rxjs';

import { SKIP_GLOBAL_LOADING } from '../../../constants/global-loading-context.tokens';
import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import { StatisticsService } from '../api/statistics.service';
import type { DailyNutritionResult } from '../contracts/daily-nutrition';
import { buildStatisticsSummaryRequest } from './statistics-data-mapper';

@Service()
export class DailyNutritionService {
    private readonly statistics = inject(StatisticsService);

    public remaining(day: Date, timeZoneId: string): Observable<DailyNutritionResult> {
        const request = buildStatisticsSummaryRequest({ start: day, end: day }, timeZoneId);
        const context = new HttpContext().set(SKIP_GLOBAL_LOADING, true);
        return this.statistics.getSummary({ ...request, includeBodyMetrics: false }, context).pipe(
            map((summary): DailyNutritionResult => {
                // A single calendar bucket and its dated targets come from the same read snapshot.
                const goals = summary.days?.[0];
                const actual = summary.nutrition[0];
                if (goals === undefined || actual === undefined || !goals.date.startsWith(formatDateInputValue(day))) {
                    throw new Error('Daily nutrition summary unavailable');
                }
                const { calorieGoal, proteinGoal, fatGoal, carbGoal } = goals;
                // A scheduled zero is intentional. Missing targets must not become zero budgets.
                if (calorieGoal === null || proteinGoal === null || fatGoal === null || carbGoal === null) {
                    return null;
                }
                if (actual.hasIncompleteCaloriesOrMacros === true) {
                    return 'incomplete';
                }
                return {
                    calorieGoal,
                    goals: { calories: calorieGoal, proteins: proteinGoal, fats: fatGoal, carbs: carbGoal },
                    // Keep the signed difference for the after-meal preview, including any previous excess.
                    calories: calorieGoal - actual.totalCalories,
                    protein: proteinGoal - actual.totalProteins,
                    fat: fatGoal - actual.totalFats,
                    carbs: carbGoal - actual.totalCarbs,
                };
            }),
        );
    }
}
