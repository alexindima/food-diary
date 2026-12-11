import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import type { AdminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { type AdminPremiumLabel, summarizeAdminPremiumAccess } from '../lib/admin-user-premium-access';
import type { AdminUser } from '../models/admin-user.models';
import type { AdminUsersColumnId } from '../models/admin-users-table.models';

type Cell =
    | { text: string }
    | { key: string; params?: { id: number } }
    | { email: string; confirmed: boolean }
    | { instant: AdminUtcInstant }
    | { premium: AdminPremiumLabel };

@Component({
    selector: 'td[fdAdminUsersColumn]',
    imports: [AdminUtcDateTimePipe, FdUiIconComponent, TranslatePipe],
    templateUrl: './admin-users-table-cell.html',
    styleUrl: './admin-users-table-cell.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUsersTableCellComponent {
    public readonly column = input.required<AdminUsersColumnId>({ alias: 'fdAdminUsersColumn' });
    public readonly user = input.required<AdminUser>();

    protected readonly cell = computed((): Cell => {
        const user = this.user();
        switch (this.column()) {
            case 'account': {
                return accountCell(user);
            }
            case 'username': {
                return textCell(user.username);
            }
            case 'roles': {
                return textCell(user.roles.join(', '));
            }
            case 'premium': {
                return premiumCell(user.premiumAccess);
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

function premiumCell(access: AdminUser['premiumAccess']): Cell {
    return access === null || access === undefined ? { text: '—' } : { premium: summarizeAdminPremiumAccess(access) };
}

function accountCell(user: AdminUser): Cell {
    const email = user.email ?? '';
    if (email.length > 0) {
        return { email, confirmed: user.isEmailConfirmed };
    }
    const telegramId = user.telegramUserId ?? 0;
    if (telegramId !== 0) {
        return { key: 'ADMIN_USER.TELEGRAM_ACCOUNT', params: { id: telegramId } };
    }
    return { text: '—' };
}

function textCell(value: string | null | undefined): Cell {
    const text = value ?? '';
    return { text: text.length > 0 ? text : '-' };
}

function utcCell(instant: AdminUtcInstant | null | undefined): Cell {
    return instant === null || instant === undefined ? { key: 'ADMIN_USER.ACTIVITY_UNKNOWN' } : { instant };
}
