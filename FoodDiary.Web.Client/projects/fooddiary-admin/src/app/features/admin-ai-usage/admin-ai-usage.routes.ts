import type { Routes } from '@angular/router';

import { adminAuthGuard } from '../../guards/admin-auth.guard';
import { withAdminReportingPeriod } from '../../shared/period/admin-reporting-period.guard';
export const adminAiUsageRoutes: Routes = [
    withAdminReportingPeriod({
        path: '',
        loadComponent: async () => import('./pages/admin-ai-usage').then(m => m.AdminAiUsageComponent),
        canActivate: [adminAuthGuard],
    }),
];
