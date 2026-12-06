import type { AdminUser, AdminUserPremiumAccess } from '../models/admin-user.models';
import { adminTrialStatus } from './admin-user-premium-access';

export type DetailField = {
    label: string;
    value: string;
    translateValue?: true;
};

export type DetailSection = {
    title: string;
    fields: DetailField[];
};

// eslint-disable-next-line max-lines-per-function -- Static account field metadata is kept together for review.
export function buildAdminUserSections(currentUser: AdminUser, locale: string): DetailSection[] {
    const sections: DetailSection[] = [
        {
            title: 'ADMIN_USER.DETAIL.ACCOUNT_TITLE',
            fields: [
                { label: 'ADMIN_USER.DETAIL.USER_ID', value: currentUser.id },
                { label: 'AUTH.LOGIN.EMAIL', value: text(currentUser.email) },
                { label: 'ADMIN_USER.LIST.USERNAME', value: text(currentUser.username) },
                { label: 'ADMIN_USER.LIST.ROLES', value: text(currentUser.roles.join(', ')) },
                { label: 'ADMIN_USER.DETAIL.ACTIVE', ...booleanField(currentUser.isActive) },
                { label: 'ADMIN_USER.CONFIRMED', ...booleanField(currentUser.isEmailConfirmed) },
                { label: 'ADMIN_USER.DETAIL.HAS_PASSWORD', ...booleanField(currentUser.hasPassword) },
                { label: 'ADMIN_USER.PASSWORD_CHANGE_REQUIRED', ...booleanField(currentUser.mustChangePassword) },
                { label: 'ADMIN_USER.DETAIL.TELEGRAM_ID', value: number(currentUser.telegramUserId) },
            ],
        },
        {
            title: 'ADMIN_USER.DETAIL.PROFILE_TITLE',
            fields: [
                { label: 'ADMIN_USER.FORM.FIRST_NAME', value: text(currentUser.firstName) },
                { label: 'ADMIN_USER.FORM.LAST_NAME', value: text(currentUser.lastName) },
                { label: 'ADMIN_USER.DETAIL.BIRTH_DATE', value: date(currentUser.birthDate, locale) },
                { label: 'ADMIN_USER.DETAIL.GENDER', value: text(currentUser.gender) },
                { label: 'ADMIN_USER.DETAIL.HEIGHT', value: number(currentUser.heightCm) },
                { label: 'ADMIN_USER.DETAIL.LATEST_WEIGHT', value: number(currentUser.latestWeightKg) },
                { label: 'ADMIN_USER.DETAIL.WEIGHT_RECORDED', value: date(currentUser.latestWeightDate, locale) },
                { label: 'ADMIN_USER.DETAIL.LEGACY_WEIGHT', value: number(currentUser.weightKg) },
                { label: 'ADMIN_USER.DETAIL.DESIRED_WEIGHT', value: number(currentUser.desiredWeightKg) },
                { label: 'ADMIN_USER.DETAIL.DESIRED_WAIST', value: number(currentUser.desiredWaistCm) },
                { label: 'ADMIN_USER.DETAIL.ACTIVITY_LEVEL', value: text(currentUser.activityLevel) },
            ],
        },
        {
            title: 'ADMIN_USER.DETAIL.GOALS_TITLE',
            fields: [
                { label: 'ADMIN_USER.DETAIL.DAILY_CALORIES', value: number(currentUser.dailyCalorieTarget) },
                { label: 'ADMIN_USER.DETAIL.PROTEIN_TARGET', value: number(currentUser.proteinTarget) },
                { label: 'ADMIN_USER.DETAIL.FAT_TARGET', value: number(currentUser.fatTarget) },
                { label: 'ADMIN_USER.DETAIL.CARB_TARGET', value: number(currentUser.carbTarget) },
                { label: 'ADMIN_USER.DETAIL.FIBER_TARGET', value: number(currentUser.fiberTarget) },
                { label: 'ADMIN_USER.DETAIL.WATER_GOAL', value: number(currentUser.waterGoal) },
                { label: 'ADMIN_USER.DETAIL.HYDRATION_GOAL', value: number(currentUser.hydrationGoal) },
                { label: 'ADMIN_USER.DETAIL.STEP_GOAL', value: number(currentUser.stepGoal) },
                { label: 'ADMIN_USER.DETAIL.CALORIE_CYCLING', ...booleanField(currentUser.calorieCyclingEnabled) },
            ],
        },
        {
            title: 'ADMIN_USER.DETAIL.CALORIE_CYCLING',
            fields: [
                { label: 'ADMIN_USER.DETAIL.MONDAY', value: number(currentUser.mondayCalories) },
                { label: 'ADMIN_USER.DETAIL.TUESDAY', value: number(currentUser.tuesdayCalories) },
                { label: 'ADMIN_USER.DETAIL.WEDNESDAY', value: number(currentUser.wednesdayCalories) },
                { label: 'ADMIN_USER.DETAIL.THURSDAY', value: number(currentUser.thursdayCalories) },
                { label: 'ADMIN_USER.DETAIL.FRIDAY', value: number(currentUser.fridayCalories) },
                { label: 'ADMIN_USER.DETAIL.SATURDAY', value: number(currentUser.saturdayCalories) },
                { label: 'ADMIN_USER.DETAIL.SUNDAY', value: number(currentUser.sundayCalories) },
            ],
        },
        {
            title: 'ADMIN_USER.DETAIL.SETTINGS_TITLE',
            fields: [
                { label: 'ADMIN_USER.FORM.LANGUAGE', value: text(currentUser.language) },
                { label: 'ADMIN_USER.DETAIL.THEME', value: text(currentUser.theme) },
                { label: 'ADMIN_USER.DETAIL.UI_STYLE', value: text(currentUser.uiStyle) },
                { label: 'ADMIN_USER.DETAIL.PUSH_NOTIFICATIONS', ...booleanField(currentUser.pushNotificationsEnabled) },
                { label: 'ADMIN_USER.DETAIL.FASTING_NOTIFICATIONS', ...booleanField(currentUser.fastingPushNotificationsEnabled) },
                { label: 'ADMIN_USER.DETAIL.SOCIAL_NOTIFICATIONS', ...booleanField(currentUser.socialPushNotificationsEnabled) },
                { label: 'ADMIN_USER.DETAIL.FASTING_REMINDER', value: number(currentUser.fastingCheckInReminderHours) },
                { label: 'ADMIN_USER.DETAIL.FASTING_FOLLOWUP', value: number(currentUser.fastingCheckInFollowUpReminderHours) },
                { label: 'ADMIN_USER.DETAIL.DASHBOARD_LAYOUT', value: text(currentUser.dashboardLayoutJson) },
            ],
        },
        {
            title: 'ADMIN_USER.DETAIL.AI_TITLE',
            fields: [
                { label: 'ADMIN_USER.DETAIL.INPUT_TOKEN_LIMIT', value: number(currentUser.aiInputTokenLimit) },
                { label: 'ADMIN_USER.DETAIL.OUTPUT_TOKEN_LIMIT', value: number(currentUser.aiOutputTokenLimit) },
                { label: 'ADMIN_USER.DETAIL.CONSENT_ACCEPTED', value: dateTime(currentUser.aiConsentAcceptedAt, locale) },
            ],
        },
        {
            title: 'ADMIN_USER.DETAIL.AUDIT_TITLE',
            fields: [
                { label: 'ADMIN_USER.DETAIL.CREATED', value: dateTime(currentUser.createdOnUtc, locale) },
                { label: 'ADMIN_USER.DETAIL.DELETED', value: dateTime(currentUser.deletedAt, locale) },
                {
                    label: 'ADMIN_USER.LAST_ACTIVE',
                    ...(currentUser.lastActiveAtUtc !== null && currentUser.lastActiveAtUtc !== undefined
                        ? { value: dateTime(currentUser.lastActiveAtUtc, locale) }
                        : { value: 'ADMIN_USER.ACTIVITY_UNKNOWN', translateValue: true }),
                },
                { label: 'ADMIN_USER.DETAIL.PROFILE_IMAGE_ASSET', value: text(currentUser.profileImageAssetId) },
            ],
        },
    ];
    const access = currentUser.premiumAccess;
    if (access !== null && access !== undefined) {
        sections.splice(1, 0, premiumSection(access, locale));
    }
    const activity = currentUser.diaryActivity;
    if (activity !== null && activity !== undefined) {
        const lastAdded = activity.lastMealAddedAtUtc;
        sections.push({
            title: 'ADMIN_USER.DIARY_ACTIVITY.TITLE',
            fields: [
                { label: 'ADMIN_USER.DIARY_ACTIVITY.MEAL_COUNT', value: String(activity.mealCount) },
                { label: 'ADMIN_USER.DIARY_ACTIVITY.ACTIVE_DAY_COUNT', value: String(activity.activeDayCount) },
                lastAdded === null
                    ? {
                          label: 'ADMIN_USER.DIARY_ACTIVITY.LAST_ADDED',
                          value: 'ADMIN_USER.DIARY_ACTIVITY.NEVER_ADDED',
                          translateValue: true,
                      }
                    : { label: 'ADMIN_USER.DIARY_ACTIVITY.LAST_ADDED', value: dateTime(lastAdded, locale) },
            ],
        });
    }
    return sections;
}

function premiumSection(access: AdminUserPremiumAccess, locale: string): DetailSection {
    const fields: DetailField[] = [];
    if (access.hasSubscriptionAccess) {
        fields.push({
            label: 'ADMIN_USER.PREMIUM.SUBSCRIPTION_PERIOD_END',
            value: dateTime(access.subscriptionPeriodEndsAtUtc, locale),
        });
    }
    if (access.hasManualAccess) {
        fields.push({ label: 'ADMIN_USER.PREMIUM.MANUAL_END', value: dateTime(access.manualGrantEndsAtUtc, locale) });
    }
    if (access.hasRoleAccess) {
        fields.push({
            label: 'ADMIN_USER.PREMIUM.ROLE',
            ...(access.roleEndsAtUtc === null
                ? { value: 'ADMIN_USER.PREMIUM.PERMANENT', translateValue: true }
                : { value: dateTime(access.roleEndsAtUtc, locale) }),
        });
    }
    if (fields.length === 0 && !access.hasTrialAccess) {
        fields.push({ label: 'ADMIN_USER.PREMIUM.ACCESS', value: 'ADMIN_USER.PREMIUM.NO_ACCESS', translateValue: true });
    }
    fields.push({ label: 'ADMIN_USER.PREMIUM.TRIAL', value: adminTrialStatus(access), translateValue: true });
    if (access.trialStartedAtUtc !== null) {
        fields.push({ label: 'ADMIN_USER.PREMIUM.TRIAL_START', value: dateTime(access.trialStartedAtUtc, locale) });
    }
    if (access.trialEndsAtUtc !== null) {
        fields.push({ label: 'ADMIN_USER.PREMIUM.TRIAL_END', value: dateTime(access.trialEndsAtUtc, locale) });
    }
    return { title: 'ADMIN_USER.PREMIUM.TITLE', fields };
}

function text(value: string | null | undefined): string {
    return value !== null && value !== undefined && value.trim().length > 0 ? value : '-';
}

function number(value: number | null | undefined): string {
    return value !== null && value !== undefined ? String(value) : '-';
}

function booleanField(value: boolean | null | undefined): Pick<DetailField, 'value' | 'translateValue'> {
    return { value: value === true ? 'ADMIN_USER.YES' : 'ADMIN_USER.NO', translateValue: true };
}

function date(value: string | null | undefined, locale: string): string {
    return value !== null && value !== undefined ? new Date(value).toLocaleDateString(locale, { timeZone: 'UTC' }) : '-';
}

function dateTime(value: string | null | undefined, locale: string): string {
    return value !== null && value !== undefined ? new Date(value).toLocaleString(locale, { timeZone: 'UTC' }) : '-';
}
