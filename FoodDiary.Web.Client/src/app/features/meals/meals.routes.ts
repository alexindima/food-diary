import type { Routes } from '@angular/router';

import { MEAL_PLAN_PROVIDERS } from '../../composition/meal-plan.providers';
import { editorUnsavedChangesGuard } from '../../shared/forms/editor-unsaved-changes.guard';
import { healthConsentGuard } from '../../shared/privacy/health-consent.guard';
import { MealContainerComponent } from './pages/container/meal-container';
import { mealResolver } from './resolvers/meal.resolver';
import { mealTaskResolver } from './resolvers/meal-task.resolver';

const routes: Routes = [
    {
        path: '',
        component: MealContainerComponent,
        children: [
            {
                path: '',
                canActivate: [healthConsentGuard],
                providers: [...MEAL_PLAN_PROVIDERS],
                loadComponent: async () => import('./pages/list/meal-list').then(m => m.MealListComponent),
            },
            {
                path: 'add',
                resolve: { diaryTask: mealTaskResolver },
                canDeactivate: [editorUnsavedChangesGuard],
                loadComponent: async () => import('./pages/manage/meal-add/meal-add').then(m => m.MealAddComponent),
            },
            {
                path: ':id/edit',
                canActivate: [healthConsentGuard],
                canDeactivate: [editorUnsavedChangesGuard],
                loadComponent: async () => import('./pages/manage/meal-edit/meal-edit').then(m => m.MealEditComponent),
                resolve: { meal: mealResolver, diaryTask: mealTaskResolver },
            },
        ],
    },
];

export default routes;
