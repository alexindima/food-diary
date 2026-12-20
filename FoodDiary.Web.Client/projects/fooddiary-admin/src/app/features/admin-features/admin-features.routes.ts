import type { Routes } from '@angular/router';

import { adminAuthGuard } from '../../guards/admin-auth.guard';

export const adminFeaturesRoutes: Routes = [
    {
        path: '',
        loadComponent: async () => import('./pages/admin-features').then(module => module.AdminFeaturesComponent),
        canActivate: [adminAuthGuard],
    },
];
