import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-recipe-library-card-skeleton',
    imports: [FdUiCardSurfaceDirective, SkeletonComponent],
    templateUrl: './recipe-library-card-skeleton.html',
    styleUrls: ['./recipe-library-card.scss', './recipe-library-card-skeleton.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeLibraryCardSkeletonComponent {
    public readonly compact = input(false);
}
