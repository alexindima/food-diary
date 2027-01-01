import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiCardFooterDirective, FdUiCardTitleDirective } from 'fd-ui-kit';

import { DashboardSetupFacade } from '../../lib/dashboard-setup.facade';

const SETUP_HINTS = {
    1: 'DASHBOARD.INITIAL_SETUP.HINT',
    2: 'DASHBOARD.INITIAL_SETUP.WEIGHT_HINT',
    3: 'DASHBOARD.INITIAL_SETUP.GOALS_HINT',
} as const;

@Component({
    selector: 'fd-dashboard-setup-card',
    imports: [FdUiCardFooterDirective, FdUiCardTitleDirective, TranslatePipe, FdUiButtonComponent, FdUiCardComponent],
    templateUrl: './dashboard-setup-card.html',
    styleUrl: './dashboard-setup-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardSetupCardComponent {
    protected readonly facade = inject(DashboardSetupFacade);

    public readonly step = input.required<keyof typeof SETUP_HINTS>();
    public readonly primaryAction = output();
    protected readonly titleKey = computed(() =>
        this.step() === 1 ? 'DASHBOARD.INITIAL_SETUP.TITLE' : 'DASHBOARD.INITIAL_SETUP.RESUME_TITLE',
    );
    protected readonly actionKey = computed(() =>
        this.step() === 1 ? 'DASHBOARD.INITIAL_SETUP.START' : 'DASHBOARD.INITIAL_SETUP.CONTINUE',
    );
    protected readonly hintKey = computed(() => SETUP_HINTS[this.step()]);
}
