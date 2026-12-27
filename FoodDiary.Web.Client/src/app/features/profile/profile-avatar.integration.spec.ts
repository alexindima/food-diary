import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ChangeDetectionStrategy, Component, type EnvironmentProviders, type Provider, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { provideFdUiDialogNavigation } from 'fd-ui-kit';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastHostComponent } from 'fd-ui-kit/toast/fd-ui-toast-host';
import { defer, firstValueFrom, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, type Mock, type MockInstance, onTestFinished, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { requiredItem } from '../../../testing/required-item';
import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { FEATURE_ACTION_PROVIDERS } from '../../composition/feature-action.providers';
import { AuthService } from '../../services/auth.service';
import { FrontendObservabilityService } from '../../services/frontend-observability.service';
import { UnsavedChangesService } from '../../services/unsaved-changes.service';
import { ProfileMeasurementsService } from '../../shared/api/profile-measurements.service';
import type { DietologistRelationshipHttpResponse } from '../../shared/api/sdk/generated/model/dietologist-relationship-http-response';
import { type UserProfileOverview, UserService } from '../../shared/api/user.service';
import { FacebookAuthorizationService } from '../../shared/auth/facebook-authorization.service';
import { GoogleIdentityService } from '../../shared/auth/google-identity.service';
import { PasskeyBrowserService } from '../../shared/auth/passkey-browser.service';
import { TelegramBackupEmailFlowService } from '../../shared/auth/telegram-backup-email-flow.service';
import { TelegramUnlinkFlowService } from '../../shared/auth/telegram-unlink-flow.service';
import { TelegramWebAppService } from '../../shared/auth/telegram-web-app.service';
import { LocalizationService } from '../../shared/i18n/localization.service';
import { ImageUploadFacade } from '../../shared/lib/image-upload.facade';
import { UserFacade } from '../../shared/lib/user.facade';
import { imageSelection } from '../../shared/models/image-upload.data';
import { calendarDate } from '../../shared/models/semantics/date-value';
import { entityId } from '../../shared/models/semantics/entity-id';
import { Gender, type User } from '../../shared/models/user.data';
import { BrowserNotificationCapabilityService } from '../../shared/notifications/browser-notification-capability.service';
import { type NotificationPreferences, NotificationService } from '../../shared/notifications/notification.service';
import { PushNotificationService } from '../../shared/notifications/push-notification.service';
import { BrowserStorageService } from '../../shared/platform/browser-storage.service';
import { ViewportService } from '../../shared/platform/viewport.service';
import { PrivacyConsentFacade } from '../../shared/privacy/privacy-consent.facade';
import { ThemeService } from '../../shared/theme/theme.service';
import type { AppSurfaceStyleName, AppThemeName, AppUiStyleName } from '../../theme/app-theme.config';
import { DIETOLOGIST_RELATIONSHIP_ACTIONS } from '../dietologist/contracts/relationship-actions';
import { DEFAULT_DIETOLOGIST_PERMISSIONS } from './lib/user-manage.config';
import profileRoutes from './profile.routes';

const PROFILE_URL = '/profile';
const OTHER_URL = '/other';
const SAVED_AVATAR_URL = 'https://images.example.test/saved-avatar.png';
const NEW_AVATAR_URL = 'https://images.example.test/new-avatar.png';
const AVATAR_PREVIEW_URL = 'blob:avatar-preview';
const SAVED_AVATAR_ASSET = entityId<'image-asset'>('saved-avatar-asset');
const NEW_AVATAR_ASSET = entityId<'image-asset'>('new-avatar-asset');
const SYSTEM_PREFERENCE = 'fd_measurement_system';
const WEIGHT_KG = 70;
const WAIST_CM = 80;
const EXPECTED_WEIGHT_LB = 154.32;
const EXPECTED_WAIST_IN = 31.5;
const CROP_SURFACE_WIDTH = 400;
const CROP_SURFACE_HEIGHT = 300;
const PROFILE_ZONE = 'UTC';
const REPLACEMENT_ZONE = 'America/New_York';
const profileRoleChecks = { isAdmin: (): boolean => false, isPremium: (): boolean => false };
const INITIAL_PREFERENCES: NotificationPreferences = {
    pushNotificationsEnabled: false,
    fastingPushNotificationsEnabled: true,
    socialPushNotificationsEnabled: true,
    fastingCheckInReminderHours: 12,
    fastingCheckInFollowUpReminderHours: 20,
    mealReminderEnabled: false,
    mealReminderMinuteOfDay: 1200,
    weightReminderEnabled: false,
    weightReminderMinuteOfDay: 540,
    weightReminderIsoDayOfWeek: 7,
};

@Component({ template: '<h1>Another page</h1>', changeDetection: ChangeDetectionStrategy.OnPush })
class OtherPageComponent {}

type ProfileFixture = {
    router: RouterTestingHarness;
    readAccount: Mock<UserService['getOverview']>;
    update: Mock<UserService['update']>;
    updateAppearance: Mock<UserService['updateAppearance']>;
    upload: Mock<ImageUploadFacade['upload']>;
    deleteAsset: Mock<ImageUploadFacade['deleteAsset']>;
    savedPreferences: Map<string, string>;
    applyLanguage: Mock<LocalizationService['applyLanguagePreferenceAsync']>;
    applyAppearance: Mock<ThemeService['syncWithUserPreferences']>;
};

type ProfileReads = {
    account?: ReturnType<UserService['getOverview']>;
    weight?: ReturnType<ProfileMeasurementsService['getLatestWeight']>;
    waist?: ReturnType<ProfileMeasurementsService['getLatestWaist']>;
    locale?: 'en' | 'ru';
    additionalRoutes?: Routes;
    providers?: Array<Provider | EnvironmentProviders>;
};

afterEach(() => {
    TestBed.inject(FdUiDialogService).closeAll();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

async function renderProfileAsync(reads: ProfileReads = {}): Promise<ProfileFixture> {
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
    vi.stubGlobal(
        'IntersectionObserver',
        class {
            public readonly observe = vi.fn();
            public readonly unobserve = vi.fn();
            public readonly disconnect = vi.fn();
        },
    );
    const readAccount = vi.fn<UserService['getOverview']>().mockReturnValue(reads.account ?? of(profileOverview()));
    const update = vi.fn<UserService['update']>();
    const updateAppearance = vi.fn<UserService['updateAppearance']>();
    const upload = vi.fn<ImageUploadFacade['upload']>();
    const deleteAsset = vi.fn<ImageUploadFacade['deleteAsset']>().mockReturnValue(of(void 0));
    const savedPreferences = new Map<string, string>();
    const applyLanguage = vi.fn<LocalizationService['applyLanguagePreferenceAsync']>().mockResolvedValue(undefined);
    const applyAppearance = vi.fn<ThemeService['syncWithUserPreferences']>();
    TestBed.configureTestingModule({
        providers: [
            provideRouter([
                { path: 'profile', children: profileRoutes },
                { path: 'other', component: OtherPageComponent },
                ...(reads.additionalRoutes ?? []),
            ]),
            provideTranslateTesting(),
            ...profileBoundaryProviders(),
            { provide: ThemeService, useValue: { syncWithUserPreferences: applyAppearance } },
            {
                provide: UserService,
                useValue: { getOverview: readAccount, update, updateAppearance },
            },
            {
                provide: ProfileMeasurementsService,
                useValue: {
                    getLatestWeight: vi.fn().mockReturnValue(reads.weight ?? of(WEIGHT_KG)),
                    getLatestWaist: vi.fn().mockReturnValue(reads.waist ?? of(WAIST_CM)),
                },
            },
            { provide: ImageUploadFacade, useValue: { upload, deleteAsset } },
            {
                provide: LocalizationService,
                useValue: { getCurrentLanguage: (): string => 'en', applyLanguagePreferenceAsync: applyLanguage },
            },
            {
                provide: BrowserStorageService,
                useValue: {
                    getItem: vi.fn<BrowserStorageService['getItem']>((_scope, key) => savedPreferences.get(key) ?? null),
                    setItem: vi.fn<BrowserStorageService['setItem']>((_scope, key, value) => {
                        savedPreferences.set(key, value);
                    }),
                    removeItem: vi.fn<BrowserStorageService['removeItem']>((_scope, key) => {
                        savedPreferences.delete(key);
                    }),
                },
            },
            ...(reads.providers ?? []),
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setFallbackLang('en');
    translate.use(reads.locale ?? 'en');
    const router = await RouterTestingHarness.create(PROFILE_URL);
    return { router, readAccount, update, updateAppearance, upload, deleteAsset, savedPreferences, applyLanguage, applyAppearance };
}

function profileBoundaryProviders(): Provider[] {
    return [
        { provide: DIETOLOGIST_RELATIONSHIP_ACTIONS, useValue: { getRelationship: () => of(null) } },
        { provide: AuthService, useValue: profileRoleChecks },
        { provide: FacebookAuthorizationService, useValue: { status: () => of(false) } },
        { provide: PasskeyBrowserService, useValue: { canManage: (): boolean => false, isSupported: (): boolean => false } },
        { provide: TelegramWebAppService, useValue: {} },
        { provide: TelegramBackupEmailFlowService, useValue: { read: () => null } },
        { provide: TelegramUnlinkFlowService, useValue: { consumeError: () => null } },
        { provide: NotificationService, useValue: { notificationsChangedVersion: signal(0) } },
        { provide: BrowserNotificationCapabilityService, useValue: { getPermission: (): string => 'unsupported' } },
        {
            provide: PushNotificationService,
            useValue: {
                isSupported: signal(false),
                isSubscribed: signal(false),
                isBusy: signal(false),
                currentSubscriptionEndpoint: signal(null),
            },
        },
        { provide: FrontendObservabilityService, useValue: { recordNotificationSettingsViewed: vi.fn() } },
        { provide: ViewportService, useValue: { isMobile: signal(false) } },
        { provide: PrivacyConsentFacade, useValue: { ensureHealthConsentAsync: vi.fn().mockResolvedValue(true) } },
    ];
}

function profileOverview(overrides: Partial<User> = {}): UserProfileOverview {
    return {
        user: {
            ...INITIAL_PREFERENCES,
            id: entityId<'user'>('avatar-user'),
            email: 'photo@example.test',
            firstName: 'Alex',
            lastName: 'Example',
            hasPassword: true,
            isEmailConfirmed: true,
            isActive: true,
            language: 'en',
            heightCm: 170,
            profileImage: SAVED_AVATAR_URL,
            profileImageAssetId: SAVED_AVATAR_ASSET,
            ...overrides,
        },
        notificationPreferences: INITIAL_PREFERENCES,
        webPushSubscriptions: [],
        dietologistRelationship: null,
    };
}

function profilePage(router: RouterTestingHarness): HTMLElement {
    const host = router.routeNativeElement;
    if (host === null) {
        throw new Error('Expected the profile route');
    }
    return host;
}

function openSettings(router: RouterTestingHarness, section: 'personal' | 'security' | 'appearance' | 'locale'): HTMLDetailsElement {
    const details = profilePage(router).querySelector(`details[data-profile-settings="${section}"]`);
    const summary = details?.querySelector('summary');
    if (!(details instanceof HTMLDetailsElement) || !(summary instanceof HTMLElement)) {
        throw new Error(`Expected the profile ${section} settings`);
    }
    if (!details.open) {
        summary.click();
        router.detectChanges();
    }
    expect(details.open).toBe(true);
    return details;
}

function appearanceChoice(appearance: HTMLDetailsElement, value: AppThemeName | AppUiStyleName | AppSurfaceStyleName): HTMLButtonElement {
    const button = appearance.querySelector(`[data-appearance-choice="${value}"]`);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Expected the profile appearance sample for ${value}`);
    }
    return button;
}

function editMeasurements(router: RouterTestingHarness): void {
    const profile = profilePage(router);
    getButton(profile, 'USER_MANAGE.METRICS.EDIT').click();
    router.detectChanges();
    expect(profile.querySelector('fd-profile-metrics [data-profile-save] button')).toBeInstanceOf(HTMLButtonElement);
}

function expectEmptyMeasurement(measurement: HTMLElement): void {
    expect(measurement.firstChild?.textContent?.trim()).toBe('—');
    expect(measurement.querySelector('small')?.hidden).toBe(true);
}

function expectMeasurement(measurement: HTMLElement, value: number, unit: string): void {
    expect(measurement.querySelector('small')?.hidden).toBe(false);
    expect(measurement.textContent.trim().replaceAll(/\s+/gu, ' ')).toBe(`${value} GENERAL.UNITS.${unit}`);
}

function getButton(root: ParentNode, label: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find(
        button => button.getAttribute('aria-label') === label || button.textContent.trim() === label,
    );
    if (found === undefined) {
        throw new Error(`Expected profile button ${label}`);
    }
    return found;
}

function avatarUrl(router: RouterTestingHarness): string | null | undefined {
    return profilePage(router).querySelector('.profile-comparison__avatar img')?.getAttribute('src');
}

function chooseAvatarAction(router: RouterTestingHarness, action: string): void {
    getButton(profilePage(router), 'USER_MANAGE.COMPARISON.AVATAR_ACTIONS').click();
    router.detectChanges();
    const menuButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menu"] button[role="menuitem"]'));
    const button = menuButtons.find(item => item.textContent.trim().endsWith(action));
    if (button === undefined) {
        throw new Error(`Expected avatar menu item ${action}`);
    }
    button.click();
    router.detectChanges();
}

function withoutAvatar(): UserProfileOverview {
    const overview = profileOverview();
    delete overview.user.profileImage;
    delete overview.user.profileImageAssetId;
    return overview;
}

function expectAvatarPatch(update: ProfileFixture['update'], profileImage: string | null, profileImageAssetId: string | null): void {
    expect(profilePatches(update)).toEqual([{ profileImage, profileImageAssetId }]);
}

function localeChoice(root: ParentNode, value: string): HTMLButtonElement {
    const button = root.querySelector(`[data-locale-choice="${value}"]`);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Expected locale choice ${value}`);
    }
    return button;
}

async function chooseProfileUnitsAsync(
    router: RouterTestingHarness,
    update: ProfileFixture['update'],
    measurementSystem: 'metric' | 'imperial',
): Promise<void> {
    update.mockReturnValueOnce(of(profileOverview({ measurementSystem }).user));
    localeChoice(openSettings(router, 'locale'), measurementSystem).click();
    await expectAutosaveSettledAsync(router);
    expect(profilePatches(update)).toEqual([{ measurementSystem }]);
    update.mockClear();
}

function profilePatches(update: ProfileFixture['update'] | ProfileFixture['updateAppearance']): unknown[] {
    const calls: Array<[unknown]> = update.mock.calls;
    return calls.map(([patch]): unknown => JSON.parse(JSON.stringify(patch)));
}

async function expectAutosaveSettledAsync(router: RouterTestingHarness): Promise<void> {
    const profile = profilePage(router);
    await vi.waitFor(() => {
        router.detectChanges();
        expect(profile.querySelector('form')?.getAttribute('aria-busy')).toBe('false');
        expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
    });
}

function installCropper(): void {
    const prototype = HTMLDialogElement.prototype;
    const descriptors = {
        showModal: Object.getOwnPropertyDescriptor(prototype, 'showModal'),
        close: Object.getOwnPropertyDescriptor(prototype, 'close'),
    };
    Object.defineProperties(prototype, {
        showModal: {
            configurable: true,
            value(this: HTMLDialogElement): void {
                this.open = true;
            },
        },
        close: {
            configurable: true,
            value(this: HTMLDialogElement): void {
                this.open = false;
            },
        },
    });
    onTestFinished(() => {
        for (const [key, descriptor] of Object.entries(descriptors)) {
            if (descriptor === undefined) {
                Reflect.deleteProperty(prototype, key);
            } else {
                Object.defineProperty(prototype, key, descriptor);
            }
        }
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => {
        callback(new Blob(['avatar crop'], { type: 'image/png' }));
    });
}

async function uploadReplacementAsync(router: RouterTestingHarness): Promise<MockInstance<typeof URL.revokeObjectURL>> {
    installCropper();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue(AVATAR_PREVIEW_URL);
    const revokePreview = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const host = profilePage(router);
    const input = host.querySelector<HTMLInputElement>('fd-image-upload-field input[type="file"]');
    if (input === null) {
        throw new Error('Expected native avatar file input');
    }
    const chooser = vi.spyOn(input, 'click');
    chooseAvatarAction(router, 'IMAGE_UPLOAD_FIELD.REPLACE');
    expect(chooser).toHaveBeenCalledOnce();
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['image data'], 'avatar.png', { type: 'image/png' })] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => {
        router.detectChanges();
        expect(host.querySelector('fd-image-upload-field dialog[open]')).not.toBeNull();
    });
    const surface = host.querySelector('.image-upload-field__cropper-body');
    const image = surface?.querySelector('img');
    const submit = host.querySelector<HTMLButtonElement>('.image-upload-field__cropper-actions fd-ui-button:last-child button');
    if (surface === null || image === undefined || image === null || submit === null) {
        throw new Error('Expected rendered avatar crop controls');
    }
    vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, CROP_SURFACE_WIDTH, CROP_SURFACE_HEIGHT));
    Object.defineProperties(image, { naturalWidth: { value: 800 }, naturalHeight: { value: 600 } });
    image.dispatchEvent(new Event('load'));
    router.detectChanges();
    expect(submit.disabled).toBe(false);
    submit.click();
    return revokePreview;
}

function installOptionScrolling(): void {
    const originalScroll = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
    onTestFinished(() => {
        if (originalScroll === undefined) {
            Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
        } else {
            Object.defineProperty(Element.prototype, 'scrollIntoView', originalScroll);
        }
    });
}

function measurementValue(profile: HTMLElement, kind: 'weight' | 'waist'): HTMLElement {
    const value = profile.querySelector<HTMLElement>(`a[href="/${kind}-history"] strong`);
    if (value === null) {
        throw new Error(`Expected profile ${kind} comparison`);
    }
    return value;
}

describe('Profile avatar autosave', () => {
    it('opens the file picker directly for an empty avatar and leaves the profile unchanged on cancellation', async () => {
        const { router, upload, update } = await renderProfileAsync({ account: of(withoutAvatar()) });
        const profile = profilePage(router);
        const input = accountField(profile, 'fd-image-upload-field input[type="file"]');
        expect(input.accept).toBe('image/png,image/jpeg,image/webp');
        expect(input.hasAttribute('capture')).toBe(false);
        const chooser = vi.spyOn(input, 'click');
        getButton(profile, 'USER_MANAGE.COMPARISON.AVATAR_ACTIONS').click();
        router.detectChanges();
        expect(chooser).toHaveBeenCalledOnce();
        expect(document.querySelector('[role="menu"]')).toBeNull();
        input.dispatchEvent(new Event('cancel', { bubbles: true }));
        router.detectChanges();
        expect(upload).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
        expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
    });

    it('immediately patches both avatar fields to null and waits for confirmation before clearing the image', async () => {
        const { router, update, deleteAsset } = await renderProfileAsync();
        const pending = new Subject<User | null>();
        update.mockReturnValueOnce(pending);
        chooseAvatarAction(router, 'IMAGE_UPLOAD_FIELD.REMOVE');

        expectAvatarPatch(update, null, null);
        expect(avatarUrl(router)).toBe(SAVED_AVATAR_URL);
        expect(profilePage(router).querySelector('fd-unsaved-changes-bar')).toBeNull();
        pending.next(withoutAvatar().user);
        await vi.waitFor(() => {
            router.detectChanges();
            expect(avatarUrl(router)).toBeUndefined();
        });
        expect(profilePage(router).querySelector('fd-unsaved-changes-bar')).toBeNull();
        expect(deleteAsset).not.toHaveBeenCalled();
    });

    it('keeps the saved avatar when removal fails and allows retrying', async () => {
        const { router, update, deleteAsset } = await renderProfileAsync();
        update.mockReturnValueOnce(of(null));
        chooseAvatarAction(router, 'IMAGE_UPLOAD_FIELD.REMOVE');
        expectAvatarPatch(update, null, null);
        await vi.waitFor(() => {
            router.detectChanges();
            expect(getButton(profilePage(router), 'USER_MANAGE.COMPARISON.AVATAR_ACTIONS').disabled).toBe(false);
        });
        expect(avatarUrl(router)).toBe(SAVED_AVATAR_URL);
        expect(profilePage(router).querySelector('fd-unsaved-changes-bar')).toBeNull();
        expect(deleteAsset).not.toHaveBeenCalled();
    });
});

describe('Profile avatar replacement', () => {
    it.each([false, true])('saves only the replacement and preserves unrelated edits (name draft=%s)', async hasDraft => {
        const { router, upload, update, deleteAsset } = await renderProfileAsync();
        const profile = profilePage(router);
        const pending = new Subject<User | null>();
        const nameSelector = '[data-user-field="firstName"] input';
        if (hasDraft) {
            typeIntoProfile(accountField(openSettings(router, 'personal'), nameSelector), 'Unsaved name', router);
        }
        upload.mockReturnValueOnce(of(imageSelection(NEW_AVATAR_URL, NEW_AVATAR_ASSET)));
        update.mockReturnValueOnce(pending);
        await uploadReplacementAsync(router);
        await vi.waitFor(() => {
            router.detectChanges();
            expectAvatarPatch(update, NEW_AVATAR_URL, NEW_AVATAR_ASSET);
        });
        expect(avatarUrl(router)).toBe(SAVED_AVATAR_URL);
        expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
        pending.next(profileOverview({ profileImage: NEW_AVATAR_URL, profileImageAssetId: NEW_AVATAR_ASSET }).user);
        await vi.waitFor(() => {
            router.detectChanges();
            expect(avatarUrl(router)).toBe(NEW_AVATAR_URL);
        });
        expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
        if (hasDraft) {
            const name = accountField(profile, nameSelector);
            expect(name.value).toBe('Unsaved name');
            name.focus();
            typeIntoProfile(name, 'Alex', router);
            name.blur();
            router.detectChanges();
            expect(accountField(profile, nameSelector).value).toBe('Alex');
            expect(avatarUrl(router)).toBe(NEW_AVATAR_URL);
        }
        expect(update).toHaveBeenCalledOnce();
        expect(deleteAsset).not.toHaveBeenCalled();
    });

    it.each([false, true])('keeps the original and cleans up only the failed replacement (cleanup fails=%s)', async fail => {
        const { router, upload, update, deleteAsset } = await renderProfileAsync();
        upload.mockReturnValueOnce(of(imageSelection(NEW_AVATAR_URL, NEW_AVATAR_ASSET)));
        update.mockReturnValueOnce(of(null));
        if (fail) {
            deleteAsset.mockReturnValueOnce(throwError(() => new Error('Cleanup unavailable')));
        }
        const revokePreview = await uploadReplacementAsync(router);
        await vi.waitFor(() => {
            router.detectChanges();
            expect(deleteAsset).toHaveBeenCalledExactlyOnceWith(NEW_AVATAR_ASSET);
        });
        expectAvatarPatch(update, NEW_AVATAR_URL, NEW_AVATAR_ASSET);
        expect(upload).toHaveBeenCalledOnce();
        expect(revokePreview).toHaveBeenCalledWith(AVATAR_PREVIEW_URL);
        expect(avatarUrl(router)).toBe(SAVED_AVATAR_URL);
        expect(profilePage(router).querySelector('fd-unsaved-changes-bar')).toBeNull();
    });
});

describe('Profile measurements and route ownership', () => {
    it('saves only the unit preference and updates measurements without dirtying the profile', async () => {
        const weightResponse = new Subject<number | null>();
        const waistResponse = new Subject<number | null>();
        const { router, update, savedPreferences } = await renderProfileAsync({ weight: weightResponse, waist: waistResponse });
        const profile = profilePage(router);
        const weight = measurementValue(profile, 'weight');
        const waist = measurementValue(profile, 'waist');
        expectEmptyMeasurement(weight);
        expectEmptyMeasurement(waist);
        weightResponse.next(WEIGHT_KG);
        waistResponse.next(WAIST_CM);
        await vi.waitFor(() => {
            router.detectChanges();
            expectMeasurement(weight, WEIGHT_KG, 'KG');
            expectMeasurement(waist, WAIST_CM, 'CM');
        });

        await chooseProfileUnitsAsync(router, update, 'imperial');

        expectMeasurement(weight, EXPECTED_WEIGHT_LB, 'LB');
        expectMeasurement(waist, EXPECTED_WAIST_IN, 'IN');
        editMeasurements(router);
        expect(profile.querySelectorAll('.profile-comparison__imperial-height input')).toHaveLength(2);
        expect(getButton(profile, 'USER_MANAGE.METRICS.SAVE').disabled).toBe(true);
        expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
        expect(savedPreferences.has(SYSTEM_PREFERENCE)).toBe(false);
    });

    it('releases pending account and measurement reads when leaving the profile', async () => {
        const account = new Subject<UserProfileOverview | null>();
        const weight = new Subject<number | null>();
        const waist = new Subject<number | null>();
        const { router, applyLanguage } = await renderProfileAsync({ account, weight, waist });
        expect(account.observed).toBe(true);
        expect(weight.observed).toBe(true);
        expect(waist.observed).toBe(true);

        await router.navigateByUrl(OTHER_URL);
        account.next(profileOverview());
        weight.next(WEIGHT_KG);
        waist.next(WAIST_CM);

        expect(TestBed.inject(Router).url).toBe(OTHER_URL);
        expect(account.observed).toBe(false);
        expect(weight.observed).toBe(false);
        expect(waist.observed).toBe(false);
        expect(applyLanguage).not.toHaveBeenCalled();
    });
});

describe('Profile measurement retry', () => {
    it('keeps the successful measurement visible and retries only the failed measurement', async () => {
        const { router } = await renderProfileAsync({
            providers: [provideHttpClient(), provideHttpClientTesting(), ProfileMeasurementsService],
        });
        const http = TestBed.inject(HttpTestingController);
        onTestFinished(() => {
            http.verify();
        });
        const latestWeightUrl = `${environment.apiUrls.weights}/latest`;
        const latestWaistUrl = `${environment.apiUrls.waists}/latest`;
        http.expectOne(request => request.method === 'GET' && request.url === `${environment.apiUrls.auth}/sessions`).flush([]);
        http.expectOne({ method: 'GET', url: latestWeightUrl }).flush({ weightKg: WEIGHT_KG });
        http.expectOne({ method: 'GET', url: latestWaistUrl }).flush('Unavailable', {
            status: HttpStatusCode.ServiceUnavailable,
            statusText: 'Service Unavailable',
        });
        const profile = profilePage(router);
        await vi.waitFor(() => {
            router.detectChanges();
            expectMeasurement(measurementValue(profile, 'weight'), WEIGHT_KG, 'KG');
            expect(profile.querySelectorAll('fd-ui-inline-alert[role="alert"]:not([hidden])')).toHaveLength(1);
        });
        expectEmptyMeasurement(measurementValue(profile, 'waist'));
        const alert = profile.querySelector('fd-ui-inline-alert[role="alert"]:not([hidden])');
        if (!(alert instanceof HTMLElement)) {
            throw new Error('Expected a visible measurement error');
        }
        getButton(alert, 'ERRORS.RETRY').click();
        router.detectChanges();

        http.expectNone({ method: 'GET', url: latestWeightUrl });
        http.expectOne({ method: 'GET', url: latestWaistUrl }).flush({ circumferenceCm: WAIST_CM });
        await vi.waitFor(() => {
            router.detectChanges();
            expectMeasurement(measurementValue(profile, 'waist'), WAIST_CM, 'CM');
        });

        expectMeasurement(measurementValue(profile, 'weight'), WEIGHT_KG, 'KG');
        expect(profile.querySelector('fd-ui-inline-alert[role="alert"]:not([hidden])')).toBeNull();
    });
});

describe('Profile measurement recovery', () => {
    it('preserves and saves the last name draft after a measurement failure, then reloads the measurements on return', async () => {
        const waistResponse = new Subject<number | null>();
        const firstAccount = profileOverview({ lastName: 'Example' });
        const updatedLastName = 'Hikes';
        const savedAccount = profileOverview({ lastName: updatedLastName });
        const getAccount = vi.fn<UserService['getOverview']>().mockReturnValueOnce(of(firstAccount)).mockReturnValueOnce(of(savedAccount));
        const getWeight = vi
            .fn<ProfileMeasurementsService['getLatestWeight']>()
            .mockReturnValueOnce(of(null))
            .mockReturnValueOnce(of(WEIGHT_KG));
        const getWaist = vi
            .fn<ProfileMeasurementsService['getLatestWaist']>()
            .mockReturnValueOnce(waistResponse)
            .mockReturnValueOnce(of(WAIST_CM));
        const { router, update } = await renderProfileAsync({
            account: defer(getAccount),
            weight: defer(getWeight),
            waist: defer(getWaist),
        });
        const profile = profilePage(router);
        openSettings(router, 'personal');
        const lastNameSelector = '[data-user-field="lastName"] input';
        const lastName = accountField(profile, lastNameSelector);
        expect(lastName.value).toBe(firstAccount.user.lastName);
        lastName.focus();
        typeIntoProfile(lastName, updatedLastName, router);

        waistResponse.error(new Error('Waist temporarily unavailable'));
        router.detectChanges();

        expect(accountField(profile, '[data-user-field="firstName"] input').value).toBe('Alex');
        expect(lastName.value).toBe(savedAccount.user.lastName);
        expectEmptyMeasurement(measurementValue(profile, 'weight'));
        expectEmptyMeasurement(measurementValue(profile, 'waist'));
        expect(profile.querySelector('.user-manage__form > .user-manage__error')).toBeNull();
        expect(update).not.toHaveBeenCalled();

        update.mockReturnValueOnce(of(savedAccount.user));
        lastName.blur();
        await vi.waitFor(() => {
            router.detectChanges();
            expect(update).toHaveBeenCalledOnce();
            expect(profile.querySelector('form')?.getAttribute('aria-busy')).toBe('false');
            expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
        });
        expect(profilePatches(update)).toEqual([{ lastName: updatedLastName }]);
        expect(getWeight).toHaveBeenCalledOnce();
        expect(getWaist).toHaveBeenCalledOnce();

        await router.navigateByUrl(OTHER_URL, OtherPageComponent);
        await router.navigateByUrl(PROFILE_URL);
        const reopened = profilePage(router);
        openSettings(router, 'personal');
        expect(accountField(reopened, lastNameSelector).value).toBe(savedAccount.user.lastName);
        expectMeasurement(measurementValue(reopened, 'weight'), WEIGHT_KG, 'KG');
        expectMeasurement(measurementValue(reopened, 'waist'), WAIST_CM, 'CM');
        expect(getAccount).toHaveBeenCalledTimes(2);
        expect(getWeight).toHaveBeenCalledTimes(2);
        expect(getWaist).toHaveBeenCalledTimes(2);
        expect(update).toHaveBeenCalledOnce();
    });
});

describe('Profile before the application translation bundle loads', () => {
    it('translates the selected controls when entering the profile with Russian already active', async () => {
        const previousDocumentLanguage = document.documentElement.getAttribute('lang');
        onTestFinished(() => {
            if (previousDocumentLanguage === null) {
                document.documentElement.removeAttribute('lang');
            } else {
                document.documentElement.setAttribute('lang', previousDocumentLanguage);
            }
        });
        const { router, update } = await renderProfileAsync({
            locale: 'ru',
            account: of(profileOverview({ language: 'ru-RU', gender: Gender.Female })),
            providers: [provideHttpClient(), provideHttpClientTesting(), { provide: LocalizationService, useClass: LocalizationService }],
        });
        const http = TestBed.inject(HttpTestingController);
        const core = http.expectOne(request => request.url.startsWith('./assets/i18n/ru/core.json?'));
        const app = http.expectOne(request => request.url.startsWith('./assets/i18n/ru/app.json?'));
        http.expectOne(request => request.method === 'GET' && request.url === `${environment.apiUrls.auth}/sessions`).flush([]);
        const profile = profilePage(router);
        openSettings(router, 'personal');
        openSettings(router, 'locale');
        expect(TestBed.inject(TranslateService).getCurrentLang()).toBe('ru');
        expect(profile.textContent).toContain('USER_MANAGE.GENDER_OPTIONS.F');
        expect(profile.textContent).toContain('USER_MANAGE.LANGUAGE_OPTIONS.RU');

        core.flush({});
        app.flush({
            USER_MANAGE: {
                EDIT_TITLE: 'Профиль',
                GENDER_OPTIONS: { F: 'Женский' },
                LANGUAGE_OPTIONS: { RU: 'Русский' },
            },
        });
        await vi.waitFor(() => {
            router.detectChanges();
            expect(profile.querySelector('fd-page-header')?.textContent).toContain('Профиль');
        });

        expect(profile.textContent).toContain('Женский');
        expect(profile.textContent).toContain('Русский');
        expect(profile.textContent).not.toContain('USER_MANAGE.GENDER_OPTIONS.F');
        expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
        expect(update).not.toHaveBeenCalled();
        http.verify();
    });
});

describe('Profile quick choices', () => {
    it('keeps uncommitted searches local and saves only a chosen time zone', async () => {
        installOptionScrolling();
        const { router, update } = await renderProfileAsync({ account: of(profileOverview({ timeZoneId: PROFILE_ZONE })) });
        const locale = openSettings(router, 'locale');
        const search = (): HTMLInputElement => {
            locale.querySelector<HTMLButtonElement>('.zone-picker__trigger')?.click();
            router.detectChanges();
            return accountField(document.body, '.zone-picker__panel input');
        };
        const field = search();
        typeIntoProfile(field, 'Unknown Test Zone', router);
        expect(document.querySelector('.zone-picker__empty')?.textContent).toContain('USER_MANAGE.TIME_ZONE_NO_RESULTS');
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        router.detectChanges();
        expect(locale.querySelector('.zone-picker__trigger')?.textContent).toContain(PROFILE_ZONE);
        const city = search();
        typeIntoProfile(city, 'New York', router);
        expect(document.querySelector('[data-zone-id="America/New_York"]')).toBeTruthy();
        expect(update).not.toHaveBeenCalled();
        update.mockReturnValueOnce(of(profileOverview({ timeZoneId: REPLACEMENT_ZONE }).user));
        const selectZone = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        city.dispatchEvent(selectZone);
        await expectAutosaveSettledAsync(router);
        expect(selectZone.defaultPrevented).toBe(true);
        expect(profilePatches(update)).toEqual([{ timeZoneId: REPLACEMENT_ZONE }]);
        expect(locale.querySelector('.zone-picker__trigger')?.textContent).toContain('New York');
    });

    it('restores the account units on failure and retries just that preference', async () => {
        const saved = profileOverview({ measurementSystem: 'imperial' });
        const { router, update } = await renderProfileAsync({ account: of(saved) });
        const locale = openSettings(router, 'locale');
        const toast = TestBed.createComponent(FdUiToastHostComponent);
        const pending = new Subject<User | null>();
        update.mockReturnValueOnce(pending).mockReturnValueOnce(of({ ...saved.user, measurementSystem: 'metric' }));
        expect(localeChoice(locale, 'imperial').getAttribute('aria-pressed')).toBe('true');
        editMeasurements(router);
        expect(profilePage(router).querySelector('.profile-comparison__imperial-height')).toBeTruthy();
        localeChoice(locale, 'metric').click();
        router.detectChanges();
        expect(profilePage(router).querySelector('.profile-comparison__imperial-height')).toBeNull();
        pending.error(new Error('Preferences unavailable'));
        await expectAutosaveSettledAsync(router);
        expect(localeChoice(locale, 'imperial').getAttribute('aria-pressed')).toBe('true');
        expect(profilePage(router).querySelector('.profile-comparison__imperial-height')).toBeTruthy();
        toast.detectChanges();
        getButton(toast.nativeElement as HTMLElement, 'ERRORS.RETRY').click();
        await expectAutosaveSettledAsync(router);
        expect(profilePatches(update)).toEqual([{ measurementSystem: 'metric' }, { measurementSystem: 'metric' }]);
        expect(localeChoice(locale, 'metric').getAttribute('aria-pressed')).toBe('true');
    });

    it('preserves a newer unit choice while the first request completes', async () => {
        const { router, update } = await renderProfileAsync();
        const locale = openSettings(router, 'locale');
        const pending = new Subject<User | null>();
        update.mockReturnValueOnce(pending).mockReturnValueOnce(of(profileOverview().user));
        localeChoice(locale, 'imperial').click();
        router.detectChanges();
        localeChoice(locale, 'metric').click();
        router.detectChanges();
        pending.next(profileOverview({ measurementSystem: 'imperial' }).user);
        pending.complete();
        await expectAutosaveSettledAsync(router);
        expect(profilePatches(update)).toEqual([{ measurementSystem: 'imperial' }, { measurementSystem: 'metric' }]);
        expect(localeChoice(locale, 'metric').getAttribute('aria-pressed')).toBe('true');
    });
});

describe('Profile personal details autosave', () => {
    it('saves a name only on blur and keeps a newer draft local until the next blur', async () => {
        const { router, update } = await renderProfileAsync();
        const profile = profilePage(router);
        const name = accountField(openSettings(router, 'personal'), '[data-user-field="firstName"] input');
        const pending = new Subject<User | null>();
        update.mockReturnValueOnce(pending).mockReturnValueOnce(of(profileOverview({ firstName: 'Alexandra' }).user));
        name.focus();
        typeIntoProfile(name, 'Al', router);
        typeIntoProfile(name, 'Alexa', router);
        await router.fixture.whenStable();
        expect(update).not.toHaveBeenCalled();
        expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
        name.blur();
        await vi.waitFor(() => {
            expect(profilePatches(update)).toEqual([{ firstName: 'Alexa' }]);
        });

        name.focus();
        typeIntoProfile(name, 'Alexandra', router);
        pending.next(profileOverview({ firstName: 'Alexa' }).user);
        await expectAutosaveSettledAsync(router);
        expect(name.value).toBe('Alexandra');
        expect(update).toHaveBeenCalledOnce();
        name.blur();
        await vi.waitFor(() => {
            expect(profilePatches(update)).toEqual([{ firstName: 'Alexa' }, { firstName: 'Alexandra' }]);
        });
        await expectAutosaveSettledAsync(router);
    });

    it('commits an explicit surname clear on Enter without a second write on blur', async () => {
        const { router, update } = await renderProfileAsync();
        const surname = accountField(openSettings(router, 'personal'), '[data-user-field="lastName"] input');
        const saved = profileOverview();
        delete saved.user.lastName;
        update.mockReturnValueOnce(of(saved.user));
        surname.focus();
        typeIntoProfile(surname, '', router);
        expect(update).not.toHaveBeenCalled();
        const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        surname.dispatchEvent(enter);
        expect(enter.defaultPrevented).toBe(true);
        await vi.waitFor(() => {
            expect(profilePatches(update)).toEqual([{ lastName: '' }]);
        });
        surname.blur();
        await router.fixture.whenStable();
        router.detectChanges();
        expect(update).toHaveBeenCalledOnce();
        expect(surname.value).toBe('');
        expect(profilePage(router).querySelector('fd-unsaved-changes-bar')).toBeNull();
    });

    it('queues a gender change separately while a theme selection is saving', async () => {
        installOptionScrolling();
        const loaded = profileOverview({ gender: Gender.Male, theme: 'ocean' });
        const { router, update, updateAppearance } = await renderProfileAsync({ account: of(loaded) });
        const profile = profilePage(router);
        const appearance = openSettings(router, 'appearance');
        const personal = openSettings(router, 'personal');
        const female = 'USER_MANAGE.GENDER_OPTIONS.F';
        const pending = new Subject<User | null>();
        const themed = { ...loaded.user, theme: 'leaf' };
        updateAppearance.mockReturnValueOnce(pending);
        update.mockReturnValueOnce(of({ ...themed, gender: Gender.Female }));
        appearanceChoice(appearance, 'leaf').click();
        router.detectChanges();
        chooseProfileSelect(router, personal, 'USER_MANAGE.GENDER_OPTIONS.M', female);
        expect(profilePatches(updateAppearance)).toEqual([{ theme: 'leaf' }]);
        expect(update).not.toHaveBeenCalled();
        expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
        pending.next(themed);
        await vi.waitFor(() => {
            expect(profilePatches(update)).toEqual([{ gender: Gender.Female }]);
        });
        await expectAutosaveSettledAsync(router);
        expect(appearanceChoice(appearance, 'leaf').getAttribute('aria-pressed')).toBe('true');
        expect(getButton(personal, female).textContent).toContain(female);
        expect(TestBed.inject(UnsavedChangesService).getHandler()?.hasChanges()).toBe(false);
    });
});

it('waits for a blurred name to autosave before leaving without prompting or sending a second write', async () => {
    const { router, update } = await renderProfileAsync();
    const pending = new Subject<User | null>();
    update.mockReturnValueOnce(pending);
    const angularRouter = TestBed.inject(Router);
    const openDialog = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
    const handler = TestBed.inject(UnsavedChangesService).getHandler();
    if (handler?.pendingAutosave === undefined) {
        throw new Error('Expected the profile navigation guard to track pending autosaves');
    }
    const guardCheck = vi.spyOn(handler, 'pendingAutosave');
    const name = accountField(openSettings(router, 'personal'), '[data-user-field="firstName"] input');
    name.focus();
    typeIntoProfile(name, 'Mira', router);
    name.blur();
    const departure = angularRouter.navigateByUrl(OTHER_URL);

    await vi.waitFor(() => {
        expect(guardCheck).toHaveBeenCalledOnce();
    });
    expect(angularRouter.url).toBe(PROFILE_URL);
    expect(pending.observed).toBe(true);
    expect(profilePatches(update)).toEqual([{ firstName: 'Mira' }]);
    expect(openDialog).not.toHaveBeenCalled();
    pending.next(profileOverview({ firstName: 'Mira' }).user);
    expect(await departure).toBe(true);
    expect(angularRouter.url).toBe(OTHER_URL);
    expect(openDialog).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledOnce();
});

describe('Profile pending metric save and leave', () => {
    it('waits for the inline height PATCH, retaining a failed draft and leaving after a successful retry', async () => {
        // Keep this route fixture isolated from jsdom's delayed native history traversal between tests.
        vi.spyOn(window.history, 'pushState').mockImplementation(() => {
            throw new Error('History entry unavailable');
        });
        const { router } = await renderProfileAsync({
            providers: [provideFdUiDialogNavigation(), provideHttpClient(), provideHttpClientTesting(), UserService],
        });
        const http = TestBed.inject(HttpTestingController);
        onTestFinished(() => {
            http.verify();
        });
        const loaded = profileOverview();
        http.expectOne({ method: 'GET', url: `${environment.apiUrls.auth}/sessions?page=1&limit=100` }).flush([]);
        http.expectOne({ method: 'GET', url: `${environment.apiUrls.users}/overview` }).flush(loaded);
        router.detectChanges();

        const profile = profilePage(router);
        editMeasurements(router);
        const height = accountField(profile, '[data-user-field="height"] input');
        const editedHeight = 180;
        typeIntoProfile(height, String(editedHeight), router);
        const angularRouter = TestBed.inject(Router);
        const updateRequest = { method: 'PATCH', url: `${environment.apiUrls.users}/info` };
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        if (handler === null) {
            throw new Error('Expected a profile navigation handler');
        }
        const guardSave = vi.spyOn(handler, 'save');

        for (const accepted of [false, true]) {
            guardSave.mockClear();
            const pageSave = getButton(profile, 'USER_MANAGE.METRICS.SAVE');
            expect(pageSave.disabled).toBe(false);
            pageSave.click();
            const patch = http.expectOne(updateRequest);
            expect(patch.request.body).toHaveProperty('heightCm', editedHeight);
            router.detectChanges();
            expect(pageSave.disabled).toBe(true);
            expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();

            const routeSettled = vi.fn<(navigated: boolean) => void>();
            const departure = angularRouter.navigateByUrl(OTHER_URL);
            void departure.then(routeSettled);
            await chooseProfileSaveAsync(router);
            await vi.waitFor(() => {
                expect(guardSave).toHaveBeenCalledOnce();
            });
            expect(routeSettled).not.toHaveBeenCalled();
            expect(patch.cancelled).toBe(false);
            http.expectNone(updateRequest);

            if (accepted) {
                patch.flush({ ...loaded.user, heightCm: editedHeight });
            } else {
                patch.flush(
                    { error: 'User.UpdateUnavailable' },
                    { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service Unavailable' },
                );
            }
            expect(await departure).toBe(accepted);
            router.detectChanges();
            http.expectNone(updateRequest);

            if (!accepted) {
                expect(angularRouter.url).toBe(PROFILE_URL);
                expect(profilePage(router)).toBe(profile);
                expect(height.value).toBe(String(editedHeight));
                expect(profile.querySelector('.user-manage__error [role="alert"]')?.textContent).toContain('USER_MANAGE.UPDATE_ERROR');
            }
        }
        expect(angularRouter.url).toBe(OTHER_URL);
        expect(router.routeNativeElement?.textContent).toContain('Another page');
    });
});

describe('Profile account save and leave', () => {
    it('keeps a cleared surname in the form after a failed write and leaves only after a successful retry', async () => {
        const { router, readAccount, update } = await renderProfileAsync();
        const angularRouter = TestBed.inject(Router);
        const profile = profilePage(router);
        openSettings(router, 'personal');
        const lastName = accountField(profile, '[data-user-field="lastName"] input');
        expect(lastName.value).toBe('Example');
        typeIntoProfile(lastName, '', router);
        expect(profile.querySelector('.profile-comparison__identity-copy strong')?.textContent.trim()).toBe('Alex');

        const pending = new Subject<User | null>();
        update.mockReturnValueOnce(pending);
        const failedNavigation = angularRouter.navigateByUrl(OTHER_URL);
        await chooseProfileSaveAsync(router);
        expect(update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ lastName: '' }));
        expect(angularRouter.url).toBe(PROFILE_URL);
        pending.error(new Error('Profile update unavailable'));
        expect(await failedNavigation).toBe(false);
        router.detectChanges();
        expect(angularRouter.url).toBe(PROFILE_URL);
        expect(lastName.value).toBe('');
        expect(profile.querySelector('.user-manage__error [role="alert"]')?.textContent).toContain('USER_MANAGE.UPDATE_ERROR');
        expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();

        const saved = profileOverview();
        delete saved.user.lastName;
        update.mockReturnValueOnce(of(saved.user));
        const successfulNavigation = angularRouter.navigateByUrl(OTHER_URL);
        await chooseProfileSaveAsync(router);
        expect(await successfulNavigation).toBe(true);
        expect(update).toHaveBeenCalledTimes(2);
        expect(angularRouter.url).toBe(OTHER_URL);

        readAccount.mockReturnValue(of(saved));
        await router.navigateByUrl(PROFILE_URL);
        expect(accountField(openSettings(router, 'personal'), '[data-user-field="lastName"] input').value).toBe('');
        expect(profilePage(router).querySelector('fd-unsaved-changes-bar')).toBeNull();
    });
});

describe('Profile overview HTTP recovery', () => {
    it('cancels the departed request and recovers from a profile HTTP error on a later visit', async () => {
        const { router } = await renderProfileAsync({ providers: [provideHttpClient(), provideHttpClientTesting(), UserService] });
        const http = TestBed.inject(HttpTestingController);
        const usersUrl = environment.apiUrls.users;
        const overviewRequest = { method: 'GET', url: `${usersUrl}/overview` };
        const updateRequest = { method: 'PATCH', url: `${usersUrl}/info` };
        const sessionsRequest = { method: 'GET', url: `${environment.apiUrls.auth}/sessions?page=1&limit=100` };
        http.expectOne(sessionsRequest).flush([]);
        const departedRead = http.expectOne(overviewRequest);
        expect(departedRead.cancelled).toBe(false);

        await router.navigateByUrl(OTHER_URL, OtherPageComponent);
        expect(departedRead.cancelled).toBe(true);
        await router.navigateByUrl(PROFILE_URL);
        http.expectOne(sessionsRequest).flush([]);
        http.expectOne(overviewRequest).flush('Unavailable', { status: 503, statusText: 'Service Unavailable' });
        router.detectChanges();

        const unavailable = profilePage(router);
        expect(unavailable.querySelector('.user-manage__form > .user-manage__error [role="alert"]')?.textContent).toContain(
            'USER_MANAGE.LOAD_ERROR',
        );
        expect(unavailable.querySelector('fd-user-manage-comparison-widgets[inert]')).not.toBeNull();
        expect(unavailable.querySelector('fd-unsaved-changes-bar')).toBeNull();
        http.expectNone(updateRequest);

        await router.navigateByUrl(OTHER_URL, OtherPageComponent);
        await router.navigateByUrl(PROFILE_URL);
        http.expectOne(sessionsRequest).flush([]);
        const loaded = profileOverview({ firstName: 'Recovered name' });
        http.expectOne(overviewRequest).flush(loaded);
        router.detectChanges();

        const profile = profilePage(router);
        openSettings(router, 'personal');
        const firstName = accountField(profile, '[data-user-field="firstName"] input');
        expect(profile.querySelector('.user-manage__form > .user-manage__error')).toBeNull();
        expect(profile.querySelector('fd-user-manage-comparison-widgets[inert]')).toBeNull();
        expect(firstName.value).toBe('Recovered name');
        firstName.focus();
        typeIntoProfile(firstName, 'Saved name', router);
        http.expectNone(updateRequest);
        firstName.blur();
        const patch = await vi.waitFor(() => http.expectOne(updateRequest));
        expect(patch.request.serializeBody()).toBe(JSON.stringify({ firstName: 'Saved name' }));
        patch.flush({ ...loaded.user, firstName: 'Saved name' });
        await expectAutosaveSettledAsync(router);
        http.verify();
    });
});

it('keeps a newer dietologist acceptance when the initial profile overview finishes last', async () => {
    const overview = profileOverview();
    const pendingInvitation = {
        invitationId: 'invitation-1',
        status: 'Pending',
        email: 'dietologist@example.test',
        createdAtUtc: '2026-11-18T08:00:00Z',
        expiresAtUtc: '2026-11-25T08:00:00Z',
        permissions: DEFAULT_DIETOLOGIST_PERMISSIONS,
    } satisfies DietologistRelationshipHttpResponse;
    const acceptedInvitation = {
        ...pendingInvitation,
        status: 'Accepted',
        dietologistUserId: 'dietologist-1',
        acceptedAtUtc: '2026-11-19T08:00:00Z',
    } satisfies DietologistRelationshipHttpResponse;
    const { router } = await renderProfileAsync({
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            UserService,
            NotificationService,
            ...FEATURE_ACTION_PROVIDERS,
            {
                provide: AuthService,
                useValue: {
                    ...profileRoleChecks,
                    isAuthenticated: (): boolean => true,
                    isImpersonating: (): boolean => false,
                    getUserId: (): User['id'] => overview.user.id,
                },
            },
        ],
    });
    const http = TestBed.inject(HttpTestingController);
    onTestFinished(() => {
        http.verify();
    });
    http.expectOne({ method: 'GET', url: `${environment.apiUrls.auth}/sessions?page=1&limit=100` }).flush([]);
    const older = http.expectOne({ method: 'GET', url: `${environment.apiUrls.users}/overview` });
    const relationshipRequest = { method: 'GET', url: `${environment.apiUrls.dietologist}/relationship` };
    const connected = 'USER_MANAGE.DIETOLOGIST_CONNECTED_SINCE';

    // The current notification connection emits this service event when a dietologist accepts.
    TestBed.inject(NotificationService).notifyNotificationsChanged();
    TestBed.tick();
    http.expectOne({ method: 'GET', url: environment.apiUrls.auth.replace('/auth', '/notifications/overview') }).flush({
        items: [],
        unreadCount: 0,
    });
    router.detectChanges();
    const latest = await vi.waitFor(() => http.expectOne(relationshipRequest));
    latest.flush(acceptedInvitation);
    router.detectChanges();
    const card = profilePage(router).querySelector('fd-user-manage-dietologist-card');
    const details = card?.closest('details');
    const summary = details?.querySelector('summary');
    if (!(card instanceof HTMLElement) || !(details instanceof HTMLDetailsElement) || !(summary instanceof HTMLElement)) {
        throw new Error('Expected the rendered dietologist accordion');
    }
    expect(card.textContent).toContain(connected);

    older.flush({ ...overview, dietologistRelationship: pendingInvitation });
    router.detectChanges();
    summary.click();
    expect(details.open).toBe(true);
    expect(summary.textContent).toContain('USER_MANAGE.DIETOLOGIST_STATUS_CONNECTED');
    expect(card.textContent).toContain(connected);
    expect(card.textContent).not.toContain('USER_MANAGE.DIETOLOGIST_PENDING_TITLE');
    http.expectNone(relationshipRequest);
});

it('persists a cleared birthday when reopening the profile', async () => {
    const { router } = await renderProfileAsync({ providers: [provideHttpClient(), provideHttpClientTesting(), UserService] });
    const http = TestBed.inject(HttpTestingController);
    const overviewRequest = { method: 'GET', url: `${environment.apiUrls.users}/overview` };
    const updateRequest = { method: 'PATCH', url: `${environment.apiUrls.users}/info` };
    const sessionsRequest = { method: 'GET', url: `${environment.apiUrls.auth}/sessions?page=1&limit=100` };
    const loaded = profileOverview({ birthDate: calendarDate('1990-01-02') });
    http.expectOne(sessionsRequest).flush([]);
    http.expectOne(overviewRequest).flush(loaded);
    router.detectChanges();

    const profile = profilePage(router);
    openSettings(router, 'personal');
    const birthdaySelector = 'fd-ui-date-input input';
    const birthday = accountField(profile, birthdaySelector);
    expect(birthday.value).not.toBe('');
    expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
    http.expectNone(updateRequest);

    birthday.focus();
    typeIntoProfile(birthday, '01/', router);
    birthday.blur();
    router.detectChanges();
    expect(birthday.getAttribute('aria-invalid')).toBe('true');
    expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
    http.expectNone(updateRequest);

    birthday.focus();
    typeIntoProfile(birthday, '', router);
    expect(birthday.getAttribute('aria-invalid')).toBeNull();
    birthday.blur();

    const patch = await vi.waitFor(() => http.expectOne(updateRequest));
    expect(patch.request.body).toHaveProperty('birthDate', null);
    expect(patch.request.serializeBody()).toBe(JSON.stringify({ birthDate: null }));
    const saved = { ...loaded.user, birthDate: null };
    patch.flush(saved);
    await expectAutosaveSettledAsync(router);

    await router.navigateByUrl(OTHER_URL, OtherPageComponent);
    await router.navigateByUrl(PROFILE_URL);
    http.expectOne(sessionsRequest).flush([]);
    http.expectOne(overviewRequest).flush({ ...loaded, user: saved });
    router.detectChanges();

    const reopened = profilePage(router);
    openSettings(router, 'personal');
    expect(accountField(reopened, birthdaySelector).value).toBe('');
    expect(reopened.querySelector('fd-unsaved-changes-bar')).toBeNull();
    http.verify();
});

describe('Profile overview ownership', () => {
    it('waits for the authenticated account before saving a personal field', async () => {
        const account = new Subject<UserProfileOverview | null>();
        const pendingWrite = new Subject<User | null>();
        const { router, update } = await renderProfileAsync({ account });
        const profile = profilePage(router);
        const firstNameSelector = '[data-user-field="firstName"] input';
        update.mockReturnValue(pendingWrite);

        const earlyName = profile.querySelector<HTMLInputElement>(firstNameSelector);
        if (earlyName !== null && !earlyName.disabled && earlyName.closest('[inert]') === null) {
            earlyName.focus();
            typeIntoProfile(earlyName, 'Typed before loading', router);
            earlyName.blur();
            router.detectChanges();
        }
        expect(update).not.toHaveBeenCalled();
        expect(account.observed).toBe(true);

        const loaded = profileOverview({ firstName: 'Loaded name' });
        account.next(loaded);
        account.complete();
        router.detectChanges();
        const name = accountField(openSettings(router, 'personal'), firstNameSelector);
        expect(name.value).toBe('Loaded name');
        expect(accountField(profile, '[data-user-field="height"] input').value).toBe('170');
        expect(avatarUrl(router)).toBe(SAVED_AVATAR_URL);
        expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();

        name.focus();
        typeIntoProfile(name, 'Saved name', router);
        name.blur();
        await vi.waitFor(() => {
            expect(update).toHaveBeenCalledOnce();
        });
        expect(profilePatches(update)).toEqual([{ firstName: 'Saved name' }]);
        pendingWrite.next({ ...loaded.user, firstName: 'Saved name' });
        pendingWrite.complete();
        await expectAutosaveSettledAsync(router);
    });
});

describe('Profile appearance samples', () => {
    it('shows the default samples without saving them on account load or repeated selection', async () => {
        const { router, update, updateAppearance } = await renderProfileAsync();
        const appearance = openSettings(router, 'appearance');
        for (const name of ['ocean', 'classic', 'normal'] as const) {
            const choice = appearanceChoice(appearance, name);
            expect(choice.getAttribute('aria-pressed')).toBe('true');
            choice.click();
            router.detectChanges();
        }
        await expectAutosaveSettledAsync(router);
        expect(updateAppearance).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
    });

    it('previews every sample immediately while saving theme, interface and surface in order', async () => {
        const { router, update, updateAppearance, applyAppearance } = await renderProfileAsync();
        const appearance = openSettings(router, 'appearance');
        const pending = new Subject<User | null>();
        const styled = profileOverview({ theme: 'dark', uiStyle: 'modern' }).user;
        updateAppearance
            .mockReturnValueOnce(pending)
            .mockReturnValueOnce(of(styled))
            .mockReturnValueOnce(of({ ...styled, surfaceStyle: 'glass' }));

        appearanceChoice(appearance, 'dark').click();
        router.detectChanges();
        expect(applyAppearance).toHaveBeenLastCalledWith('dark', 'classic', 'normal');
        appearanceChoice(appearance, 'modern').click();
        router.detectChanges();
        expect(applyAppearance).toHaveBeenLastCalledWith('dark', 'modern', 'normal');
        appearanceChoice(appearance, 'glass').click();
        router.detectChanges();
        expect(applyAppearance).toHaveBeenLastCalledWith('dark', 'modern', 'glass');
        expect(profilePatches(updateAppearance)).toEqual([{ theme: 'dark' }]);
        expect(profilePage(router).querySelector('fd-unsaved-changes-bar')).toBeNull();
        pending.next(profileOverview({ theme: 'dark' }).user);
        await expectAutosaveSettledAsync(router);
        expect(profilePatches(updateAppearance)).toEqual([{ theme: 'dark' }, { uiStyle: 'modern' }, { surfaceStyle: 'glass' }]);
        expect(update).not.toHaveBeenCalled();
        expect(applyAppearance).toHaveBeenLastCalledWith('dark', 'modern', 'glass');
        for (const name of ['dark', 'modern', 'glass'] as const) {
            expect(appearanceChoice(appearance, name).getAttribute('aria-pressed')).toBe('true');
        }
        expect(TestBed.inject(UnsavedChangesService).getHandler()?.hasChanges()).toBe(false);
    });

    it('keeps a newer theme selected when the previous request finishes', async () => {
        const { router, updateAppearance, applyAppearance } = await renderProfileAsync();
        const appearance = openSettings(router, 'appearance');
        const first = new Subject<User | null>();
        const second = new Subject<User | null>();
        updateAppearance.mockReturnValueOnce(first).mockReturnValueOnce(second);
        appearanceChoice(appearance, 'dark').click();
        router.detectChanges();
        appearanceChoice(appearance, 'leaf').click();
        router.detectChanges();
        expect(applyAppearance).toHaveBeenLastCalledWith('leaf', 'classic', 'normal');
        expect(profilePatches(updateAppearance)).toEqual([{ theme: 'dark' }]);
        first.next(profileOverview({ theme: 'dark' }).user);
        await vi.waitFor(() => {
            router.detectChanges();
            expect(profilePatches(updateAppearance)).toEqual([{ theme: 'dark' }, { theme: 'leaf' }]);
        });
        expect(applyAppearance).toHaveBeenLastCalledWith('leaf', 'classic', 'normal');
        expect(appearanceChoice(appearance, 'leaf').getAttribute('aria-pressed')).toBe('true');
        second.next(profileOverview({ theme: 'leaf' }).user);
        await expectAutosaveSettledAsync(router);
        expect(appearanceChoice(appearance, 'dark').getAttribute('aria-pressed')).toBe('false');
    });
});

describe('Profile app preferences autosave', () => {
    it('restores the saved surface on failure and retries only that choice from the toast', async () => {
        const saved = profileOverview({ theme: 'leaf', uiStyle: 'modern', surfaceStyle: 'matte' });
        const { router, update, updateAppearance, applyAppearance } = await renderProfileAsync({ account: of(saved) });
        const toast = TestBed.createComponent(FdUiToastHostComponent);
        const appearance = openSettings(router, 'appearance');
        expect(appearanceChoice(appearance, 'matte').getAttribute('aria-pressed')).toBe('true');
        expect(updateAppearance).not.toHaveBeenCalled();
        const pending = new Subject<User | null>();
        updateAppearance.mockReturnValueOnce(pending).mockReturnValueOnce(of({ ...saved.user, surfaceStyle: 'glass' }));
        appearanceChoice(appearance, 'glass').click();
        router.detectChanges();
        expect(applyAppearance).toHaveBeenLastCalledWith('leaf', 'modern', 'glass');
        pending.error(new Error('Appearance update unavailable'));
        await expectAutosaveSettledAsync(router);
        expect(appearanceChoice(appearance, 'glass').getAttribute('aria-pressed')).toBe('false');
        expect(appearanceChoice(appearance, 'matte').getAttribute('aria-pressed')).toBe('true');
        expect(applyAppearance).toHaveBeenLastCalledWith('leaf', 'modern', 'matte');
        expect(TestBed.inject(UnsavedChangesService).getHandler()?.hasChanges()).toBe(false);

        toast.detectChanges();
        getButton(toast.nativeElement as HTMLElement, 'ERRORS.RETRY').click();
        await expectAutosaveSettledAsync(router);
        expect(profilePatches(updateAppearance)).toEqual([{ surfaceStyle: 'glass' }, { surfaceStyle: 'glass' }]);
        expect(update).not.toHaveBeenCalled();
        expect(appearanceChoice(appearance, 'glass').getAttribute('aria-pressed')).toBe('true');
        expect(applyAppearance).toHaveBeenLastCalledWith('leaf', 'modern', 'glass');
        expect(TestBed.inject(UnsavedChangesService).getHandler()?.hasChanges()).toBe(false);
    });

    it('autosaves the language without committing or overwriting a draft height', async () => {
        installOptionScrolling();
        const { router, update, applyLanguage } = await renderProfileAsync();
        const profile = profilePage(router);
        editMeasurements(router);
        const height = accountField(profile, '[data-user-field="height"] input');
        typeIntoProfile(height, '180', router);
        const locale = openSettings(router, 'locale');
        update.mockReturnValueOnce(of(profileOverview({ language: 'ru' }).user));
        localeChoice(locale, 'ru').click();
        await expectAutosaveSettledAsync(router);
        expect(profilePatches(update)).toEqual([{ language: 'ru' }]);
        expect(applyLanguage).toHaveBeenLastCalledWith('ru');
        expect(height.value).toBe('180');
        expect(getButton(profile, 'USER_MANAGE.METRICS.SAVE').disabled).toBe(false);
        expect(TestBed.inject(UnsavedChangesService).getHandler()?.hasChanges()).toBe(true);

        getButton(profile, 'USER_MANAGE.METRICS.CANCEL').click();
        router.detectChanges();
        expect(localeChoice(locale, 'ru').getAttribute('aria-pressed')).toBe('true');
        expect(TestBed.inject(UnsavedChangesService).getHandler()?.hasChanges()).toBe(false);
        expect(update).toHaveBeenCalledOnce();
    });
});

describe('Profile height editing', () => {
    it('reflects a cleared metric height in both formats and saves the optional value', async () => {
        installOptionScrolling();
        const { router, update } = await renderProfileAsync();
        const profile = profilePage(router);
        editMeasurements(router);
        openSettings(router, 'locale');
        const height = accountField(profile, '[data-user-field="height"] input');
        expect(height.value).toBe('170');
        typeIntoProfile(height, '', router);

        await chooseProfileUnitsAsync(router, update, 'imperial');
        const parts = Array.from(profile.querySelectorAll<HTMLInputElement>('.profile-comparison__imperial-height input'));
        expect(parts.map(part => part.value)).toEqual(['', '']);
        await chooseProfileUnitsAsync(router, update, 'metric');
        expect(accountField(profile, '[data-user-field="height"] input').value).toBe('');

        const saved = profileOverview();
        delete saved.user.heightCm;
        update.mockReturnValueOnce(of(saved.user));
        getButton(profile, 'USER_MANAGE.METRICS.SAVE').click();
        await vi.waitFor(() => {
            router.detectChanges();
            expect(profile.querySelector('[data-profile-edit] button')).toBeInstanceOf(HTMLButtonElement);
            expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
        });
        expect(update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ heightCm: null }));
    });
});

describe('Profile unfinished metric height drafts', () => {
    it('restores the saved height on discard and treats a later intentional clear as empty', async () => {
        const { router, update } = await renderProfileAsync();
        const profile = profilePage(router);
        editMeasurements(router);
        const height = accountField(profile, '[data-user-field="height"] input');
        expect(height.value).toBe('170');
        typeIntoProfile(height, '180', router);

        typeUnfinishedProfileHeight(height, router);
        expect(height.getAttribute('aria-invalid')).toBe('true');
        getButton(profile, 'USER_MANAGE.METRICS.SAVE').click();
        router.detectChanges();
        expect(update).not.toHaveBeenCalled();

        getButton(profile, 'USER_MANAGE.METRICS.CANCEL').click();
        router.detectChanges();
        expect(height.value).toBe('170');
        expect(height.getAttribute('aria-invalid')).toBeNull();
        expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
        editMeasurements(router);

        typeUnfinishedProfileHeight(height, router);
        typeIntoProfile(height, '', router);
        expect(height.getAttribute('aria-invalid')).toBeNull();
        const saved = profileOverview();
        delete saved.user.heightCm;
        update.mockReturnValueOnce(of(saved.user));
        getButton(profile, 'USER_MANAGE.METRICS.SAVE').click();
        await vi.waitFor(() => {
            router.detectChanges();
            expect(profile.querySelector('[data-profile-edit] button')).toBeInstanceOf(HTMLButtonElement);
            expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
        });
        expect(update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ heightCm: null }));
    });

    it('preserves the canonical height and clears the hidden draft when changing units', async () => {
        installOptionScrolling();
        const { router, update } = await renderProfileAsync();
        const profile = profilePage(router);
        editMeasurements(router);
        openSettings(router, 'locale');
        const height = accountField(profile, '[data-user-field="height"] input');
        typeUnfinishedProfileHeight(height, router);

        localeChoice(profile, 'metric').click();
        expect(height.getAttribute('aria-invalid')).toBe('true');
        expect(getButton(profile, 'USER_MANAGE.METRICS.SAVE').disabled).toBe(false);
        expect(update).not.toHaveBeenCalled();
        await chooseProfileUnitsAsync(router, update, 'imperial');
        const feet = accountField(profile, '.profile-comparison__imperial-height fd-ui-input:first-child input');
        const inches = accountField(profile, '.profile-comparison__imperial-height fd-ui-input:last-child input');
        expect([feet.value, inches.value]).toEqual(['5', '6.9']);
        expect(inches.getAttribute('aria-invalid')).toBeNull();
        expect(getButton(profile, 'USER_MANAGE.METRICS.SAVE').disabled).toBe(true);
        await chooseProfileUnitsAsync(router, update, 'metric');
        expect(accountField(profile, '[data-user-field="height"] input').value).toBe('170');
        expect(update).not.toHaveBeenCalled();
    });
});

describe('Profile unfinished imperial height drafts', () => {
    it('requires both invalid parts to be corrected and submits the replacement canonical height', async () => {
        installOptionScrolling();
        const { router, update } = await renderProfileAsync({ account: of(profileOverview({ measurementSystem: 'imperial' })) });
        const profile = profilePage(router);
        editMeasurements(router);
        const feet = accountField(profile, '.profile-comparison__imperial-height fd-ui-input:first-child input');
        const inches = accountField(profile, '.profile-comparison__imperial-height fd-ui-input:last-child input');
        typeUnfinishedProfileHeight(feet, router);
        typeUnfinishedProfileHeight(inches, router);
        expect(feet.getAttribute('aria-invalid')).toBe('true');
        expect(inches.getAttribute('aria-invalid')).toBe('true');

        typeIntoProfile(feet, '5', router);
        expect(feet.getAttribute('aria-invalid')).toBeNull();
        expect(inches.getAttribute('aria-invalid')).toBe('true');
        const save = getButton(profile, 'USER_MANAGE.METRICS.SAVE');
        save.click();
        router.detectChanges();
        expect(update).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(inches);

        typeIntoProfile(inches, '8', router);
        expect(inches.getAttribute('aria-invalid')).toBeNull();
        const canonicalHeight = 172.7;
        update.mockReturnValueOnce(of(profileOverview({ heightCm: canonicalHeight }).user));
        save.click();
        await vi.waitFor(() => {
            router.detectChanges();
            expect(profile.querySelector('[data-profile-edit] button')).toBeInstanceOf(HTMLButtonElement);
            expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
        });
        expect(update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ heightCm: canonicalHeight }));
    });
});

function typeUnfinishedProfileHeight(input: HTMLInputElement, router: RouterTestingHarness): void {
    const draft = vi.spyOn(input.validity, 'badInput', 'get').mockReturnValue(true);
    typeIntoProfile(input, '', router);
    draft.mockRestore();
}

describe('Profile height error focus', () => {
    const imperialHeight = '.profile-comparison__imperial-height';

    it.each([
        { system: 'metric', selector: '[data-user-field="height"] input', invalid: '301', corrected: '180', canonical: 180 },
        {
            system: 'imperial',
            selector: `${imperialHeight} fd-ui-input:first-child input`,
            invalid: '10',
            corrected: '6',
            canonical: 182.9,
        },
    ])('focuses the invalid $system height when Save is pressed and submits the corrected height', async options => {
        installOptionScrolling();
        const measurementSystem = options.system === 'imperial' ? 'imperial' : 'metric';
        const { router, update } = await renderProfileAsync({ account: of(profileOverview({ measurementSystem })) });
        const profile = profilePage(router);
        editMeasurements(router);
        const height = accountField(profile, options.selector);
        typeIntoProfile(height, options.invalid, router);
        expect(height.getAttribute('aria-invalid')).toBe('true');
        const description = height.getAttribute('aria-describedby');
        const descriptions = description?.split(/\s+/u).map(id => document.getElementById(id)?.textContent) ?? [];
        expect(descriptions).toContainEqual(expect.stringContaining('USER_MANAGE.HEIGHT_INVALID'));

        const save = getButton(profile, 'USER_MANAGE.METRICS.SAVE');
        save.focus();
        expect(document.activeElement).toBe(save);
        save.click();
        router.detectChanges();
        expect(update).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(height);

        typeIntoProfile(height, options.corrected, router);
        if (options.system === 'imperial') {
            const inches = accountField(profile, `${imperialHeight} fd-ui-input:last-child input`);
            typeIntoProfile(inches, '0', router);
            expect(inches.getAttribute('aria-invalid')).toBeNull();
        }
        expect(height.getAttribute('aria-invalid')).toBeNull();
        update.mockReturnValueOnce(of(profileOverview({ heightCm: options.canonical }).user));
        save.click();
        await vi.waitFor(() => {
            router.detectChanges();
            expect(profile.querySelector('[data-profile-edit] button')).toBeInstanceOf(HTMLButtonElement);
            expect(profile.querySelector('fd-unsaved-changes-bar')).toBeNull();
        });
        expect(update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ heightCm: options.canonical }));
    });
});

describe('Profile password setup and replacement', () => {
    const oldPassword = 'fixture-old-password-17';
    const newPassword = 'fixture-new-password-28';

    it.each([
        {
            hasPassword: true,
            action: 'USER_MANAGE.CHANGE_PASSWORD',
            submit: 'USER_MANAGE.CHANGE_PASSWORD_SAVE',
            error: 'USER_MANAGE.CHANGE_PASSWORD_ERROR',
            fields: [oldPassword, newPassword, newPassword],
        },
        {
            hasPassword: false,
            action: 'USER_MANAGE.SET_PASSWORD',
            submit: 'USER_MANAGE.SET_PASSWORD_SAVE',
            error: 'USER_MANAGE.SET_PASSWORD_ERROR',
            fields: [newPassword, newPassword],
        },
    ])(
        'can retry $action after a rejected request and reaches sign-in after success',
        async ({ hasPassword, action, submit, error, fields }) => {
            const change = vi.fn<UserFacade['changePassword']>().mockReturnValueOnce(of(false)).mockReturnValue(of(true));
            const set = vi.fn<UserFacade['setPassword']>().mockReturnValueOnce(of(false)).mockReturnValue(of(true));
            const logout = vi.fn<AuthService['onLogoutAsync']>().mockResolvedValue(undefined);
            const { router } = await renderProfileAsync({
                account: of(profileOverview({ hasPassword })),
                providers: [
                    { provide: UserFacade, useValue: { changePassword: change, setPassword: set } },
                    { provide: AuthService, useValue: { ...profileRoleChecks, onLogoutAsync: logout } },
                ],
            });
            const dialog = openProfilePasswordDialog(router, action);
            const inputs = Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="password"]'));
            expect(inputs).toHaveLength(fields.length);
            for (const [index, input] of inputs.entries()) {
                typeIntoProfile(input, requiredItem(fields, index), router);
            }
            const submitButton = dialog.querySelector('button[type="submit"]');
            if (!(submitButton instanceof HTMLButtonElement)) {
                throw new Error('Expected the password submit action');
            }
            expect(submitButton.textContent).toContain(submit);
            submitButton.click();
            await vi.waitFor(() => {
                TestBed.tick();
                expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(error);
            });
            const target = hasPassword ? change : set;
            const unused = hasPassword ? set : change;
            const request = hasPassword ? { currentPassword: oldPassword, newPassword } : { newPassword };
            expect(target).toHaveBeenCalledExactlyOnceWith(request);
            expect(unused).not.toHaveBeenCalled();
            expect(inputs.map(input => input.value)).toEqual(fields);
            expect(logout).not.toHaveBeenCalled();

            submitButton.click();
            const success = await vi.waitFor(() => {
                TestBed.tick();
                return profilePasswordSuccessButton();
            });
            expect(target.mock.calls).toEqual([[request], [request]]);
            success.click();
            await vi.waitFor(() => {
                expect(logout).toHaveBeenCalledExactlyOnceWith(true);
            });
        },
    );
});

describe('Profile password draft ownership', () => {
    it('discards an unsubmitted password draft on leaving Profile and starts blank on return', async () => {
        vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
        const change = vi.fn<UserFacade['changePassword']>().mockReturnValue(of(false));
        const logout = vi.fn<AuthService['onLogoutAsync']>().mockResolvedValue(undefined);
        const { router } = await renderProfileAsync({
            providers: [
                { provide: UserFacade, useValue: { changePassword: change } },
                { provide: AuthService, useValue: { ...profileRoleChecks, onLogoutAsync: logout } },
            ],
        });
        const action = 'USER_MANAGE.CHANGE_PASSWORD';
        const dialog = openProfilePasswordDialog(router, action);
        const input = accountField(dialog, 'input[type="password"]');
        const draft = 'unsaved-fixture-password';
        typeIntoProfile(input, draft, router);
        expect(input.value).toBe(draft);

        await router.navigateByUrl(OTHER_URL, OtherPageComponent);
        expect(TestBed.inject(Router).url).toBe(OTHER_URL);
        expect(router.routeNativeElement?.textContent).toContain('Another page');
        expect(dialog.isConnected).toBe(false);
        expect(document.querySelector('fd-change-password-dialog')).toBeNull();

        await router.navigateByUrl(PROFILE_URL);
        const reopened = openProfilePasswordDialog(router, action);
        expect(reopened).not.toBe(dialog);
        expect(accountField(reopened, 'input[type="password"]').value).toBe('');
        expect(change).not.toHaveBeenCalled();
        expect(logout).not.toHaveBeenCalled();
    });
});

describe('Profile password submission after leaving', () => {
    it.each([
        { scenario: 'completes an already submitted change and requests sign-in', saved: true },
        { scenario: 'discards a rejected password change after the owner has left', saved: false },
    ])('$scenario', async ({ saved }) => {
        vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
        const pending = new Subject<boolean>();
        const change = vi.fn<UserFacade['changePassword']>().mockReturnValue(pending);
        const logout = vi.fn<AuthService['onLogoutAsync']>().mockResolvedValue(undefined);
        const { router } = await renderProfileAsync({
            providers: [
                { provide: UserFacade, useValue: { changePassword: change } },
                { provide: AuthService, useValue: { ...profileRoleChecks, onLogoutAsync: logout } },
            ],
        });
        const dialog = openProfilePasswordDialog(router, 'USER_MANAGE.CHANGE_PASSWORD');
        const inputs = Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="password"]'));
        const fields = ['current-fixture-password', 'new-fixture-password', 'new-fixture-password'];
        expect(inputs).toHaveLength(fields.length);
        for (const [index, field] of inputs.entries()) {
            typeIntoProfile(field, requiredItem(fields, index), router);
        }
        const submit = dialog.querySelector<HTMLButtonElement>('button[type="submit"]');
        if (submit === null) {
            throw new Error('Expected the password submit action');
        }
        submit.click();
        await vi.waitFor(() => {
            expect(change).toHaveBeenCalledExactlyOnceWith({ currentPassword: fields[0], newPassword: fields[1] });
        });

        await router.navigateByUrl(OTHER_URL, OtherPageComponent);
        expect(pending.observed).toBe(true);
        expect(logout).not.toHaveBeenCalled();

        pending.next(saved);
        pending.complete();
        if (!saved) {
            await vi.waitFor(() => {
                TestBed.tick();
                expect(dialog.isConnected).toBe(false);
            });
            expect(TestBed.inject(Router).url).toBe(OTHER_URL);
            expect(document.querySelector('fd-user-manage-password-success-dialog')).toBeNull();
            expect(logout).not.toHaveBeenCalled();
            return;
        }
        const success = await vi.waitFor(() => {
            TestBed.tick();
            return profilePasswordSuccessButton();
        });
        success.click();
        await vi.waitFor(() => {
            expect(logout).toHaveBeenCalledExactlyOnceWith(true);
        });
        expect(dialog.isConnected).toBe(false);
    });
});

type ProfileGoogleLinkFixture = {
    credential: string;
    pending: Subject<User>;
    linked: User;
    connect: Mock<AuthService['linkGoogle']>;
    router: RouterTestingHarness;
    update: ProfileFixture['update'];
    profile: HTMLElement;
    security: Element;
    google: HTMLButtonElement;
    http: HttpTestingController;
    toastMessages: () => string[];
};

async function setupProfileGoogleLinkAsync(): Promise<ProfileGoogleLinkFixture> {
    const originalClientId = environment.googleClientId;
    environment.googleClientId = 'fixture-profile-google-client';
    onTestFinished(() => {
        environment.googleClientId = originalClientId;
    });
    const credential = 'synthetic-profile-google-response';
    const googleLabel = 'Connect test Google account';
    const initializeAsync = vi.fn<GoogleIdentityService['initializeAsync']>().mockResolvedValue(undefined);
    const renderButton: GoogleIdentityService['renderButton'] = host => {
        const link = document.createElement('button');
        link.type = 'button';
        link.textContent = googleLabel;
        link.addEventListener('click', () => {
            initializeAsync.mock.lastCall?.[0].callback(credential);
        });
        host.replaceChildren(link);
    };
    const pending = new Subject<User>();
    const account = profileOverview({ hasGoogleIdentity: false });
    const linked = { ...account.user, hasGoogleIdentity: true };
    const connect = vi.fn<AuthService['linkGoogle']>().mockReturnValueOnce(pending).mockReturnValueOnce(of(linked));
    const { router, update } = await renderProfileAsync({
        account: of(account),
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: GoogleIdentityService, useValue: { initializeAsync, renderButton } },
            { provide: AuthService, useValue: { ...profileRoleChecks, linkGoogle: connect } },
        ],
    });
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(request => request.method === 'GET' && request.url === `${environment.apiUrls.auth}/sessions`).flush([]);
    const profile = profilePage(router);
    const security = openSettings(router, 'security').querySelector('fd-user-manage-security-card');
    const connectButton = security?.querySelector('[data-testid="google-link"] button');
    if (security === null || !(connectButton instanceof HTMLButtonElement)) {
        throw new Error('Expected the rendered profile Google connection action');
    }
    expect(initializeAsync).not.toHaveBeenCalled();
    connectButton.click();
    const google = await vi.waitFor(() => {
        router.detectChanges();
        return getButton(security, googleLabel);
    });

    const toast = TestBed.createComponent(FdUiToastHostComponent);
    const toastMessages = (): string[] => {
        toast.detectChanges();
        const root = toast.nativeElement as HTMLElement;
        return Array.from(root.querySelectorAll('.fd-ui-toast-host__message'), message => message.textContent.trim());
    };
    return { credential, pending, linked, connect, router, update, profile, security, google, http, toastMessages };
}

describe('Profile Google connection', () => {
    it('deduplicates the open connection request and keeps the rendered Google control available for retry', async () => {
        const { credential, pending, connect, update, profile, router, security, google, http, toastMessages } =
            await setupProfileGoogleLinkAsync();

        google.click();
        google.click();
        router.detectChanges();
        expect(connect).toHaveBeenCalledExactlyOnceWith(credential);
        expect(google.closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true');

        pending.error(new Error('Connection unavailable'));
        router.detectChanges();
        expect(profile.querySelector('.user-manage__form > .user-manage__error')?.textContent).toContain('USER_MANAGE.GOOGLE_LINK_ERROR');
        expect(google.closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('false');
        expect(security.querySelector('[data-testid="google-link"] button')?.getAttribute('aria-expanded')).toBe('true');
        expect(toastMessages()).toContain('USER_MANAGE.GOOGLE_LINK_ERROR');

        google.click();
        router.detectChanges();
        expect(connect.mock.calls).toEqual([[credential], [credential]]);
        expect(google.isConnected).toBe(false);
        expect(security.textContent).toContain('USER_MANAGE.GOOGLE_CONNECTED_AS');
        expect(toastMessages()).toContain('USER_MANAGE.GOOGLE_LINK_SUCCESS');
        expect(profile.querySelector('.user-manage__form > .user-manage__error')).toBeNull();
        expect(update).not.toHaveBeenCalled();
        http.verify();
    });

    it.each(['success', 'failure'] as const)('keeps a late Google link %s out of the new page', async outcome => {
        const { credential, pending, linked, connect, router, profile, google, http, toastMessages } = await setupProfileGoogleLinkAsync();
        expect(toastMessages()).toEqual([]);
        google.click();
        expect(connect).toHaveBeenCalledExactlyOnceWith(credential);
        expect(pending.observed).toBe(true);

        await router.navigateByUrl(OTHER_URL, OtherPageComponent);
        expect(profile.isConnected).toBe(false);
        expect(TestBed.inject(Router).url).toBe(OTHER_URL);
        expect(pending.observed).toBe(true);

        if (outcome === 'success') {
            pending.next(linked);
            pending.complete();
        } else {
            pending.error(new Error('Connection unavailable'));
        }
        expect(connect).toHaveBeenCalledExactlyOnceWith(credential);
        expect(TestBed.inject(Router).url).toBe(OTHER_URL);
        expect(toastMessages()).toEqual([]);
        http.verify();
    });
});

function openProfilePasswordDialog(router: RouterTestingHarness, action: string): HTMLElement {
    const method = openSettings(router, 'security').querySelector('fd-user-manage-password-method');
    if (!(method instanceof HTMLElement)) {
        throw new Error('Expected the password controls in the security settings');
    }
    getButton(method, action).click();
    TestBed.tick();
    const dialog = document.querySelector('fd-change-password-dialog');
    if (!(dialog instanceof HTMLElement)) {
        throw new Error('Expected the profile password form');
    }
    return dialog;
}

function profilePasswordSuccessButton(): HTMLButtonElement {
    const modal = document.querySelector('fd-user-manage-password-success-dialog');
    const button = Array.from(modal?.querySelectorAll('button') ?? []).find(element =>
        element.textContent.includes('USER_MANAGE.PASSWORD_SUCCESS_OK'),
    );
    if (button === undefined) {
        throw new Error('Expected the password success action');
    }
    return button;
}

describe('Profile Telegram disconnect with unavailable browser history', () => {
    it('keeps a visible confirmation connected to the profile when the browser rejects its history entry', async () => {
        const account = profileOverview({ hasTelegramIdentity: true, hasGoogleIdentity: false });
        const result = new Subject<User>();
        const disconnect = vi.fn<AuthService['disconnectTelegram']>().mockReturnValue(result);
        const { router } = await renderProfileAsync({
            account: of(account),
            providers: [{ provide: AuthService, useValue: { ...profileRoleChecks, disconnectTelegram: disconnect } }],
        });
        const { connection, trigger } = revealProfileTelegramControls(router);
        expect(trigger.disabled).toBe(false);

        const dialogSelector = 'fd-telegram-disconnect-dialog';
        let mountedAtHistoryWrite = false;
        const pushHistory = vi.spyOn(window.history, 'pushState').mockImplementationOnce(() => {
            mountedAtHistoryWrite = document.querySelector(dialogSelector)?.isConnected === true;
            throw new DOMException('The browser rejected the dialog history entry', 'SecurityError');
        });
        trigger.click();
        TestBed.tick();

        expect(pushHistory).toHaveBeenCalledOnce();
        expect(pushHistory.mock.calls[0]?.[1]).toBe('');
        expect(pushHistory.mock.calls[0]?.[2]).toBe(window.location.href);
        const dialog = document.querySelector(dialogSelector);
        const password = dialog?.querySelector<HTMLInputElement>('input[autocomplete="current-password"]');
        if (dialog === null || password === null || password === undefined) {
            throw new Error('Expected the mounted Telegram confirmation');
        }
        expect(disconnect).not.toHaveBeenCalled();
        const beforeConfirmation = { disabled: trigger.disabled, ...profileTelegramConnectionState(connection) };

        password.value = 'current-password-fixture';
        password.dispatchEvent(new Event('input', { bubbles: true }));
        TestBed.tick();
        const confirm = getButton(dialog, 'USER_MANAGE.TELEGRAM_UNLINK');
        expect(confirm.disabled).toBe(false);
        confirm.click();
        expect(disconnect).toHaveBeenCalledExactlyOnceWith(account.user.id, { password: 'current-password-fixture' });
        expect(result.observed).toBe(true);
        result.next({ ...account.user, hasTelegramIdentity: false });
        result.complete();
        await router.fixture.whenStable();
        router.detectChanges();

        expect(dialog.isConnected).toBe(false);
        expect(TestBed.inject(Router).url).toBe(PROFILE_URL);
        expect({
            mountedAtHistoryWrite,
            beforeConfirmation,
            afterConfirmation: profileTelegramConnectionState(connection),
        }).toEqual({
            mountedAtHistoryWrite: true,
            beforeConfirmation: { disabled: true, status: 'USER_MANAGE.METHOD_CONNECTED', alert: null },
            afterConfirmation: { status: 'AUTH.TELEGRAM.LINK', alert: null },
        });
    });
});

function revealProfileTelegramControls(router: RouterTestingHarness): { connection: Element; trigger: HTMLButtonElement } {
    const connection = openSettings(router, 'security').querySelector('fd-user-manage-telegram-connection');
    if (!(connection instanceof HTMLElement)) {
        throw new Error('Expected the Telegram controls in the security settings');
    }
    return { connection, trigger: getButton(connection, 'USER_MANAGE.TELEGRAM_UNLINK') };
}

function profileTelegramConnectionState(connection: Element): { status: string | null; alert: string | null } {
    return {
        status:
            connection.querySelector('.user-manage__connection-status')?.textContent.trim() ??
            connection.querySelector('button')?.getAttribute('aria-label') ??
            null,
        alert: connection.querySelector('[role="alert"]')?.textContent.trim() ?? null,
    };
}

describe('Profile while a legacy Telegram disconnect is pending', () => {
    it('keeps the connected account and the pending attempt when viewing the same profile', async () => {
        const account = profileOverview({ hasTelegramIdentity: true });
        const key = 'fooddiary.telegram.unlink';
        const stateLength = 43;
        const attemptTtlMs = 300_000;
        const attempt = JSON.stringify({
            userId: account.user.id,
            state: 's'.repeat(stateLength),
            expiresAt: Date.now() + attemptTtlMs,
            errorKey: null,
        });
        window.sessionStorage.setItem(key, attempt);
        onTestFinished(() => {
            window.sessionStorage.removeItem(key);
        });
        const complete = vi.fn<AuthService['completeTelegramUnlink']>();
        const { router } = await renderProfileAsync({
            account: of(account),
            providers: [
                {
                    provide: AuthService,
                    useValue: {
                        ...profileRoleChecks,
                        getUserId: (): User['id'] => account.user.id,
                        completeTelegramUnlink: complete,
                    },
                },
                { provide: TelegramUnlinkFlowService, useClass: TelegramUnlinkFlowService },
                { provide: BrowserStorageService, useClass: BrowserStorageService },
            ],
        });

        const connection = openSettings(router, 'security').querySelector('fd-user-manage-telegram-connection');
        expect(connection?.textContent).toContain('USER_MANAGE.METHOD_CONNECTED');
        expect(connection?.querySelector('.user-manage__method-feedback')).toBeNull();
        expect(window.sessionStorage.getItem(key)).toBe(attempt);
        expect(complete).not.toHaveBeenCalled();
    });
});

describe('Profile backup email handoff', () => {
    const backupEmail = 'backup@example.test';
    const miniAppProof = 'fixture-mini-app-proof';

    it.each(['browser', 'mini-app'] as const)('keeps the backup email request on the active profile in %s', async mode => {
        const proof = mode === 'mini-app' ? miniAppProof : null;
        const pendingInitialization = new Subject<void>();
        const initialization = firstValueFrom(pendingInitialization);
        const initialize = vi
            .fn<TelegramWebAppService['initializeAsync']>()
            .mockReturnValueOnce(initialization)
            .mockResolvedValue(undefined);
        const send = vi.fn<AuthService['requestTelegramBackupEmail']>().mockReturnValue(of(void 0));
        const startReauthentication = vi.fn<TelegramBackupEmailFlowService['startAsync']>().mockResolvedValue(undefined);
        const markSent = vi.fn<TelegramBackupEmailFlowService['markSent']>();
        const { router, update } = await renderProfileAsync({
            account: of(profileOverview({ email: null, isEmailConfirmed: false, hasPassword: false, hasTelegramIdentity: true })),
            providers: [
                { provide: AuthService, useValue: { ...profileRoleChecks, requestTelegramBackupEmail: send } },
                { provide: TelegramWebAppService, useValue: { initializeAsync: initialize, getInitData: (): string | null => proof } },
                {
                    provide: TelegramBackupEmailFlowService,
                    useValue: { read: (): null => null, startAsync: startReauthentication, markSent },
                },
            ],
        });

        requestBackupEmail(router, backupEmail);
        expect(initialize).toHaveBeenCalledOnce();
        expect(send).not.toHaveBeenCalled();
        expect(startReauthentication).not.toHaveBeenCalled();
        await router.navigateByUrl(OTHER_URL, OtherPageComponent);

        pendingInitialization.next();
        pendingInitialization.complete();
        await initialization;
        await router.fixture.whenStable();
        expect(profilePage(router).textContent).toContain('Another page');
        expect(send).not.toHaveBeenCalled();
        expect(startReauthentication).not.toHaveBeenCalled();
        expect(markSent).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();

        await router.navigateByUrl(PROFILE_URL);
        requestBackupEmail(router, backupEmail);
        await vi.waitFor(() => {
            if (proof === null) {
                expect(startReauthentication).toHaveBeenCalledExactlyOnceWith(backupEmail);
                expect(send).not.toHaveBeenCalled();
            } else {
                expect(send).toHaveBeenCalledExactlyOnceWith(backupEmail, proof);
                expect(markSent).toHaveBeenCalledExactlyOnceWith(backupEmail);
                expect(startReauthentication).not.toHaveBeenCalled();
            }
        });
    });
});

const MINI_APP_BACKUP_EMAIL = 'profile-backup@example.test';
const MINI_APP_INIT_DATA = 'synthetic-mini-app-proof';
const MINI_APP_BACKUP_RECEIPT = 'fooddiary.telegram.backup-email';

async function renderMiniAppBackupEmailProfileAsync(): Promise<{
    router: RouterTestingHarness;
    http: HttpTestingController;
    auth: AuthService;
}> {
    const account = profileOverview({ email: null, isEmailConfirmed: false, hasPassword: false, hasTelegramIdentity: true });
    vi.stubGlobal('Telegram', { WebApp: { initData: MINI_APP_INIT_DATA } });
    onTestFinished(() => {
        window.localStorage.clear();
        window.sessionStorage.clear();
    });
    const { router } = await renderProfileAsync({
        account: of(account),
        additionalRoutes: [{ path: '', component: OtherPageComponent }],
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: AuthService, useClass: AuthService },
            { provide: TelegramWebAppService, useClass: TelegramWebAppService },
            { provide: TelegramBackupEmailFlowService, useClass: TelegramBackupEmailFlowService },
            { provide: BrowserStorageService, useClass: BrowserStorageService },
            {
                provide: LocalizationService,
                useValue: {
                    getCurrentLanguage: (): string => 'en',
                    applyLanguagePreferenceAsync: vi.fn().mockResolvedValue(undefined),
                    clearStoredLanguage: vi.fn(),
                },
            },
        ],
    });
    const http = TestBed.inject(HttpTestingController);
    const auth = TestBed.inject(AuthService);
    http.expectOne({ method: 'GET', url: `${environment.apiUrls.auth}/sessions?page=1&limit=100` }).flush([]);
    auth.acceptExternalAuthentication({ user: account.user, sessionId: 'mini-app-session', roles: ['User'] });
    expect(auth.getUserId()).toBe(account.user.id);
    return { router, http, auth };
}

async function expectMiniAppBackupEmailRequestAsync(http: HttpTestingController): Promise<TestRequest> {
    await vi.dynamicImportSettled();
    const backup = http.expectOne({ method: 'POST', url: `${environment.apiUrls.auth}/telegram/backup-email` });
    expect(backup.request.body).toEqual({ email: MINI_APP_BACKUP_EMAIL, initData: MINI_APP_INIT_DATA });
    return backup;
}

describe('Profile Mini App backup email ownership', () => {
    it('does not recreate the Mini App backup email receipt after sign-out and Profile teardown', async () => {
        const { router, http, auth } = await renderMiniAppBackupEmailProfileAsync();
        const profile = profilePage(router);
        requestBackupEmail(router, MINI_APP_BACKUP_EMAIL);
        const backup = await expectMiniAppBackupEmailRequestAsync(http);

        const leaving = auth.onLogoutAsync(true);
        const logout = await vi.waitFor(() => http.expectOne({ method: 'POST', url: `${environment.apiUrls.auth}/logout` }));
        expect(auth.getUserId()).toBeNull();
        logout.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await leaving;
        expect(TestBed.inject(Router).url).toBe('/?auth=login');
        expect(profile.isConnected).toBe(false);
        expect(window.sessionStorage.getItem(MINI_APP_BACKUP_RECEIPT)).toBeNull();
        expect(backup.cancelled).toBe(false);

        backup.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await router.fixture.whenStable();

        http.verify();
        expect(window.sessionStorage.getItem(MINI_APP_BACKUP_RECEIPT)).toBeNull();
    });

    it('restores a confirmed Mini App backup email receipt after ordinary navigation in the same session', async () => {
        const { router, http, auth } = await renderMiniAppBackupEmailProfileAsync();
        const currentOwner = auth.getUserId();
        requestBackupEmail(router, MINI_APP_BACKUP_EMAIL);
        const backup = await expectMiniAppBackupEmailRequestAsync(http);
        await router.navigateByUrl(OTHER_URL, OtherPageComponent);
        expect(auth.getUserId()).toBe(currentOwner);
        backup.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await router.fixture.whenStable();

        await router.navigateByUrl(PROFILE_URL);
        http.expectOne({ method: 'GET', url: `${environment.apiUrls.auth}/sessions?page=1&limit=100` }).flush([]);
        const widget = openSettings(router, 'security').querySelector<HTMLElement>('fd-user-manage-backup-email');
        if (widget === null) {
            throw new Error('Expected the returned backup email settings');
        }
        expect(accountField(widget, 'input[type="email"]').value).toBe(MINI_APP_BACKUP_EMAIL);
        expect(widget.querySelector('[role="status"]')?.textContent).toContain('USER_MANAGE.BACKUP_EMAIL_SENT');
        http.verify();
    });

    it('keeps a remounted profile request active when the old backup email request fails', async () => {
        const { router, http, auth } = await renderMiniAppBackupEmailProfileAsync();
        const currentOwner = auth.getUserId();
        const originalProfile = profilePage(router);
        requestBackupEmail(router, MINI_APP_BACKUP_EMAIL);
        const obsolete = await expectMiniAppBackupEmailRequestAsync(http);

        await router.navigateByUrl(OTHER_URL, OtherPageComponent);
        await router.navigateByUrl(PROFILE_URL);
        http.expectOne({ method: 'GET', url: `${environment.apiUrls.auth}/sessions?page=1&limit=100` }).flush([]);
        expect(originalProfile.isConnected).toBe(false);
        expect(auth.getUserId()).toBe(currentOwner);
        const profile = profilePage(router);
        const widget = profile.querySelector('fd-user-manage-backup-email');
        if (widget === null) {
            throw new Error('Expected the remounted backup email settings');
        }
        requestBackupEmail(router, MINI_APP_BACKUP_EMAIL);
        const current = await expectMiniAppBackupEmailRequestAsync(http);
        expect(obsolete.cancelled).toBe(false);

        obsolete.flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service Unavailable' });
        await router.fixture.whenStable();
        router.detectChanges();

        expect(getButton(widget, 'USER_MANAGE.BACKUP_EMAIL_SEND').getAttribute('aria-busy')).toBe('true');
        expect(profile.querySelector('.user-manage__error [role="alert"]')).toBeNull();
        expect(window.sessionStorage.getItem(MINI_APP_BACKUP_RECEIPT)).toBeNull();
        expect(current.cancelled).toBe(false);

        current.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await vi.waitFor(() => {
            router.detectChanges();
            expect(widget.querySelector('[role="status"]')?.textContent).toContain('USER_MANAGE.BACKUP_EMAIL_SENT');
        });
        http.verify();
    });
});

it('unlocks the Mini App backup email form after a live server failure and shows the confirmed retry', async () => {
    const { router, http } = await renderMiniAppBackupEmailProfileAsync();
    requestBackupEmail(router, MINI_APP_BACKUP_EMAIL);
    const failed = await expectMiniAppBackupEmailRequestAsync(http);
    const profile = profilePage(router);
    const widget = profile.querySelector('fd-user-manage-backup-email');
    if (widget === null) {
        throw new Error('Expected the mounted backup email settings');
    }
    router.detectChanges();
    const send = getButton(widget, 'USER_MANAGE.BACKUP_EMAIL_SEND');
    expect(send.getAttribute('aria-busy')).toBe('true');
    failed.flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service Unavailable' });
    const error = '.user-manage__form > .user-manage__error [role="alert"]';
    await vi.waitFor(() => {
        router.detectChanges();
        expect(profile.querySelector(error)?.textContent).toContain('USER_MANAGE.BACKUP_EMAIL_ERROR');
    });
    expect(send.disabled).toBe(false);
    expect(window.sessionStorage.getItem(MINI_APP_BACKUP_RECEIPT)).toBeNull();

    send.click();
    const retry = await expectMiniAppBackupEmailRequestAsync(http);
    retry.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
    await vi.waitFor(() => {
        router.detectChanges();
        expect(widget.querySelector('[role="status"]')?.textContent).toContain('USER_MANAGE.BACKUP_EMAIL_SENT');
    });
    expect(profile.querySelector(error)).toBeNull();
    expect(getButton(widget, 'USER_MANAGE.BACKUP_EMAIL_RESEND').disabled).toBe(true);
    http.verify();
});

describe('Profile backup email when browser session storage is unavailable', () => {
    it('shows the failed handoff without opening Telegram and allows retry after storage returns', async () => {
        const backupEmail = 'backup@example.test';
        const stateLength = 43;
        const state = 's'.repeat(stateLength);
        const authorizationUrl = `https://oauth.telegram.org/auth?state=${state}`;
        const account = profileOverview({ email: null, isEmailConfirmed: false, hasPassword: false, hasTelegramIdentity: true });
        const start = vi.fn<AuthService['startTelegramBackupEmail']>().mockReturnValue(of({ authorizationUrl }));
        const initialize = vi.fn<TelegramWebAppService['initializeAsync']>().mockResolvedValue(undefined);
        const open = vi.spyOn(window, 'open').mockReturnValue(null);
        const browserStorage = window.sessionStorage;
        let storageBlocked = true;
        vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
            if (storageBlocked) {
                throw new DOMException('Session storage denied', 'SecurityError');
            }
            return browserStorage;
        });
        const { router, update } = await renderProfileAsync({
            account: of(account),
            providers: [
                {
                    provide: AuthService,
                    useValue: {
                        ...profileRoleChecks,
                        getUserId: (): User['id'] => account.user.id,
                        startTelegramBackupEmail: start,
                    },
                },
                { provide: TelegramWebAppService, useValue: { initializeAsync: initialize, getInitData: (): null => null } },
                { provide: TelegramBackupEmailFlowService, useClass: TelegramBackupEmailFlowService },
                { provide: BrowserStorageService, useClass: BrowserStorageService },
            ],
        });
        const flow = TestBed.inject(TelegramBackupEmailFlowService);
        onTestFinished(() => {
            storageBlocked = false;
            flow.clear();
        });

        requestBackupEmail(router, backupEmail);
        const profile = profilePage(router);
        await vi.waitFor(() => {
            router.detectChanges();
            expect(profile.querySelector('.user-manage__form > .user-manage__error [role="alert"]')?.textContent).toContain(
                'USER_MANAGE.BACKUP_EMAIL_ERROR',
            );
        });
        const widget = profile.querySelector<HTMLElement>('fd-user-manage-backup-email');
        if (widget === null) {
            throw new Error('Expected the rendered recovery widget');
        }
        expect(accountField(widget, 'input[type="email"]').value).toBe(backupEmail);
        expect(open).not.toHaveBeenCalled();
        const send = getButton(widget, 'USER_MANAGE.BACKUP_EMAIL_SEND');
        expect(send.disabled).toBe(false);

        storageBlocked = false;
        send.click();
        await vi.waitFor(() => {
            expect(open).toHaveBeenCalledExactlyOnceWith(authorizationUrl, '_self');
        });
        router.detectChanges();
        expect(start.mock.calls).toEqual([[backupEmail], [backupEmail]]);
        expect(flow.read()).toMatchObject({ userId: account.user.id, email: backupEmail, state, sentAt: null, failed: false });
        expect(profile.querySelector('.user-manage__form > .user-manage__error')).toBeNull();
        expect(update).not.toHaveBeenCalled();
    });
});

function requestBackupEmail(router: RouterTestingHarness, email: string): void {
    const widget = openSettings(router, 'security').querySelector<HTMLElement>('fd-user-manage-backup-email');
    if (!(widget instanceof HTMLElement)) {
        throw new Error('Expected backup email settings in the security settings');
    }
    typeIntoProfile(accountField(widget, 'input[type="email"]'), email, router);
    getButton(widget, 'USER_MANAGE.BACKUP_EMAIL_SEND').click();
}

function chooseProfileSelect(router: RouterTestingHarness, root: ParentNode, activeLabel: string, nextLabel: string): void {
    const trigger = getButton(root, activeLabel);
    trigger.click();
    router.detectChanges();
    const listboxId = trigger.getAttribute('aria-controls');
    const listbox = listboxId === null ? null : document.getElementById(listboxId);
    if (listbox === null) {
        throw new Error(`Expected options for ${activeLabel}`);
    }
    getButton(listbox, nextLabel).click();
    router.detectChanges();
}

function accountField(root: HTMLElement, selector: string): HTMLInputElement {
    const field = root.querySelector(selector);
    if (!(field instanceof HTMLInputElement)) {
        throw new Error(`Expected the profile input ${selector}`);
    }
    return field;
}

function typeIntoProfile(field: HTMLInputElement, value: string, router: RouterTestingHarness): void {
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    router.detectChanges();
}

async function chooseProfileSaveAsync(router: RouterTestingHarness): Promise<void> {
    const dialog = await vi.waitFor(() => {
        router.detectChanges();
        const current = document.querySelector('fd-unsaved-changes-dialog');
        if (current === null) {
            throw new Error('Expected profile navigation to offer saving');
        }
        return current;
    });
    const save = getButton(dialog, 'UNSAVED_CHANGES.SAVE');
    expect(save.disabled).toBe(false);
    save.click();
}
