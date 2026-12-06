import type { Routes } from '@angular/router';

import { adminAuthGuard } from '../../guards/admin-auth.guard';
import { withAdminReportingPeriod } from '../../shared/period/admin-reporting-period.guard';

export const adminBugsRoutes: Routes = ['', ':id'].map(path =>
    withAdminReportingPeriod({
        path,
        canActivate: [adminAuthGuard],
        loadComponent: async () => import('./pages/admin-bugs').then(module => module.AdminBugsPageComponent),
    }),
);
