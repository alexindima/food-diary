import type { Routes } from '@angular/router';

import { adminAuthGuard } from '../../guards/admin-auth.guard';
import { withAdminReportingPeriod } from '../../shared/period/admin-reporting-period.guard';

export const adminBillingRoutes: Routes = [
    withAdminReportingPeriod({
        path: '',
        loadComponent: async () => import('./pages/admin-billing').then(m => m.AdminBillingComponent),
        canActivate: [adminAuthGuard],
    }),
];
