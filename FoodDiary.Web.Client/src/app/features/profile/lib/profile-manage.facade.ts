import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { defaultIfEmpty, finalize, firstValueFrom, merge, type Subscription, take, takeUntil, tap } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { ProfileMeasurementsService } from '../../../shared/api/profile-measurements.service';
import { type UserProfileOverview, UserService } from '../../../shared/api/user.service';
import { SessionEventsService } from '../../../shared/auth/session-events.service';
import { SubscriptionPlanService } from '../../../shared/auth/subscription-plan.service';
import { TelegramBackupEmailFlowService } from '../../../shared/auth/telegram-backup-email-flow.service';
import { TelegramUnlinkFlowService } from '../../../shared/auth/telegram-unlink-flow.service';
import { TelegramWebAppService } from '../../../shared/auth/telegram-web-app.service';
import { LocalizationService } from '../../../shared/i18n/localization.service';
import { translatedMessage } from '../../../shared/i18n/translated-message';
import { getStringProperty } from '../../../shared/lib/unknown-value.utils';
import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import type { DietologistRelationship } from '../../../shared/models/dietologist.data';
import type { ImageSelection } from '../../../shared/models/image-upload.data';
import { UpdateUserAppearanceDto, UpdateUserDto, type User } from '../../../shared/models/user.data';
import {
    type NotificationPreferences,
    NotificationService,
    type UpdateNotificationPreferencesRequest,
    type WebPushSubscriptionItem,
} from '../../../shared/notifications/notification.service';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { ThemeService } from '../../../shared/theme/theme.service';
import { afterOwnedDialogClosed } from '../../../shared/ui/after-owned-dialog-closed';
import { DEFAULT_APP_THEME, DEFAULT_APP_UI_STYLE } from '../../../theme/app-theme.config';
import { PROFILE_GOAL_ACTIONS } from '../../goals/contracts/profile-goal-actions';
import { ChangePasswordDialogComponent } from '../dialogs/change-password-dialog/change-password-dialog';
import { PasswordSuccessDialogComponent } from '../dialogs/password-success-dialog/password-success-dialog';
import {
    TelegramDisconnectDialogComponent,
    type TelegramDisconnectDialogData,
} from '../dialogs/telegram-disconnect-dialog/telegram-disconnect-dialog';
import { type ProfileGoalUpdate, withSavedProfileGoals } from './profile-goals.mapper';
import type { UserFormValues } from './user-manage.types';

type ProfileUpdate = UpdateUserDto | UpdateUserAppearanceDto;

const BACKUP_EMAIL_RESEND_MS = 60_000;

@Injectable()
export class ProfileManageFacade {
    private readonly destroyRef = inject(DestroyRef);
    private readonly userService = inject(UserService);
    private readonly translateService = inject(TranslateService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly toastService = inject(FdUiToastService);
    private readonly authService = inject(AuthService);
    private readonly sessionEvents = inject(SessionEventsService);
    private readonly subscriptionPlan = inject(SubscriptionPlanService);
    private readonly goalActions = inject(PROFILE_GOAL_ACTIONS, { optional: true });
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly localizationService = inject(LocalizationService);
    private readonly notificationService = inject(NotificationService);
    private readonly measurements = inject(MeasurementSystemService);
    private readonly themeService = inject(ThemeService);
    private readonly profileMeasurementsService = inject(ProfileMeasurementsService);
    private readonly telegram = inject(TelegramWebAppService);
    private readonly backupEmailFlow = inject(TelegramBackupEmailFlowService);
    private readonly unlinkFlow = inject(TelegramUnlinkFlowService);
    private lastNotificationPreferenceSave: NotificationPreferences | null = null;

    public readonly user = signal<User | null>(null);
    public readonly planKey = this.subscriptionPlan.profileLabelKey;
    private readonly sessionChanges = merge(
        this.sessionEvents.authenticated$,
        this.sessionEvents.sessionEnded$,
        this.sessionEvents.localSessionInvalidating$,
    );
    private readonly globalErrorKey = signal<string | null>(null);
    public readonly globalError = translatedMessage(this.translateService, this.globalErrorKey);
    public readonly isSavingProfile = signal(false);
    public readonly profileSavedVersion = signal(0);
    public readonly goalSavedVersion = signal(0);
    public readonly isLinkingGoogle = signal(false);
    public readonly isUnlinkingTelegram = signal(false);
    public readonly telegramUnlinkError = signal<string | null>(null);
    public readonly isRequestingBackupEmail = signal(false);
    public readonly backupEmailSentTo = signal<string | null>(null);
    public readonly backupEmailResendAt = signal(0);

    public async requestBackupEmailAsync(email: string): Promise<void> {
        const user = this.user();
        if (user?.hasTelegramIdentity !== true || user.email !== null || this.isRequestingBackupEmail()) {
            return;
        }
        this.isRequestingBackupEmail.set(true);
        this.clearGlobalError();
        const address = email.trim();
        const sessionChange = merge(this.sessionEvents.authenticated$, this.sessionEvents.sessionEnded$).pipe(take(1)).subscribe();
        const ownsView = (): boolean => !this.destroyRef.destroyed && !sessionChange.closed;
        try {
            await this.telegram.initializeAsync();
            if (!ownsView()) {
                return;
            }

            const initData = this.telegram.getInitData();
            if (initData === null || initData.length === 0) {
                await this.backupEmailFlow.startAsync(address);
                return;
            }
            await this.sendMiniAppBackupEmailAsync(address, initData, sessionChange);
        } catch {
            if (ownsView()) {
                this.setGlobalError('USER_MANAGE.BACKUP_EMAIL_ERROR');
            }
        } finally {
            sessionChange.unsubscribe();
            this.isRequestingBackupEmail.set(false);
        }
    }

    private async sendMiniAppBackupEmailAsync(address: string, initData: string, sessionChange: Subscription): Promise<void> {
        try {
            await firstValueFrom(this.authService.requestTelegramBackupEmail(address, initData));
        } catch (error: unknown) {
            if (sessionChange.closed || this.destroyRef.destroyed) {
                return;
            }
            if (requiresFreshTelegramProof(error)) {
                await this.backupEmailFlow.startAsync(address);
            } else {
                this.setGlobalError('USER_MANAGE.BACKUP_EMAIL_ERROR');
            }
            return;
        }
        if (sessionChange.closed) {
            return;
        }
        if (!this.destroyRef.destroyed) {
            this.backupEmailSentTo.set(address);
            this.backupEmailResendAt.set(Date.now() + BACKUP_EMAIL_RESEND_MS);
        }
        // Profile restores the receipt when this session returns to the page.
        this.backupEmailFlow.markSent(address);
    }

    private readonly preferences = signal<NotificationPreferences | null>(null);
    public readonly notificationPreferences = this.preferences.asReadonly();
    public readonly isUpdatingNotifications = signal(false);
    private readonly dietologistRelationshipState = signal<DietologistRelationship | null>(null);
    public readonly dietologistRelationship = this.dietologistRelationshipState.asReadonly();
    private dietologistRelationshipVersion = 0;
    private readonly profileRequest = signal<
        { relationshipVersion: number; preferencesAtRequest: NotificationPreferences | null } | undefined
    >(undefined);
    private readonly profileResource = rxResource({
        params: this.profileRequest,
        stream: ({ params }) =>
            this.userService.getOverview().pipe(
                tap({
                    next: overview => {
                        if (this.profileRequest() === params) {
                            this.applyProfileOverview(overview, params.relationshipVersion, params.preferencesAtRequest);
                        }
                    },
                    error: () => {
                        if (this.profileRequest() === params) {
                            this.user.set(null);
                            this.webPushSubscriptionList.set([]);
                            this.applyOverviewDietologistRelationship(null, params.relationshipVersion);
                            this.setGlobalError('USER_MANAGE.LOAD_ERROR');
                        }
                    },
                }),
                takeUntil(this.sessionChanges),
                defaultIfEmpty(null),
            ),
    });
    public readonly overviewLoading = this.profileResource.isLoading;
    private readonly webPushRequest = signal<number | undefined>(undefined);
    private readonly webPushResource = rxResource({
        defaultValue: [],
        params: this.webPushRequest,
        stream: () => this.notificationService.getWebPushSubscriptions(),
    });
    private readonly webPushSubscriptionList = linkedSignal({
        source: this.webPushResource.snapshot,
        computation: (snapshot, previous): WebPushSubscriptionItem[] =>
            snapshot.status === 'resolved' ? snapshot.value : (previous?.value ?? []),
    });
    public readonly webPushSubscriptions = this.webPushSubscriptionList.asReadonly();
    public readonly isLoadingWebPushSubscriptions = this.webPushResource.isLoading;
    public readonly hasWebPushSubscriptionsLoadError = computed(() => this.webPushResource.error() !== undefined);
    public readonly removingWebPushSubscriptionEndpoint = signal<string | null>(null);
    private readonly measurementsRequest = signal<number | undefined>(undefined);
    private readonly weightResource = rxResource({
        params: this.measurementsRequest,
        stream: () => this.profileMeasurementsService.getLatestWeight(),
    });
    private readonly waistResource = rxResource({
        params: this.measurementsRequest,
        stream: () => this.profileMeasurementsService.getLatestWaist(),
    });
    public readonly currentWeight = computed(() => (this.weightResource.hasValue() ? this.weightResource.value() : undefined));
    public readonly currentWaist = computed(() => (this.waistResource.hasValue() ? this.waistResource.value() : null));
    public readonly weightLoading = this.weightResource.isLoading;
    public readonly hasWeightLoadError = computed(() => this.weightResource.error() !== undefined);
    public readonly hasWaistLoadError = computed(() => this.waistResource.error() !== undefined);

    public retryWeight(): void {
        this.weightResource.reload();
    }

    public retryWaist(): void {
        this.waistResource.reload();
    }

    public initialize(): void {
        this.telegramUnlinkError.set(this.unlinkFlow.consumeError());
        const pendingEmail = this.backupEmailFlow.read();
        if (pendingEmail !== null && pendingEmail.sentAt !== null) {
            this.backupEmailSentTo.set(pendingEmail.email);
            this.backupEmailResendAt.set(pendingEmail.sentAt + BACKUP_EMAIL_RESEND_MS);
        }
        this.profileRequest.set({
            relationshipVersion: this.dietologistRelationshipVersion,
            preferencesAtRequest: this.lastNotificationPreferenceSave,
        });
        this.measurementsRequest.update(version => (version ?? 0) + 1);
    }

    public openChangePasswordDialog(): void {
        const user = this.user();
        if (user !== null && !user.hasPassword && (user.email === null || !user.isEmailConfirmed)) {
            this.setGlobalError('USER_MANAGE.BACKUP_EMAIL_PASSWORD_REQUIRED');
            return;
        }
        this.dialogService
            .open(ChangePasswordDialogComponent, {
                preset: 'form',
                data: {
                    hasPassword: hasProfilePassword(user),
                    ownerDestroyRef: this.destroyRef,
                },
            })
            .afterClosed()
            .subscribe(success => {
                if (success === true) {
                    const current = this.user();
                    if (current !== null && !current.hasPassword) {
                        this.user.set({ ...current, hasPassword: true });
                    }
                    this.openPasswordSuccessDialog();
                }
            });
    }

    public linkGoogle(credential: string): void {
        if (this.isLinkingGoogle() || credential.length === 0) {
            return;
        }

        this.isLinkingGoogle.set(true);
        this.authService
            .linkGoogle(credential)
            .pipe(
                finalize(() => {
                    this.isLinkingGoogle.set(false);
                }),
            )
            .subscribe({
                next: user => {
                    if (this.destroyRef.destroyed) {
                        return;
                    }
                    this.user.set(user);
                    this.clearGlobalError();
                    this.toastService.success(this.translateService.instant('USER_MANAGE.GOOGLE_LINK_SUCCESS'));
                },
                error: () => {
                    if (this.destroyRef.destroyed) {
                        return;
                    }
                    this.setGlobalError('USER_MANAGE.GOOGLE_LINK_ERROR');
                    this.toastService.error(this.translateService.instant('USER_MANAGE.GOOGLE_LINK_ERROR'));
                },
            });
    }

    public async unlinkTelegramAsync(): Promise<void> {
        const user = this.user();
        if (user?.hasTelegramIdentity !== true || this.isUnlinkingTelegram()) {
            return;
        }
        const { canUsePassword, canUseGoogle } = this.getTelegramDisconnectOptions(user);
        if (!canUsePassword && !canUseGoogle) {
            this.telegramUnlinkError.set('USER_MANAGE.TELEGRAM_BACKUP_REQUIRED');
            return;
        }
        return this.confirmTelegramDisconnectAsync({ owner: user.id, canUsePassword, canUseGoogle });
    }

    private async confirmTelegramDisconnectAsync(data: TelegramDisconnectDialogData): Promise<void> {
        this.isUnlinkingTelegram.set(true);
        this.telegramUnlinkError.set(null);
        try {
            const dialog = this.dialogService.open<TelegramDisconnectDialogComponent, TelegramDisconnectDialogData, User>(
                TelegramDisconnectDialogComponent,
                { data },
            );
            const updated = await firstValueFrom(afterOwnedDialogClosed(dialog, this.destroyRef), { defaultValue: undefined });
            if (updated !== undefined && !this.destroyRef.destroyed && updated.id === this.user()?.id) {
                this.user.set(updated);
                this.toastService.success(this.translateService.instant('USER_MANAGE.TELEGRAM_DISCONNECT_SUCCESS'));
            }
        } catch {
            if (!this.destroyRef.destroyed) {
                this.telegramUnlinkError.set('USER_MANAGE.TELEGRAM_UNLINK_ERROR');
            }
        } finally {
            if (!this.destroyRef.destroyed) {
                this.isUnlinkingTelegram.set(false);
            }
        }
    }

    private getTelegramDisconnectOptions(user: User): Omit<TelegramDisconnectDialogData, 'owner'> {
        return {
            canUsePassword: user.hasPassword && user.isEmailConfirmed && user.email !== null,
            canUseGoogle: user.hasGoogleIdentity === true,
        };
    }

    public async updateNotificationPreferencesAsync(preferences: UpdateNotificationPreferencesRequest): Promise<User | null> {
        if (this.isUpdatingNotifications()) {
            return this.user();
        }

        this.isUpdatingNotifications.set(true);
        const sessionChange = this.sessionChanges.pipe(take(1)).subscribe();

        try {
            const notificationPreferences = await firstValueFrom(this.notificationService.updateNotificationPreferences(preferences));
            if (sessionChange.closed) {
                return null;
            }
            if (this.destroyRef.destroyed) {
                // Finish the original action's analytics without updating a closed view.
                const owner = this.user();
                return owner === null ? null : withNotificationPreferences(owner, notificationPreferences);
            }
            this.lastNotificationPreferenceSave = notificationPreferences;
            this.applyNotificationPreferences(notificationPreferences);
            this.clearGlobalError();
            return this.user();
        } catch {
            if (
                !sessionChange.closed &&
                !this.destroyRef.destroyed &&
                !('mealReminderEnabled' in preferences || 'weightReminderEnabled' in preferences)
            ) {
                this.setGlobalError('USER_MANAGE.UPDATE_ERROR');
            }
            return null;
        } finally {
            sessionChange.unsubscribe();
            this.isUpdatingNotifications.set(false);
        }
    }

    public clearGlobalError(): void {
        this.globalErrorKey.set(null);
    }

    public async saveAvatarAsync(image: ImageSelection | null): Promise<boolean | undefined> {
        const owner = this.user();
        if (owner === null || this.isSavingProfile()) {
            return;
        }
        this.isSavingProfile.set(true);
        const sessionChange = this.sessionChanges.pipe(take(1)).subscribe();
        const currentOwner = (): User | null => {
            const current = this.user();
            return !sessionChange.closed && current?.id === owner.id ? current : null;
        };
        try {
            const updated = await firstValueFrom(this.userService.update(new UpdateUserDto({ profileImage: image })));
            const current = currentOwner();
            if (current === null) {
                return;
            }
            if (updated?.id === owner.id) {
                // Only acknowledge the avatar. Other fields may still have unsaved edits.
                this.user.set({
                    ...current,
                    profileImage: updated.profileImage,
                    profileImageAssetId: updated.profileImageAssetId,
                });
                return true;
            }
        } catch {
            if (currentOwner() === null) {
                return;
            }
        } finally {
            sessionChange.unsubscribe();
            this.isSavingProfile.set(false);
        }
        if (!this.destroyRef.destroyed) {
            this.toastService.error(this.translateService.instant('USER_MANAGE.AVATAR_SAVE_ERROR'));
        }
        return false;
    }

    public previewAppearance(values: Pick<UserFormValues, 'theme' | 'uiStyle' | 'surfaceStyle'>): void {
        this.themeService.syncWithUserPreferences(
            values.theme ?? DEFAULT_APP_THEME,
            values.uiStyle ?? DEFAULT_APP_UI_STYLE,
            values.surfaceStyle,
        );
    }

    private profileSaveOwner(updateData: ProfileUpdate | null, goals?: ProfileGoalUpdate): User | null {
        return this.isSavingProfile() || (updateData === null && goals === undefined) ? null : this.user();
    }

    public async saveProfileAsync(updateData: ProfileUpdate | null, goals?: ProfileGoalUpdate): Promise<boolean> {
        const owner = this.profileSaveOwner(updateData, goals);
        if (owner === null) {
            return false;
        }

        this.profileRequest.set(undefined);
        this.profileResource.set(undefined);
        this.isSavingProfile.set(true);
        const preferencesAtRequest = this.lastNotificationPreferenceSave;
        // A submitted update and its session check outlive ordinary Profile navigation.
        const sessionChange = this.sessionChanges.pipe(take(1)).subscribe();
        const ownsSave = (): boolean => !sessionChange.closed && this.user()?.id === owner.id;
        let saveErrorKey = 'USER_MANAGE.UPDATE_ERROR';
        try {
            if (goals !== undefined) {
                const saved = await this.saveGoalsAsync(goals, ownsSave);
                if (!saved || !ownsSave()) {
                    return false;
                }
                saveErrorKey = 'USER_MANAGE.GOALS_SAVED_PROFILE_ERROR';
            }
            if (updateData !== null) {
                const user = await this.updateProfileAsync(updateData);
                if (!ownsSave()) {
                    return false;
                }
                if (!this.applySavedDetails(user, preferencesAtRequest, updateData)) {
                    this.setGlobalError(saveErrorKey);
                    return false;
                }
            }
            this.profileSavedVersion.update(version => version + 1);
            this.clearGlobalError();
            return true;
        } catch {
            if (ownsSave()) {
                this.setGlobalError(saveErrorKey);
            }
            return false;
        } finally {
            sessionChange.unsubscribe();
            this.isSavingProfile.set(false);
        }
    }

    private async updateProfileAsync(data: ProfileUpdate): Promise<User | null> {
        const request = data instanceof UpdateUserAppearanceDto ? this.userService.updateAppearance(data) : this.userService.update(data);
        return firstValueFrom(request);
    }

    private async saveGoalsAsync(goals: ProfileGoalUpdate, ownsSave: () => boolean): Promise<boolean> {
        const revision = goals.expectedRevision;
        if (this.goalActions === null || !hasGoalRevision(revision) || revision !== this.user()?.goalsRevision) {
            this.setGlobalError('USER_MANAGE.UPDATE_ERROR');
            return false;
        }
        const saved = await firstValueFrom(this.goalActions.updateGoals(goals).pipe(takeUntil(this.sessionChanges)));
        const current = this.user();
        if (current === null || !ownsSave()) {
            return false;
        }
        if (saved === null || !hasGoalRevision(saved.revision)) {
            this.setGlobalError('USER_MANAGE.UPDATE_ERROR');
            return false;
        }
        // The goal update is committed even if the subsequent profile write fails.
        this.user.set(withSavedProfileGoals(current, saved));
        this.goalSavedVersion.update(version => version + 1);
        this.invalidation.reportGoalMutation();
        return true;
    }

    private applySavedDetails(user: User | null, preferencesAtRequest: NotificationPreferences | null, updateData: ProfileUpdate): boolean {
        if (user === null || user.id !== this.user()?.id) {
            return false;
        }

        this.user.set(this.mergeNotificationChangesDuringSave(user, preferencesAtRequest));
        void this.localizationService.applyLanguagePreferenceAsync(user.language ?? null);
        // Profile samples already preview the most recent choice, even while earlier writes finish.
        if (updateData instanceof UpdateUserDto && (updateData.theme !== undefined || updateData.uiStyle !== undefined)) {
            this.themeService.syncWithUserPreferences(user.theme, user.uiStyle, user.surfaceStyle);
        }
        return true;
    }

    public setDietologistRelationship(relationship: DietologistRelationship | null): void {
        this.dietologistRelationshipVersion++;
        this.dietologistRelationshipState.set(relationship);
    }

    private mergeNotificationChangesDuringSave(user: User, preferencesAtRequest: NotificationPreferences | null): User {
        const latestPreferences = this.lastNotificationPreferenceSave;
        return latestPreferences !== null && latestPreferences !== preferencesAtRequest
            ? withNotificationPreferences(user, latestPreferences)
            : user;
    }

    private applyProfileOverview(
        overview: UserProfileOverview | null,
        relationshipVersion: number,
        preferencesAtRequest: NotificationPreferences | null,
    ): void {
        if (overview === null) {
            this.setGlobalError('USER_MANAGE.LOAD_ERROR');
            return;
        }

        this.user.set(overview.user);
        const saved = this.lastNotificationPreferenceSave;
        this.applyNotificationPreferences(saved !== null && saved !== preferencesAtRequest ? saved : overview.notificationPreferences);
        if (this.hasWebPushSubscriptionsLoadError()) {
            this.webPushResource.set([]);
        }
        this.webPushSubscriptionList.set(overview.webPushSubscriptions);
        this.applyOverviewDietologistRelationship(overview.dietologistRelationship, relationshipVersion);
        this.clearGlobalError();
        if (this.backupEmailFlow.read()?.failed === true) {
            this.setGlobalError('USER_MANAGE.BACKUP_EMAIL_ERROR');
            this.backupEmailFlow.clear();
        }
        void this.localizationService.applyLanguagePreferenceAsync(overview.user.language ?? null);
        this.measurements.setSystem(overview.user.measurementSystem ?? 'metric');
        this.themeService.syncWithUserPreferences(overview.user.theme, overview.user.uiStyle, overview.user.surfaceStyle);
    }

    private applyOverviewDietologistRelationship(relationship: DietologistRelationship | null, version: number): void {
        if (version === this.dietologistRelationshipVersion) {
            this.dietologistRelationshipState.set(relationship);
        }
    }

    private openPasswordSuccessDialog(): void {
        this.dialogService
            .open(PasswordSuccessDialogComponent, { size: 'sm' })
            .afterClosed()
            .subscribe(() => {
                void this.authService.onLogoutAsync(true);
            });
    }

    private setGlobalError(errorKey: string): void {
        this.globalErrorKey.set(errorKey);
    }

    private applyNotificationPreferences(preferences: NotificationPreferences): void {
        this.preferences.set(preferences);
        const current = this.user();
        if (current === null) {
            return;
        }

        this.user.set(withNotificationPreferences(current, preferences));
    }

    public refreshWebPushSubscriptions(): void {
        // Preserve the latest successful snapshot even if the device list hasn't read it yet.
        this.webPushSubscriptionList();
        this.webPushRequest.update(version => (version ?? 0) + 1);
    }

    public async removeWebPushSubscriptionAsync(endpoint: string, revision: string): Promise<boolean> {
        if (endpoint.length === 0 || this.removingWebPushSubscriptionEndpoint() !== null) {
            return false;
        }

        this.removingWebPushSubscriptionEndpoint.set(endpoint);

        try {
            await firstValueFrom(this.notificationService.removeWebPushSubscription(endpoint, undefined, revision));
            this.webPushSubscriptionList.update(items => items.filter(item => item.endpoint !== endpoint || item.revision !== revision));
            return true;
        } catch {
            return false;
        } finally {
            this.removingWebPushSubscriptionEndpoint.set(null);
        }
    }
}

function hasGoalRevision(value: string | undefined): boolean {
    return value !== undefined && value.trim() !== '';
}

function requiresFreshTelegramProof(error: unknown): boolean {
    return (
        error instanceof HttpErrorResponse &&
        error.status === HTTP_STATUS.Unauthorized &&
        getStringProperty(error.error, 'error') === 'Authentication.TelegramProofRequired'
    );
}

export function hasProfilePassword(user: User | null): boolean {
    // Require a current password until a loaded profile explicitly reports otherwise.
    return user?.hasPassword ?? true;
}

function withNotificationPreferences(user: User, preferences: NotificationPreferences): User {
    return {
        ...user,
        pushNotificationsEnabled: preferences.pushNotificationsEnabled,
        fastingPushNotificationsEnabled: preferences.fastingPushNotificationsEnabled,
        socialPushNotificationsEnabled: preferences.socialPushNotificationsEnabled,
        fastingCheckInReminderHours: preferences.fastingCheckInReminderHours,
        fastingCheckInFollowUpReminderHours: preferences.fastingCheckInFollowUpReminderHours,
    };
}
