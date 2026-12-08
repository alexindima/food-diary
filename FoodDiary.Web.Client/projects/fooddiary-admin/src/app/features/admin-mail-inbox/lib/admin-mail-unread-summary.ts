import { computed, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { distinctUntilChanged, EMPTY, map, switchMap } from 'rxjs';

import { adminVisibleRefresh } from '../../../shared/platform/admin-visible-refresh';
import { AdminAuthService } from '../../admin-auth/contracts/admin-session';
import { AdminMailInboxService } from '../api/admin-mail-inbox.service';
import type { AdminMailInboxUnreadCounts } from '../models/admin-mail-inbox.data';
import { AdminMailInboxPreferences, INCOMING_MAILBOXES } from './admin-mail-inbox-preferences';

// eslint-disable-next-line @angular-eslint/use-injectable-provided-in -- The admin shell owns the mail summary.
@Injectable()
export class AdminMailUnreadSummary {
    private readonly api = inject(AdminMailInboxService);
    private readonly auth = inject(AdminAuthService);
    private readonly preferences = inject(AdminMailInboxPreferences);
    private readonly enabled = signal(false);
    private readonly revision = signal(0);
    private readonly scope = computed(() => {
        const userId = this.auth.getUserId();
        return userId !== null && this.enabled() ? { userId, hiddenRecipients: this.preferences.hiddenRecipients() } : undefined;
    });
    private readonly resource = rxResource({
        params: () => {
            const scope = this.scope();
            return scope === undefined ? undefined : { scope, revision: this.revision() };
        },
        stream: ({ params }) => this.api.getUnreadSummary([...INCOMING_MAILBOXES], [...params.scope.hiddenRecipients]),
    });
    private readonly retained = linkedSignal({
        source: () => ({ scope: this.scope(), result: this.resource.hasValue() ? this.resource.value() : null }),
        computation: ({ scope, result }, previous): AdminMailInboxUnreadCounts | null =>
            scope === undefined ? null : (result ?? (previous?.source.scope === scope ? previous.value : null)),
    });
    public readonly value = this.retained.asReadonly();

    public constructor() {
        const refresh = adminVisibleRefresh();
        toObservable(this.scope)
            .pipe(
                map(scope => scope !== undefined),
                distinctUntilChanged(),
                switchMap(active => (active ? refresh : EMPTY)),
                takeUntilDestroyed(),
            )
            .subscribe(() => this.resource.reload());
    }

    public setEnabled(enabled: boolean): void {
        this.enabled.set(enabled);
    }

    public invalidate(): void {
        this.revision.update(value => value + 1);
    }
}
