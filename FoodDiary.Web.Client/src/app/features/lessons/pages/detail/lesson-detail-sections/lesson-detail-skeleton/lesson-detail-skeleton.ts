import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-lesson-detail-skeleton',
    imports: [FdUiCardSurfaceDirective, PageSkeletonComponent, SkeletonComponent],
    templateUrl: './lesson-detail-skeleton.html',
    styleUrls: ['../../_lesson-reader-layout.scss', './lesson-detail-skeleton.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LessonDetailSkeletonComponent {}
