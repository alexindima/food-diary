import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';

import { SkeletonComponent } from '../skeleton/skeleton';

@Component({
    selector: 'fd-skeleton-card',
    imports: [FdUiCardSurfaceDirective, SkeletonComponent],
    templateUrl: './skeleton-card.html',
    styleUrl: './skeleton-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SkeletonCardComponent {}
