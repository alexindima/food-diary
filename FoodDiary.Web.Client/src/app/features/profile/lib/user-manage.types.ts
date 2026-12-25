import type { DietologistPermissions } from '../../../shared/models/dietologist.data';
import type { ActivityLevelOption, Gender, MeasurementSystem, UiStyleOption } from '../../../shared/models/user.data';
import type { WebPushSubscriptionItem } from '../../../shared/notifications/notification.service';
import type { AppSurfaceStyleName, AppThemeName } from '../../../theme/app-theme.config';
import type { ProfileGoalValues } from './profile-goals.mapper';

export type UserFormValues = ProfileGoalValues & {
    measurementSystem: MeasurementSystem;
    timeZoneId: string | null;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    birthDate: string | null;
    gender: Gender | null;
    language: string | null;
    theme: AppThemeName | null;
    uiStyle: UiStyleOption | null;
    surfaceStyle: AppSurfaceStyleName;
    heightCm: number | null;
    activityLevel: ActivityLevelOption | null;
    stepGoal: number | null;
};

export type UserManageAccountFormPatch = Partial<
    Pick<
        UserFormValues,
        | 'firstName'
        | 'lastName'
        | 'birthDate'
        | 'gender'
        | 'language'
        | 'theme'
        | 'uiStyle'
        | 'surfaceStyle'
        | 'timeZoneId'
        | 'measurementSystem'
    >
>;

export type UserManageBodyFormPatch = Partial<Pick<UserFormValues, 'heightCm' | 'activityLevel' | keyof ProfileGoalValues>>;

export type DietologistFormValues = {
    email: string;
    shareProfile: boolean;
    shareMeals: boolean;
    shareStatistics: boolean;
    shareWeight: boolean;
    shareWaist: boolean;
    shareGoals: boolean;
    shareHydration: boolean;
    shareFasting: boolean;
};

export type DietologistPermissionControlName = Exclude<keyof DietologistFormValues, 'email'>;

export type DietologistPermissionChange = {
    controlName: keyof DietologistPermissions;
    value: boolean;
};

export type ConnectedDeviceViewModel = {
    subscription: WebPushSubscriptionItem;
    label: string;
    meta: string;
    isCurrent: boolean;
};

export type ConnectedDevicesSectionState = 'loading' | 'content' | 'empty';
