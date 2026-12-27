import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-shopping-list-skeleton',
    imports: [PageSkeletonComponent, SkeletonComponent, FdUiCardComponent],
    templateUrl: './shopping-list-skeleton.html',
    styleUrl: './shopping-list-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShoppingListSkeletonComponent {
    public readonly isMobile = input.required<boolean>();
}
