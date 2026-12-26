import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
    selector: 'fd-page-skeleton',
    imports: [TranslatePipe],
    templateUrl: './page-skeleton.html',
    styleUrl: './page-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { role: 'status' },
})
export class PageSkeletonComponent {}
