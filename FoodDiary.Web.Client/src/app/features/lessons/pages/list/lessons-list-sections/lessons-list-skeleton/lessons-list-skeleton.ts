import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../../../components/shared/skeleton/skeleton';
import { LESSON_PAGE_SIZE } from '../../../../lib/list/lesson-list.facade';

@Component({
    selector: 'fd-lessons-list-skeleton',
    imports: [FdUiCardSurfaceDirective, SkeletonComponent],
    templateUrl: './lessons-list-skeleton.html',
    styleUrls: [
        '../lessons-list-progress/lessons-list-progress.scss',
        '../lessons-list-filters/lessons-list-filters.scss',
        '../lessons-list-grid/lessons-list-grid.scss',
        './lessons-list-skeleton.scss',
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LessonsListSkeletonComponent {
    public readonly showRecommendation = input.required<boolean>();
    protected readonly articleSlots = Array.from({ length: LESSON_PAGE_SIZE }, (_, index) => index);
}
