import type { Routes } from '@angular/router';

import { adminAuthGuard } from '../../guards/admin-auth.guard';
import { withAdminReportingPeriod } from '../../shared/period/admin-reporting-period.guard';

export const adminRetentionRoutes: Routes = [
    withAdminReportingPeriod(
        {
            path: '',
            canActivate: [adminAuthGuard],
            loadComponent: async () => import('./pages/admin-retention').then(module => module.AdminRetentionComponent),
        },
        '30d',
        'activity_',
    ),
];
