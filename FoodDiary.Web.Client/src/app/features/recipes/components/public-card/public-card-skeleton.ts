import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-public-recipe-card-skeleton',
    imports: [FdUiCardSurfaceDirective, SkeletonComponent],
    templateUrl: './public-card-skeleton.html',
    styleUrl: './public-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicRecipeCardSkeletonComponent {
    public readonly showFooter = input(false);
}
