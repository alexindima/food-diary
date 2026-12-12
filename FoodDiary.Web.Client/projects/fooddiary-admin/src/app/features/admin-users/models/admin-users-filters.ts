import { adminQueryValue } from '../../../shared/period/admin-query';
import type { AdminUserStatusFilter } from './admin-user.models';

export type AdminUsersAdvancedFilters = {
    status: AdminUserStatusFilter;
    role: string;
    emailConfirmed: string;
    lastActiveFrom: string;
    lastActiveTo: string;
    feedbackCandidatesOnly: boolean;
    expiredTrialWithoutSubscriptionOnly: boolean;
};

export type AdminUsersFilterKey = keyof AdminUsersAdvancedFilters;
export type AdminUsersFilterChip = { field: AdminUsersFilterKey; label: string; value?: string };

export const DEFAULT_ADMIN_USERS_FILTERS: AdminUsersAdvancedFilters = {
    status: 'active',
    role: '',
    emailConfirmed: '',
    lastActiveFrom: '',
    lastActiveTo: '',
    feedbackCandidatesOnly: false,
    expiredTrialWithoutSubscriptionOnly: false,
};

export const ADMIN_USERS_STATUS_LABELS: Record<AdminUserStatusFilter, string> = {
    active: 'ADMIN_USER.LIST.ACTIVE',
    inactive: 'ADMIN_USER.LIST.INACTIVE',
    deleted: 'ADMIN_USER.LIST.DELETED',
};

export function adminUserStatus(value: string | null): AdminUserStatusFilter {
    return value === 'deleted' || value === 'inactive' ? value : DEFAULT_ADMIN_USERS_FILTERS.status;
}

export function adminUsersAdvancedQuery(filters: AdminUsersAdvancedFilters): Record<AdminUsersFilterKey, string | null> {
    return {
        status: filters.status,
        role: adminQueryValue(filters.role.trim()),
        emailConfirmed: adminQueryValue(filters.emailConfirmed),
        lastActiveFrom: adminQueryValue(filters.lastActiveFrom),
        lastActiveTo: adminQueryValue(filters.lastActiveTo),
        feedbackCandidatesOnly: filters.feedbackCandidatesOnly ? 'true' : null,
        expiredTrialWithoutSubscriptionOnly: filters.expiredTrialWithoutSubscriptionOnly ? 'true' : null,
    };
}

export function adminUsersFilterChips(filters: AdminUsersAdvancedFilters): AdminUsersFilterChip[] {
    const chips: AdminUsersFilterChip[] = [];
    if (filters.status !== DEFAULT_ADMIN_USERS_FILTERS.status) {
        chips.push({ field: 'status', label: ADMIN_USERS_STATUS_LABELS[filters.status] });
    }
    if (filters.role !== '') {
        chips.push({ field: 'role', label: 'ADMIN_USER.ROLES', value: filters.role });
    }
    if (filters.emailConfirmed !== '') {
        chips.push({
            field: 'emailConfirmed',
            label: filters.emailConfirmed === 'true' ? 'ADMIN_USER.CONFIRMED' : 'ADMIN_USER.UNCONFIRMED',
        });
    }
    if (filters.lastActiveFrom !== '') {
        chips.push({ field: 'lastActiveFrom', label: 'ADMIN_USER.ACTIVE_FROM', value: filters.lastActiveFrom });
    }
    if (filters.lastActiveTo !== '') {
        chips.push({ field: 'lastActiveTo', label: 'ADMIN_USER.ACTIVE_TO', value: filters.lastActiveTo });
    }
    if (filters.feedbackCandidatesOnly) {
        chips.push({ field: 'feedbackCandidatesOnly', label: 'ADMIN_USER.FEEDBACK_CANDIDATES_ONLY' });
    }
    if (filters.expiredTrialWithoutSubscriptionOnly) {
        chips.push({ field: 'expiredTrialWithoutSubscriptionOnly', label: 'ADMIN_USER.EXPIRED_TRIAL_WITHOUT_SUBSCRIPTION_ONLY' });
    }
    return chips;
}
