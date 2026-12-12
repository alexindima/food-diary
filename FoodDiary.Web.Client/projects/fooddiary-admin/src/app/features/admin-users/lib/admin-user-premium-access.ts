import type { AdminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import type { AdminUserPremiumAccess } from '../models/admin-user.models';

export type AdminPremiumState = 'premium' | 'trial' | 'expired' | 'none';
export type AdminPremiumLabel = { state: AdminPremiumState; key: string; date?: AdminUtcInstant };

export function summarizeAdminPremiumAccess(access: AdminUserPremiumAccess): AdminPremiumLabel {
    if (access.hasSubscriptionAccess) {
        return access.subscriptionPeriodEndsAtUtc === null
            ? { state: 'premium', key: 'ADMIN_USER.PREMIUM.SUBSCRIPTION' }
            : { state: 'premium', key: 'ADMIN_USER.PREMIUM.SUBSCRIPTION_UNTIL', date: access.subscriptionPeriodEndsAtUtc };
    }
    if (access.hasManualAccess && access.manualGrantEndsAtUtc !== null) {
        return { state: 'premium', key: 'ADMIN_USER.PREMIUM.MANUAL_UNTIL', date: access.manualGrantEndsAtUtc };
    }
    if (access.hasRoleAccess) {
        return access.roleEndsAtUtc === null
            ? { state: 'premium', key: 'ADMIN_USER.PREMIUM.ROLE_PERMANENT' }
            : { state: 'premium', key: 'ADMIN_USER.PREMIUM.ROLE_UNTIL', date: access.roleEndsAtUtc };
    }
    return summarizeAdminTrial(access);
}

function summarizeAdminTrial(access: AdminUserPremiumAccess): AdminPremiumLabel {
    if (access.hasTrialAccess) {
        return access.trialEndsAtUtc === null
            ? { state: 'trial', key: 'ADMIN_USER.PREMIUM.TRIAL_ACTIVE' }
            : { state: 'trial', key: 'ADMIN_USER.PREMIUM.TRIAL_UNTIL', date: access.trialEndsAtUtc };
    }
    if (access.hasTrialEnded) {
        return access.trialEndsAtUtc === null
            ? { state: 'expired', key: 'ADMIN_USER.PREMIUM.TRIAL_ENDED' }
            : { state: 'expired', key: 'ADMIN_USER.PREMIUM.TRIAL_ENDED_ON', date: access.trialEndsAtUtc };
    }
    return { state: 'none', key: 'ADMIN_USER.PREMIUM.NO_ACCESS' };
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
