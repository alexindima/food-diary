import { inject } from '@angular/core';
import { type CanActivateFn, type Route, Router } from '@angular/router';

import { ADMIN_REPORTING_ROUTE, AdminReportingPeriodState, AdminReportingRoute } from './admin-reporting-period';

const inheritAdminReportingPeriod =
    ({ prefix, defaultPeriod }: AdminReportingRoute): CanActivateFn =>
    (route, state) => {
        const router = inject(Router);
        const selection = inject(AdminReportingPeriodState).selection();
        if (selection === null) {
            return true;
        }
        const periodKey = `${prefix}period`;
        if (route.queryParamMap.has(periodKey) || selection.period === defaultPeriod) {
            return true;
        }

        // Inherit before activating the page so it cannot request data for its implicit default.
        const destination = router.parseUrl(state.url);
        const params = new Map(Object.entries(destination.queryParams));
        params.set(periodKey, selection.period);
        params.delete(`${prefix}from`);
        params.delete(`${prefix}to`);
        if (selection.period === 'custom') {
            params.set(`${prefix}from`, selection.from);
            params.set(`${prefix}to`, selection.to);
        }
        destination.queryParams = Object.fromEntries(params);
        return destination;
    };

export function withAdminReportingPeriod(route: Route, defaultPeriod = 'all', prefix = ''): Route {
    const settings = new AdminReportingRoute(defaultPeriod, prefix);
    return {
        ...route,
        data: { ...route.data, [ADMIN_REPORTING_ROUTE]: settings },
        canActivate: [...(route.canActivate ?? []), inheritAdminReportingPeriod(settings)],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    };
}
