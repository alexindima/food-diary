import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../../../components/shared/skeleton/skeleton';
import { RECIPE_LIST_OVERVIEW_RECENT_LIMIT } from '../../recipe-list.config';

@Component({
    selector: 'fd-recipe-list-recent-skeleton',
    imports: [FdUiCardSurfaceDirective, SkeletonComponent],
    templateUrl: './recipe-list-recent-skeleton.html',
    styleUrl: './recipe-list-results.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeListRecentSkeletonComponent {
    protected readonly placeholders = Array.from({ length: RECIPE_LIST_OVERVIEW_RECENT_LIMIT }, (_, index) => index);
}
