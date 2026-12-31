import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import type { UtcInstant } from '../../../../../shared/models/semantics/date-value';
import type { ClientFastingView } from '../client-dashboard-lib/client-dashboard.mapper';

@Component({
    selector: 'fd-client-dashboard-fasting-card',
    imports: [UserDateTimePipe, TranslatePipe, FdUiCardComponent],
    templateUrl: './client-dashboard-fasting-card.html',
    styleUrl: './client-dashboard-fasting-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientDashboardFastingCardComponent {
    protected readonly locale = injectCurrentLanguage();
    public readonly fasting = input<ClientFastingView | null>(null);
    public readonly history = input<Array<{ startedAtUtc: UtcInstant; endedAtUtc: UtcInstant }>>([]);
    public readonly visible = input(false);
}
