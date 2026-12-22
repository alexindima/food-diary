import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { FdCardHoverDirective } from '../../../../shared/ui/card-hover.directive';

@Component({
    selector: 'fd-dashboard-card-shell',
    imports: [FdCardHoverDirective],
    templateUrl: './dashboard-card-shell.html',
    styleUrl: './dashboard-card-shell.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardCardShellComponent {
    public readonly hoverable = input(false);
}
