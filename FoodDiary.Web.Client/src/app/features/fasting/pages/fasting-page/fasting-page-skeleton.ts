import { ChangeDetectionStrategy, Component } from '@angular/core';

import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-fasting-page-skeleton',
    imports: [PageSkeletonComponent, SkeletonComponent],
    templateUrl: './fasting-page-skeleton.html',
    styleUrl: './fasting-page-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingPageSkeletonComponent {}
