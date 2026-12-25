import { describe, expect, it } from 'vitest';

import { imageSelection } from '../../../../../shared/models/image-upload.data';
import { calendarDate } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { Gender, UpdateUserDto, type User } from '../../../../../shared/models/user.data';
import {
    buildUserManageSelectOptions,
    buildUserUpdateDto,
    createDietologistFormModel,
    createUserManageFormModel,
    mapUserProfileImage,
    mapUserToForm,
    normalizeOptionalTextInput,
    parseOptionalNumberInput,
} from '../../../lib/user-manage-form.mapper';

const USER: User = {
    id: entityId<'user'>('user-1'),
    email: 'user@example.test',
    hasPassword: true,
    firstName: 'Alex',
    lastName: 'Ivanov',
    birthDate: calendarDate('1990-05-10T12:00:00Z'),
    gender: 'M',
    heightCm: 180,
    activityLevel: 'MODERATE',
    stepGoal: 8000,
    language: 'ru-RU',
    theme: 'default',
    uiStyle: 'default',
    pushNotificationsEnabled: true,
    fastingPushNotificationsEnabled: false,
    socialPushNotificationsEnabled: true,
    fastingCheckInReminderHours: 12,
    fastingCheckInFollowUpReminderHours: 20,
    profileImage: 'https://example.test/avatar.png',
    profileImageAssetId: entityId<'image-asset'>('asset-1'),
    isActive: true,
    isEmailConfirmed: true,
};

const EXPECTED_HEIGHT = 180;

describe('profile birth date calendar contract', () => {
    it.each([
        ['1990-01-02', '1990-01-02'],
        ['1990-01-02T00:00:00Z', '1990-01-02'],
        ['1990-01-02T23:30:00Z', '1990-01-02'],
        ['2000-02-29T00:00:00Z', '2000-02-29'],
        ['2000-12-31T23:30:00Z', '2000-12-31'],
    ])('preserves the day label from %s through an unrelated profile save', (encoded, expected) => {
        const form = { ...createUserManageFormModel(), ...mapUserToForm({ ...USER, birthDate: calendarDate(encoded) }) };

        expect(form.birthDate).toBe(expected);
        expect(buildUserUpdateDto({ ...form, firstName: 'Changed name' }).birthDate?.toISOString()).toBe(`${expected}T00:00:00.000Z`);
    });

    it.each(['not-a-date', '2025-02-29'])('does not put an invalid calendar date %s into the editor', encoded => {
        expect(mapUserToForm({ ...USER, birthDate: calendarDate(encoded) }).birthDate).toBeNull();
        expect(new UpdateUserDto({ birthDate: encoded }).birthDate).toBeUndefined();
    });

    it('preserves a local Date selection and an explicit clear', () => {
        const localSelection = new Date('1990-01-02T23:30:00');
        expect(new UpdateUserDto({ birthDate: localSelection }).birthDate?.toISOString()).toBe('1990-01-02T00:00:00.000Z');
        expect(new UpdateUserDto({ birthDate: null }).birthDate).toBeNull();
        expect(new UpdateUserDto({ birthDate: undefined }).birthDate).toBeUndefined();
    });
});

describe('user manage form mapper', () => {
    it('preserves the selected time zone in the profile update without inventing one for legacy users', () => {
        const form = { ...createUserManageFormModel(), ...mapUserToForm({ ...USER, timeZoneId: 'Asia/Tbilisi' }) };
        expect(buildUserUpdateDto(form).timeZoneId).toBe('Asia/Tbilisi');
        const legacy = { ...createUserManageFormModel(), ...mapUserToForm(USER) };
        expect(legacy.timeZoneId).toBeNull();
        expect(buildUserUpdateDto(legacy).timeZoneId).toBeUndefined();
    });
    it('should create user form with empty defaults', () => {
        const model = createUserManageFormModel();

        expect(model.email).toBe('');
        expect(model.firstName).toBeNull();
        expect(model.lastName).toBeNull();
        expect(model).not.toHaveProperty('profileImage');
    });

    it('should create dietologist form with default shared permissions', () => {
        const model = createDietologistFormModel();

        expect(model.email).toBe('');
        expect(model.shareProfile).toBe(true);
        expect(model.shareMeals).toBe(true);
        expect(model.shareFasting).toBe(true);
    });

    it('should normalize legacy user values into form patch', () => {
        expect(mapUserToForm(USER)).toEqual({
            timeZoneId: null,
            measurementSystem: 'metric',
            email: USER.email,
            firstName: USER.firstName,
            lastName: USER.lastName,
            gender: Gender.Male,
            language: 'ru',
            theme: 'ocean',
            uiStyle: 'classic',
            surfaceStyle: 'normal',
            birthDate: '1990-05-10',
            heightCm: USER.heightCm,
            activityLevel: USER.activityLevel,
            stepGoal: USER.stepGoal,
        });
    });

    it('maps the saved image separately from the editable profile', () => {
        expect(mapUserProfileImage(USER)).toEqual(imageSelection(USER.profileImage, USER.profileImageAssetId));
        expect(mapUserProfileImage({ ...USER, profileImage: '', profileImageAssetId: undefined })).toBeNull();
    });

    it('should drop unsupported optional values', () => {
        expect(
            mapUserToForm({
                ...USER,
                gender: 'unknown',
                language: '',
                theme: 'unsupported',
                uiStyle: 'unsupported',
                surfaceStyle: 'unsupported',
                activityLevel: undefined,
            }),
        ).toMatchObject({
            gender: null,
            language: null,
            theme: null,
            uiStyle: null,
            surfaceStyle: 'normal',
            activityLevel: null,
        });
    });

    it('should build translated select options', () => {
        const options = buildUserManageSelectOptions(key => `translated:${key}`);

        expect(options.genderOptions).toContainEqual({
            label: 'translated:USER_MANAGE.GENDER_OPTIONS.M',
            value: Gender.Male,
        });
        expect(options.activityLevelOptions[0]).toEqual({
            label: 'translated:USER_MANAGE.ACTIVITY_LEVEL_OPTIONS.MINIMAL',
            value: 'MINIMAL',
        });
        expect(options.languageOptions).toEqual([
            { label: 'translated:USER_MANAGE.LANGUAGE_OPTIONS.RU', value: 'ru' },
            { label: 'translated:USER_MANAGE.LANGUAGE_OPTIONS.EN', value: 'en' },
        ]);
    });
});

describe('user manage DOM value mapper', () => {
    it('should normalize optional DOM input values', () => {
        expect(normalizeOptionalTextInput('Alex')).toBe('Alex');
        expect(normalizeOptionalTextInput('')).toBeNull();
        expect(parseOptionalNumberInput(' 180 ')).toBe(EXPECTED_HEIGHT);
        expect(parseOptionalNumberInput('')).toBeNull();
        expect(parseOptionalNumberInput('not-a-number')).toBeNull();
    });

    it('omits both avatar fields from an ordinary profile update', () => {
        const form = { ...createUserManageFormModel(), ...mapUserToForm(USER) };
        const patch = buildUserUpdateDto(form);
        expect(patch.firstName).toBe(USER.firstName);
        expect(patch.lastName).toBe(USER.lastName);
        expect(patch.profileImage).toBeUndefined();
        expect(patch.profileImageAssetId).toBeUndefined();
    });
});
describe('profile patch compatibility', () => {
    it('sends a cleared hydration goal only when the user explicitly resets it', () => {
        const cleared = new UpdateUserDto({ hydrationGoal: null });
        const unchanged = new UpdateUserDto({ firstName: 'Updated' });
        expect(JSON.parse(JSON.stringify(cleared))).toEqual({ hydrationGoal: null });
        expect(JSON.parse(JSON.stringify(unchanged))).toEqual({ firstName: 'Updated' });
    });

    it.each(['   ', '-RU', '_RU'])('treats the historical locale %j as unset when saving the rest of the profile', language => {
        const form = { ...createUserManageFormModel(), ...mapUserToForm({ ...USER, language }) };
        expect(form.language).toBeNull();

        const patch = buildUserUpdateDto({ ...form, firstName: 'Updated name' });
        expect(patch.firstName).toBe('Updated name');
        expect(patch.language).toBeUndefined();
    });

    it('omits whitespace-only language and theme while preserving the submitted name', () => {
        const patch = new UpdateUserDto({ language: ' \t ', theme: '   ', firstName: ' Updated ' });

        expect(JSON.parse(JSON.stringify(patch))).toEqual({ firstName: 'Updated' });
    });

    it('keeps an invalid legacy Date out of an otherwise valid patch', () => {
        const patch = new UpdateUserDto({ birthDate: new Date(Number.NaN), timeZoneId: 'Asia/Tbilisi' });

        expect(JSON.parse(JSON.stringify(patch))).toEqual({ timeZoneId: 'Asia/Tbilisi' });
    });

    it('keeps an existing URL-only avatar when the profile name changes', () => {
        const avatar = 'https://example.test/legacy-avatar.png';
        const user = { ...USER, profileImage: avatar, profileImageAssetId: undefined };
        const form = { ...createUserManageFormModel(), ...mapUserToForm(user) };
        expect(mapUserProfileImage(user)).toEqual(imageSelection(avatar, null));

        const patch = buildUserUpdateDto({ ...form, firstName: 'Updated name' });
        expect(patch.firstName).toBe('Updated name');
        expect(patch.profileImage).toBeUndefined();
        expect(patch.profileImageAssetId).toBeUndefined();
    });

    it.each([
        { input: ' https://example.test/legacy-avatar.png ', expected: { profileImage: 'https://example.test/legacy-avatar.png' } },
        { input: ' \t ', expected: { profileImage: null, profileImageAssetId: null } },
    ])('normalizes a legacy scalar avatar selection $input', ({ input, expected }) => {
        const patch = new UpdateUserDto({ profileImage: input });

        expect(JSON.parse(JSON.stringify(patch))).toEqual(expected);
    });
});

describe('profile activity selection', () => {
    it('leaves an unset activity out of an unrelated update but accepts an explicit moderate choice', () => {
        const form = { ...createUserManageFormModel(), ...mapUserToForm({ ...USER, activityLevel: undefined }) };
        expect(form.activityLevel).toBeNull();
        expect(buildUserUpdateDto({ ...form, firstName: 'Changed' }).activityLevel).toBeUndefined();
        expect(buildUserUpdateDto({ ...form, activityLevel: 'MODERATE' }).activityLevel).toBe('Moderate');
    });
});
