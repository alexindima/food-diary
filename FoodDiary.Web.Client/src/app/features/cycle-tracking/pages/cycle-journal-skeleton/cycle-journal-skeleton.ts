import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-cycle-journal-skeleton',
    imports: [FdUiCardComponent, PageSkeletonComponent, SkeletonComponent],
    templateUrl: './cycle-journal-skeleton.html',
    styleUrl: '../cycle-tracking-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleJournalSkeletonComponent {
    protected readonly calendarTiles = Array.from({ length: 35 }, (_, index) => index);
}
