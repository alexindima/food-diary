import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FdUiCardComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-goals-skeleton',
    imports: [FdUiCardComponent, SkeletonComponent],
    templateUrl: './goals-skeleton.html',
    styleUrl: './goals-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsSkeletonComponent {}
