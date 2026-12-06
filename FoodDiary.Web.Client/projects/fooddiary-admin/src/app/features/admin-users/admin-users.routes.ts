import type { Routes } from '@angular/router';

import { adminAuthGuard } from '../../guards/admin-auth.guard';
import { withAdminReportingPeriod } from '../../shared/period/admin-reporting-period.guard';
export const adminUsersRoutes: Routes = [
    withAdminReportingPeriod({
        path: '',
        loadComponent: async () => import('./pages/admin-users').then(m => m.AdminUsersComponent),
        canActivate: [adminAuthGuard],
    }),
    withAdminReportingPeriod({
        path: 'login-activity',
        loadComponent: async () => import('./pages/admin-login-activity-page').then(m => m.AdminLoginActivityPageComponent),
        canActivate: [adminAuthGuard],
    }),
    withAdminReportingPeriod({
        path: 'impersonation-sessions',
        loadComponent: async () => import('./pages/admin-impersonation-sessions-page').then(m => m.AdminImpersonationSessionsPageComponent),
        canActivate: [adminAuthGuard],
    }),
    {
        path: ':id',
        loadComponent: async () => import('./pages/admin-user-page').then(m => m.AdminUserPageComponent),
        canActivate: [adminAuthGuard],
    },
];
