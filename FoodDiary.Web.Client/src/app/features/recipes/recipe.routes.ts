import type { Routes } from '@angular/router';

import { editorUnsavedChangesGuard } from '../../shared/forms/editor-unsaved-changes.guard';
import { RecipeContainerComponent } from './pages/container/recipe-container';
import { recipeResolver } from './resolvers/recipe.resolver';
import { recipeCopyResolver } from './resolvers/recipe-copy.resolver';

const routes: Routes = [
    {
        path: '',
        component: RecipeContainerComponent,
        children: [
            {
                path: '',
                loadComponent: async () => import('./pages/list/recipe-list').then(m => m.RecipeListComponent),
            },
            {
                path: 'add',
                data: { draft: null },
                canDeactivate: [editorUnsavedChangesGuard],
                loadComponent: async () => import('./pages/manage/recipe-add/recipe-add').then(m => m.RecipeAddComponent),
            },
            {
                path: ':id/copy',
                canDeactivate: [editorUnsavedChangesGuard],
                loadComponent: async () => import('./pages/manage/recipe-add/recipe-add').then(m => m.RecipeAddComponent),
                resolve: { draft: recipeCopyResolver },
            },
            {
                path: ':id/edit',
                canDeactivate: [editorUnsavedChangesGuard],
                loadComponent: async () => import('./pages/manage/recipe-edit/recipe-edit').then(m => m.RecipeEditComponent),
                resolve: { recipe: recipeResolver },
            },
        ],
    },
];

export default routes;
