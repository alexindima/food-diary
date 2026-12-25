import type { DietologistPermissions } from '../../../shared/models/dietologist.data';
import type { ActivityLevelOption } from '../../../shared/models/user.data';

export type DietologistPermissionOption = {
    controlName: keyof DietologistPermissions;
    labelKey: string;
    icon: string;
    tone: 'primary' | 'teal' | 'orange' | 'purple';
};

export const DEFAULT_FASTING_CHECK_IN_REMINDER_HOURS = 12;
export const DEFAULT_FASTING_CHECK_IN_FOLLOW_UP_REMINDER_HOURS = 20;
export const MAX_FASTING_REMINDER_HOURS = 168;
export const TEST_NOTIFICATION_DELAY_SECONDS = 20;

export const ACTIVITY_LEVEL_OPTIONS: ActivityLevelOption[] = ['MINIMAL', 'LIGHT', 'MODERATE', 'HIGH', 'EXTREME'];
export const LANGUAGE_CODES = ['ru', 'en'];

export const DEFAULT_DIETOLOGIST_PERMISSIONS: DietologistPermissions = {
    shareProfile: true,
    shareMeals: true,
    shareStatistics: true,
    shareWeight: true,
    shareWaist: true,
    shareGoals: true,
    shareHydration: true,
    shareFasting: true,
};

export const DIETOLOGIST_PERMISSION_OPTIONS: DietologistPermissionOption[] = [
    { controlName: 'shareProfile', labelKey: 'USER_MANAGE.DIETOLOGIST_PERMISSION_PROFILE', icon: 'person', tone: 'primary' },
    { controlName: 'shareMeals', labelKey: 'USER_MANAGE.DIETOLOGIST_PERMISSION_MEALS', icon: 'restaurant', tone: 'teal' },
    { controlName: 'shareStatistics', labelKey: 'USER_MANAGE.DIETOLOGIST_PERMISSION_STATISTICS', icon: 'bar_chart', tone: 'orange' },
    { controlName: 'shareWeight', labelKey: 'USER_MANAGE.DIETOLOGIST_PERMISSION_WEIGHT', icon: 'monitor_weight', tone: 'primary' },
    { controlName: 'shareWaist', labelKey: 'USER_MANAGE.DIETOLOGIST_PERMISSION_WAIST', icon: 'straighten', tone: 'purple' },
    { controlName: 'shareGoals', labelKey: 'USER_MANAGE.DIETOLOGIST_PERMISSION_GOALS', icon: 'track_changes', tone: 'primary' },
    { controlName: 'shareHydration', labelKey: 'USER_MANAGE.DIETOLOGIST_PERMISSION_HYDRATION', icon: 'water_drop', tone: 'primary' },
    { controlName: 'shareFasting', labelKey: 'USER_MANAGE.DIETOLOGIST_PERMISSION_FASTING', icon: 'bedtime', tone: 'purple' },
];
