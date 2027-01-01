import { inject } from '@angular/core';
import { type CanActivateFn, Router, type Routes } from '@angular/router';

import { DASHBOARD_CYCLE_PROVIDERS } from '../../composition/dashboard-cycle.providers';
import { DASHBOARD_FASTING_PROVIDERS } from '../../composition/dashboard-fasting.providers';
import { DASHBOARD_MEASUREMENT_PROVIDERS } from '../../composition/dashboard-measurement.providers';
import { unsavedChangesGuard } from '../../guards/unsaved-changes.guard';
import { redirectAfterEditorCheck } from '../../shared/forms/editor-unsaved-changes.guard';
import { formatDateInputValue } from '../../shared/lib/local-date.utils';
import { UserFacade } from '../../shared/lib/user.facade';
import { dateInProfileZone, profileDayFormatter } from '../../shared/platform/profile-calendar-day';
import { parseDashboardDate } from './lib/dashboard-date.utils';

// Quick entry always writes to today. For an earlier reminder use the editor's explicit diary date.
const resolveMealReminder: CanActivateFn = route => {
    const params = route.queryParamMap;
    const day = params.get('date');
    if (day === null || params.get('intent') !== 'log-meal' || parseDashboardDate(day) === null) {
        return true;
    }
    const zone = profileDayFormatter(inject(UserFacade).user()?.timeZoneId);
    const today = zone === null ? new Date() : dateInProfileZone(zone, Date.now());
    if (day === formatDateInputValue(today)) {
        return true;
    }
    const destination = inject(Router).createUrlTree(['/meals/add'], {
        queryParams: {
            dateFrom: day,
            dateTo: day,
            notificationId: params.get('notificationId'),
            notificationUserId: params.get('notificationUserId'),
        },
    });
    return redirectAfterEditorCheck(destination);
};

const routes: Routes = [
    {
        path: '',
        providers: [...DASHBOARD_MEASUREMENT_PROVIDERS, ...DASHBOARD_FASTING_PROVIDERS, ...DASHBOARD_CYCLE_PROVIDERS],
        canActivate: [resolveMealReminder],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        canDeactivate: [unsavedChangesGuard],
        loadComponent: async () => import('./pages/dashboard').then(m => m.DashboardComponent),
    },
];

export default routes;
