import type { Routes } from '@angular/router';

import { adminAuthGuard } from '../../guards/admin-auth.guard';
import { withAdminReportingPeriod } from '../../shared/period/admin-reporting-period.guard';
import { AdminDashboardFacade } from './lib/admin-dashboard.facade';

export const adminDashboardRoutes: Routes = [
    withAdminReportingPeriod(
        {
            path: '',
            loadComponent: async () => import('./pages/admin-dashboard').then(m => m.AdminDashboardComponent),
            canActivate: [adminAuthGuard],
            providers: [AdminDashboardFacade],
        },
        'month',
    ),
];
