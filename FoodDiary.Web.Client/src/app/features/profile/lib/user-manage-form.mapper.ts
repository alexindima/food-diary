import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import { parseCalendarDateUtc } from '../../../shared/lib/local-date.utils';
import type { ImageSelection } from '../../../shared/models/image-upload.data';
import { imageSelection } from '../../../shared/models/image-upload.data';
import { type ActivityLevelOption, Gender, UpdateUserDto, type User } from '../../../shared/models/user.data';
import {
    type AppThemeName,
    type AppUiStyleName,
    DEFAULT_APP_SURFACE_STYLE,
    isAppSurfaceStyleName,
    isAppThemeName,
    isAppUiStyleName,
} from '../../../theme/app-theme.config';
import { profileGoals } from './profile-goals.mapper';
import { ACTIVITY_LEVEL_OPTIONS, DEFAULT_DIETOLOGIST_PERMISSIONS, LANGUAGE_CODES } from './user-manage.config';
import type { DietologistFormValues, UserFormValues } from './user-manage.types';

export type UserManageSelectOptions = {
    genderOptions: Array<FdUiSelectOption<Gender | null>>;
    activityLevelOptions: Array<FdUiSelectOption<ActivityLevelOption | null>>;
    languageOptions: Array<FdUiSelectOption<string | null>>;
};

export function createUserManageFormModel(): UserFormValues {
    return {
        ...profileGoals(null),
        timeZoneId: null,
        measurementSystem: 'metric',
        email: '',
        firstName: null,
        lastName: null,
        birthDate: null,
        gender: null,
        language: null,
        theme: null,
        uiStyle: null,
        surfaceStyle: DEFAULT_APP_SURFACE_STYLE,
        heightCm: null,
        activityLevel: null,
        stepGoal: null,
    };
}

export function createDietologistFormModel(): DietologistFormValues {
    return {
        email: '',
        ...DEFAULT_DIETOLOGIST_PERMISSIONS,
    };
}

export function buildUserManageSelectOptions(translate: (key: string) => string): UserManageSelectOptions {
    return {
        genderOptions: Object.values(Gender).map(gender => ({
            label: translate(`USER_MANAGE.GENDER_OPTIONS.${gender}`),
            value: gender,
        })),
        activityLevelOptions: ACTIVITY_LEVEL_OPTIONS.map(level => ({
            label: translate(`USER_MANAGE.ACTIVITY_LEVEL_OPTIONS.${level}`),
            value: level,
        })),
        languageOptions: LANGUAGE_CODES.map(code => ({
            label: translate(`USER_MANAGE.LANGUAGE_OPTIONS.${code.toUpperCase()}`),
            value: code,
        })),
    };
}

export function mapUserToForm(user: User): Partial<UserFormValues> {
    return {
        timeZoneId: user.timeZoneId ?? null,
        measurementSystem: user.measurementSystem ?? 'metric',
        email: user.email,
        firstName: toNullable(user.firstName),
        lastName: toNullable(user.lastName),
        gender: normalizeGender(user.gender),
        language: normalizeLanguage(user.language),
        theme: normalizeTheme(user.theme),
        uiStyle: normalizeUiStyle(user.uiStyle),
        surfaceStyle: isAppSurfaceStyleName(user.surfaceStyle) ? user.surfaceStyle : DEFAULT_APP_SURFACE_STYLE,
        birthDate: mapUserBirthDate(user.birthDate),
        heightCm: toNullable(user.heightCm),
        activityLevel: user.activityLevel ?? null,
        stepGoal: toNullable(user.stepGoal),
    };
}

const profileFields = ['firstName', 'lastName', 'birthDate', 'gender', 'language', 'timeZoneId', 'measurementSystem'] as const;
export const autosaveFields = [...profileFields, 'theme', 'uiStyle', 'surfaceStyle'] as const;
export type AutosaveField = (typeof autosaveFields)[number];

export function isAppearanceField(field: AutosaveField): field is 'theme' | 'uiStyle' | 'surfaceStyle' {
    return field === 'theme' || field === 'uiStyle' || field === 'surfaceStyle';
}

export function buildUserUpdateDto(formData: Partial<UserFormValues>, baseline?: UserFormValues): UpdateUserDto {
    // Appearance has its own partial update endpoint, including during a metrics save.
    const dto = new UpdateUserDto({ ...formData, theme: undefined, uiStyle: undefined });
    if (baseline !== undefined) {
        for (const field of profileFields) {
            if (formData[field] === baseline[field]) {
                dto[field] = undefined;
            }
        }
    }
    return dto;
}

export function normalizeOptionalTextInput(value: string): string | null {
    return value.length > 0 ? value : null;
}

export function parseOptionalNumberInput(value: string): number | null {
    if (value.trim().length === 0) {
        return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function normalizeLanguage(value: string | null | undefined): string | null {
    if (value === null || value === undefined || value.length === 0) {
        return null;
    }

    const normalized = value.trim().toLowerCase();
    if (normalized.length === 0) {
        return null;
    }

    const [code = ''] = normalized.split(/[_-]/);
    return code.length > 0 ? code : null;
}

function normalizeGender(value: string | null | undefined): Gender | null {
    if (value === null || value === undefined || value.length === 0) {
        return null;
    }

    const normalized = value.trim().toLowerCase();
    const genderMap: Record<string, Gender> = {
        m: Gender.Male,
        male: Gender.Male,
        f: Gender.Female,
        female: Gender.Female,
        o: Gender.Other,
        other: Gender.Other,
    };

    return genderMap[normalized] ?? null;
}

function normalizeTheme(value: string | null | undefined): AppThemeName | null {
    if (value === null || value === undefined || value.length === 0) {
        return null;
    }

    const normalized = value.trim().toLowerCase();
    const legacyThemeMap: Record<string, AppThemeName> = {
        default: 'ocean',
    };
    const resolved = legacyThemeMap[normalized] ?? normalized;

    return isAppThemeName(resolved) ? resolved : null;
}

function normalizeUiStyle(value: string | null | undefined): AppUiStyleName | null {
    if (value === null || value === undefined || value.length === 0) {
        return null;
    }

    const normalized = value.trim().toLowerCase();
    const legacyUiStyleMap: Record<string, AppUiStyleName> = {
        default: 'classic',
    };
    const resolved = legacyUiStyleMap[normalized] ?? normalized;

    return isAppUiStyleName(resolved) ? resolved : null;
}

function mapUserBirthDate(value: string | null | undefined): string | null {
    return parseCalendarDateUtc(value)?.toISOString().split('T')[0] ?? null;
}

export function mapUserProfileImage(user: User): ImageSelection | null {
    const profileImage = user.profileImage ?? '';
    return profileImage.length > 0 ? imageSelection(profileImage, toNullable(user.profileImageAssetId)) : null;
}

function toNullable<T>(value: T | null | undefined): T | null {
    return value ?? null;
}
