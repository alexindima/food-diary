import type { Routes } from '@angular/router';

import { RecommendationDraftsFacade } from './lib/recommendation-drafts.facade';

const routes: Routes = [
    {
        path: '',
        // Keep replies in memory across a round trip to the diary, independently of the page view.
        providers: [RecommendationDraftsFacade],
        loadComponent: async () => import('./pages/recommendations-page/recommendations-page').then(m => m.RecommendationsPageComponent),
    },
];

export default routes;
