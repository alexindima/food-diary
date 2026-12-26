import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FdUiCardComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';

const MEDALS_PER_CATEGORY = { meals: 6, streak: 6, habits: 4, academy: 4 };

@Component({
    selector: 'fd-gamification-skeleton',
    imports: [FdUiCardComponent, SkeletonComponent],
    templateUrl: './gamification-skeleton.html',
    styleUrls: ['./gamification-habit-path.scss', './gamification-badge-collection.scss', './gamification-skeleton.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GamificationSkeletonComponent {
    protected readonly shelves = Object.values(MEDALS_PER_CATEGORY).map(length => Array.from({ length }, (_, index) => index));
}
