import type { AdminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import type { AdminUserPremiumAccess } from '../models/admin-user.models';

export type AdminPremiumLabel = { key: string; date?: AdminUtcInstant };

export function summarizeAdminPremiumAccess(access: AdminUserPremiumAccess): AdminPremiumLabel {
    if (access.hasSubscriptionAccess) {
        return access.subscriptionPeriodEndsAtUtc === null
            ? { key: 'ADMIN_USER.PREMIUM.SUBSCRIPTION' }
            : { key: 'ADMIN_USER.PREMIUM.SUBSCRIPTION_UNTIL', date: access.subscriptionPeriodEndsAtUtc };
    }
    if (access.hasManualAccess && access.manualGrantEndsAtUtc !== null) {
        return { key: 'ADMIN_USER.PREMIUM.MANUAL_UNTIL', date: access.manualGrantEndsAtUtc };
    }
    if (access.hasRoleAccess) {
        return access.roleEndsAtUtc === null
            ? { key: 'ADMIN_USER.PREMIUM.ROLE_PERMANENT' }
            : { key: 'ADMIN_USER.PREMIUM.ROLE_UNTIL', date: access.roleEndsAtUtc };
    }
    return summarizeAdminTrial(access);
}

function summarizeAdminTrial(access: AdminUserPremiumAccess): AdminPremiumLabel {
    if (access.hasTrialAccess && access.trialEndsAtUtc !== null) {
        return { key: 'ADMIN_USER.PREMIUM.TRIAL_UNTIL', date: access.trialEndsAtUtc };
    }
    if (access.hasTrialEnded && access.trialEndsAtUtc !== null) {
        return { key: 'ADMIN_USER.PREMIUM.TRIAL_ENDED_ON', date: access.trialEndsAtUtc };
    }
    return { key: 'ADMIN_USER.PREMIUM.NO_ACCESS' };
}

export function adminTrialStatus(access: AdminUserPremiumAccess): string {
    if (access.hasTrialAccess) {
        return 'ADMIN_USER.PREMIUM.TRIAL_ACTIVE';
    }
    if (access.hasTrialEnded) {
        return 'ADMIN_USER.PREMIUM.TRIAL_ENDED';
    }
    return access.trialStartedAtUtc === null ? 'ADMIN_USER.PREMIUM.TRIAL_NOT_STARTED' : 'ADMIN_USER.PREMIUM.TRIAL_INACTIVE';
}
