import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-public-recipe-card-skeleton',
    imports: [SkeletonComponent],
    templateUrl: './public-card-skeleton.html',
    styleUrl: './public-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicRecipeCardSkeletonComponent {
    public readonly showFooter = input(false);
}
