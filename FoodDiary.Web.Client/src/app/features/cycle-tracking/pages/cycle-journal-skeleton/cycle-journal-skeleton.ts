import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-cycle-journal-skeleton',
    imports: [FdUiCardSurfaceDirective, FdUiCardComponent, PageSkeletonComponent, SkeletonComponent],
    templateUrl: './cycle-journal-skeleton.html',
    styleUrls: ['../cycle-tracking-page.scss', '../cycle-journal-hero/cycle-journal-hero.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleJournalSkeletonComponent {
    protected readonly calendarTiles = Array.from({ length: 42 }, (_, index) => index);
}
