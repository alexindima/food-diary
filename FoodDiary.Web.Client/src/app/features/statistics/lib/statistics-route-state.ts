import { effect, inject, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import { NORMALIZE_ROUTE_QUERY } from '../../../shared/navigation/query-normalization';
import type { StatisticsFacade } from './statistics.facade';
import type { CustomPeriod } from './statistics-custom-period';
import {
    readStatisticsRouteQuery,
    type StatisticsRouteParams,
    type StatisticsRouteQuery,
    writeStatisticsRouteQuery,
} from './statistics-route-query';

type StatisticsRouteOwner = Pick<
    StatisticsFacade,
    'selectedRange' | 'selectedNutritionTab' | 'customRangeModel' | 'initialize' | 'periodOffset' | 'preferredRange'
>;

function readSelection(facade: StatisticsRouteOwner): StatisticsRouteQuery {
    const custom = facade.customRangeModel().range;
    return {
        range: facade.selectedRange(),
        periodOffset: facade.periodOffset(),
        nutritionTab: facade.selectedNutritionTab(),
        customRange: custom,
    };
}

function samePeriod(current: CustomPeriod | null, next: CustomPeriod): boolean {
    return (
        current?.start.getTime() === next.start.getTime() &&
        current.end.getTime() === next.end.getTime() &&
        current.stepDays === next.stepDays
    );
}

export function connectStatisticsRouteState(facade: StatisticsRouteOwner, readParams: () => StatisticsRouteParams): void {
    const route = inject(ActivatedRoute);
    const router = inject(Router);
    let pendingKey: string | null = null;
    let initialized = false;
    const write = (query: StatisticsRouteQuery, replaceUrl: boolean): void => {
        const serialized = writeStatisticsRouteQuery(query);
        const key = JSON.stringify(serialized);
        const params = untracked(readParams);
        // A selection matching the current URL can still supersede a different pending destination.
        if (
            pendingKey === key ||
            (pendingKey === null && Object.entries(serialized).every(([name, value]) => (params[name] ?? null) === value))
        ) {
            return;
        }
        pendingKey = key;
        void router
            .navigate([], {
                relativeTo: route,
                queryParams: serialized,
                queryParamsHandling: 'merge',
                replaceUrl,
                info: replaceUrl ? NORMALIZE_ROUTE_QUERY : undefined,
                scroll: 'manual',
            })
            .finally(() => {
                if (pendingKey === key) {
                    pendingKey = null;
                }
            });
    };
    effect(() => {
        const query = readStatisticsRouteQuery(readParams(), facade.preferredRange());
        untracked(() => {
            facade.selectedRange.set(query.range);
            facade.periodOffset.set(query.periodOffset);
            facade.selectedNutritionTab.set(query.nutritionTab);
            // Replacing the applied period also resets the open date editor's draft.
            if (query.customRange !== null && !samePeriod(facade.customRangeModel().range, query.customRange)) {
                facade.customRangeModel.set({ range: query.customRange });
            }
            write(query, true);
            if (!initialized) {
                initialized = true;
                facade.initialize();
            }
        });
    });
    effect(() => {
        write(readSelection(facade), false);
    });
}
