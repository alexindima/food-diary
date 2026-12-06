import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import type { AdminId, AdminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { adminLoginLabelKey } from '../lib/admin-login-label';
import type { AdminLoginEventColumn } from '../models/admin-login-activity-table.models';
import type { AdminUserLoginEvent } from '../models/admin-user.models';

type LoginCell =
    | { instant: AdminUtcInstant }
    | { userId: AdminId<'user'>; email: string }
    | { label: string; suffix?: string | null }
    | { text: string };

@Component({
    selector: 'td[fdAdminLoginActivityColumn]',
    imports: [AdminUtcDateTimePipe, RouterLink, TranslatePipe],
    templateUrl: './admin-login-activity-cell.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminLoginActivityCellComponent {
    public readonly column = input.required<AdminLoginEventColumn>({ alias: 'fdAdminLoginActivityColumn' });
    public readonly event = input.required<AdminUserLoginEvent>();
    protected readonly value = computed((): LoginCell => {
        const entry = this.event();
        switch (this.column()) {
            case 'loggedIn': {
                return { instant: entry.loggedInAtUtc };
            }
            case 'user': {
                return { userId: entry.userId, email: entry.userEmail ?? '—' };
            }
            case 'provider': {
                return { label: adminLoginLabelKey(entry.authProvider, 'provider') };
            }
            case 'device': {
                return { label: adminLoginLabelKey(entry.deviceType, 'device') };
            }
            case 'browser': {
                return { label: adminLoginLabelKey(entry.browserName, 'client'), suffix: entry.browserVersion };
            }
            case 'os': {
                return { label: adminLoginLabelKey(entry.operatingSystem, 'client') };
            }
            case 'ip': {
                return { text: entry.maskedIpAddress ?? '-' };
            }
        }
    });
}
