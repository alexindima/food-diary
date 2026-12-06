import type { Routes } from '@angular/router';

import { adminAuthGuard } from '../../guards/admin-auth.guard';
import { withAdminReportingPeriod } from '../../shared/period/admin-reporting-period.guard';
export const adminAcquisitionRoutes: Routes = [
    withAdminReportingPeriod(
        {
            path: '',
            loadComponent: async () => import('./pages/admin-acquisition').then(m => m.AdminAcquisitionComponent),
            canActivate: [adminAuthGuard],
        },
        '30d',
    ),
];
