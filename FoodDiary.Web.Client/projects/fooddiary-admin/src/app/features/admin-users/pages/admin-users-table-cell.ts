import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent, FdUiStatusBadgeComponent, type FdUiStatusBadgeTone } from 'fd-ui-kit';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import type { AdminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { adminUserFullName } from '../lib/admin-user-name';
import { type AdminPremiumLabel, type AdminPremiumState, summarizeAdminPremiumAccess } from '../lib/admin-user-premium-access';
import type { AdminUser } from '../models/admin-user.models';
import type { AdminUsersColumnId } from '../models/admin-users-table.models';

const ACCOUNT_MARKERS = {
    confirmed: { icon: 'check', label: 'ADMIN_USER.CONFIRMED' },
    unconfirmed: { icon: 'close', label: 'ADMIN_USER.UNCONFIRMED' },
    noEmail: { icon: 'remove', label: 'ADMIN_USER.LIST.NO_EMAIL' },
};
const PREMIUM_BADGES: Record<AdminPremiumState, { label: string; tone: FdUiStatusBadgeTone }> = {
    premium: { label: 'ADMIN_USER.PREMIUM.BADGES.PREMIUM', tone: 'success' },
    trial: { label: 'ADMIN_USER.PREMIUM.BADGES.TRIAL', tone: 'muted' },
    expired: { label: 'ADMIN_USER.PREMIUM.BADGES.EXPIRED', tone: 'warning' },
    none: { label: 'ADMIN_USER.PREMIUM.BADGES.NONE', tone: 'muted' },
};

type Cell =
    | { key: string }
    | { account: { name: string | null; email: string | null; telegramId: number | null; status: keyof typeof ACCOUNT_MARKERS } }
    | { roles: string[] }
    | { instant: AdminUtcInstant }
    | { premium: AdminPremiumLabel | null };

@Component({
    selector: 'td[fdAdminUsersColumn]',
    imports: [AdminUtcDateTimePipe, FdUiIconComponent, FdUiStatusBadgeComponent, TranslatePipe],
    templateUrl: './admin-users-table-cell.html',
    styleUrl: './admin-users-table-cell.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUsersTableCellComponent {
    public readonly column = input.required<AdminUsersColumnId>({ alias: 'fdAdminUsersColumn' });
    public readonly user = input.required<AdminUser>();
    protected readonly accountMarkers = ACCOUNT_MARKERS;
    protected readonly premiumBadges = PREMIUM_BADGES;

    protected readonly cell = computed((): Cell => {
        const user = this.user();
        switch (this.column()) {
            case 'account': {
                return accountCell(user);
            }
            case 'roles': {
                return { roles: user.roles };
            }
            case 'premium': {
                const access = user.premiumAccess;
                return { premium: access === null || access === undefined ? null : summarizeAdminPremiumAccess(access) };
            }
            case 'lastLogin': {
                return utcCell(user.lastLoginAtUtc);
            }
            case 'lastActive': {
                return utcCell(user.lastActiveAtUtc);
            }
            case 'registered': {
                return utcCell(user.createdOnUtc);
            }
        }
    });
}

function accountCell(user: AdminUser): Cell {
    const email = user.email ?? '';
    return {
        account: {
            name: adminUserFullName(user),
            email: email === '' ? null : email,
            telegramId: user.telegramUserId ?? null,
            status: email === '' ? 'noEmail' : user.isEmailConfirmed ? 'confirmed' : 'unconfirmed',
        },
    };
}

function utcCell(instant: AdminUtcInstant | null | undefined): Cell {
    return instant === null || instant === undefined ? { key: 'ADMIN_USER.ACTIVITY_UNKNOWN' } : { instant };
}
