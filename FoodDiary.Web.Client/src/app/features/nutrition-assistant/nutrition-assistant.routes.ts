import type { Routes } from '@angular/router';

import { NutritionAssistantPageComponent } from './pages/nutrition-assistant-page';

const routes: Routes = [
    {
        path: '',
        component: NutritionAssistantPageComponent,
        data: { seo: { titleKey: 'SEO.NUTRITION_ASSISTANT', descriptionKey: 'SEO.NUTRITION_ASSISTANT_DESCRIPTION', noIndex: true } },
    },
];

export default routes;
