import type { Routes } from '@angular/router';

import { DASHBOARD_CYCLE_PROVIDERS } from '../../composition/dashboard-cycle.providers';
import { DASHBOARD_FASTING_PROVIDERS } from '../../composition/dashboard-fasting.providers';
import { DASHBOARD_MEASUREMENT_PROVIDERS } from '../../composition/dashboard-measurement.providers';
import { unsavedChangesGuard } from '../../guards/unsaved-changes.guard';

const routes: Routes = [
    {
        path: '',
        providers: [...DASHBOARD_MEASUREMENT_PROVIDERS, ...DASHBOARD_FASTING_PROVIDERS, ...DASHBOARD_CYCLE_PROVIDERS],
        canDeactivate: [unsavedChangesGuard],
        loadComponent: async () => import('./pages/dashboard').then(m => m.DashboardComponent),
    },
];

export default routes;
