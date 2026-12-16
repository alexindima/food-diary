import { computed, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, switchMap } from 'rxjs';

import { adminVisibleRefresh } from '../../../shared/platform/admin-visible-refresh';
import { AdminAuthService } from '../../admin-auth/contracts/admin-session';
import { AdminMailInboxService } from '../api/admin-mail-inbox.service';
import type { AdminMailInboxUnreadCounts } from '../models/admin-mail-inbox.data';
import { AdminMailInboxPreferences, INCOMING_MAILBOXES } from './admin-mail-inbox-preferences';

type RefreshMode = 'off' | 'sidebar' | 'mail';
const SIDEBAR_REFRESH_INTERVAL_MS = 30_000;

// eslint-disable-next-line @angular-eslint/use-injectable-provided-in -- The admin shell owns the mail summary.
@Injectable()
export class AdminMailUnreadSummary {
    private readonly api = inject(AdminMailInboxService);
    private readonly auth = inject(AdminAuthService);
    private readonly preferences = inject(AdminMailInboxPreferences);
    private readonly mode = signal<RefreshMode>('off');
    private readonly enabled = computed(() => this.mode() !== 'off');
    private readonly revision = signal(0);
    private readonly scope = computed(() => {
        const userId = this.auth.getUserId();
        return userId !== null && this.enabled() && this.auth.isAdmin() && !this.auth.sessionUnavailable()
            ? { userId, hiddenRecipients: this.preferences.hiddenRecipients() }
            : undefined;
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
        const refresh = {
            off: EMPTY,
            sidebar: adminVisibleRefresh(SIDEBAR_REFRESH_INTERVAL_MS),
            mail: adminVisibleRefresh(),
        };
        const activeMode = computed(() => (this.scope() === undefined ? 'off' : this.mode()));
        toObservable(activeMode)
            .pipe(
                switchMap(mode => refresh[mode]),
                takeUntilDestroyed(),
            )
            .subscribe(() => this.resource.reload());
    }

    public setMode(mode: RefreshMode): void {
        const openingMail = mode === 'mail' && this.mode() === 'sidebar';
        this.mode.set(mode);
        if (openingMail) {
            this.resource.reload();
        }
    }

    public invalidate(): void {
        this.revision.update(value => value + 1);
    }
}
