import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-fasting-page-skeleton',
    imports: [FdUiCardSurfaceDirective, PageSkeletonComponent, SkeletonComponent],
    templateUrl: './fasting-page-skeleton.html',
    styleUrl: './fasting-page-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingPageSkeletonComponent {}
