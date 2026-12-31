import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import type { UtcInstant } from '../../../../../shared/models/semantics/date-value';
import { clientClock } from '../client-dashboard-lib/client-clock';
import type { ClientFastingView } from '../client-dashboard-lib/client-dashboard.mapper';

@Component({
    selector: 'fd-client-dashboard-fasting-card',
    imports: [TranslatePipe, FdUiCardComponent],
    templateUrl: './client-dashboard-fasting-card.html',
    styleUrl: './client-dashboard-fasting-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientDashboardFastingCardComponent {
    private readonly locale = injectCurrentLanguage();
    public readonly timeZoneId = input<string | null | undefined>(null);
    public readonly fasting = input<ClientFastingView | null>(null);
    public readonly history = input<Array<{ startedAtUtc: UtcInstant; endedAtUtc: UtcInstant }>>([]);
    public readonly visible = input(false);

    private readonly clock = computed(() => clientClock(this.locale(), this.timeZoneId(), 'fast'));
    protected readonly formattedStartLabel = computed(() => {
        const active = this.fasting();
        return active !== null ? this.clock()(active.startedAtUtc) : null;
    });
    protected readonly recent = computed(() => {
        const clock = this.clock();
        return this.history().map(fast => ({ start: clock(fast.startedAtUtc), end: clock(fast.endedAtUtc) }));
    });
}
