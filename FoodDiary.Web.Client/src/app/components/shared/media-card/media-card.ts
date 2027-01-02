import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';

@Component({
    selector: 'fd-media-card',
    imports: [FdUiCardSurfaceDirective],
    templateUrl: './media-card.html',
    styleUrl: './media-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MediaCardComponent {}
