import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    type ElementRef,
    inject,
    input,
    linkedSignal,
    PLATFORM_ID,
    Renderer2,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { form, validate } from '@angular/forms/signals';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiFocusWhenDirective, FdUiHintDirective, FdUiPreventUnloadDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiFormDirective, focusFirstInvalidField } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';
import { type FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, EMPTY, merge, take, takeUntil } from 'rxjs';

import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PwaInstallCardComponent } from '../../../../components/shared/pwa-install-card/pwa-install-card';
import { type UnsavedChangesHandler, UnsavedChangesService } from '../../../../services/unsaved-changes.service';
import { SessionEventsService } from '../../../../shared/auth/session-events.service';
import { ImageUploadFacade } from '../../../../shared/lib/image-upload.facade';
import { MAX_PROFILE_HEIGHT_CM } from '../../../../shared/lib/profile-completeness';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type { ImageSelection } from '../../../../shared/models/image-upload.data';
import { type ActivityLevelOption, type Gender, UpdateUserAppearanceDto, type User } from '../../../../shared/models/user.data';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { ProfileDietologistFacade } from '../../lib/profile-dietologist.facade';
import { profileGoals, profileGoalUpdate } from '../../lib/profile-goals.mapper';
import { hasProfilePassword, ProfileManageFacade } from '../../lib/profile-manage.facade';
import type {
    DietologistPermissionChange,
    DietologistPermissionControlName,
    UserFormValues,
    UserManageAccountFormPatch,
    UserManageBodyFormPatch,
} from '../../lib/user-manage.types';
import type { DietologistInvitationPreset } from '../../lib/user-manage-dietologist-form.mapper';
import {
    type AutosaveField,
    autosaveFields,
    buildUserManageSelectOptions,
    buildUserUpdateDto,
    createUserManageFormModel,
    isAppearanceField,
    mapUserProfileImage,
    mapUserToForm,
    normalizeOptionalTextInput,
} from '../../lib/user-manage-form.mapper';
import { UserManageComparisonWidgetsComponent } from '../user-manage-sections/comparison-widgets/user-manage-comparison-widgets';
import { UserManageDietologistCardComponent } from '../user-manage-sections/dietologist-card/user-manage-dietologist-card';
import { UserManageNotificationsCardComponent } from '../user-manage-sections/notifications-card/user-manage-notifications-card';
import { UserManageBackupEmailComponent } from '../user-manage-sections/security-card/user-manage-backup-email';
import { UserManageSecurityCardComponent } from '../user-manage-sections/security-card/user-manage-security-card';
import { UserManageNotificationsFacade } from './user-manage-lib/user-manage-notifications.facade';
import { USER_MANAGE_TOUR } from './user-manage-tour';

type UserManageFormPatch = UserManageAccountFormPatch | UserManageBodyFormPatch;
type ProfileSaveSnapshot = {
    readonly values: UserFormValues;
    readonly autosaveField?: AutosaveField;
    hasNewerEdits: boolean | null;
};
type FailedAutosave = {
    readonly submitted: UserFormValues[AutosaveField];
    readonly retryFrom: UserFormValues[AutosaveField];
};
const MAX_GOAL_WEIGHT_KG = 500;
const MAX_GOAL_WAIST_CM = 300;

function validateTarget(value: number | null, maximum = Number.POSITIVE_INFINITY): { kind: string } | undefined {
    return value !== null && (!Number.isFinite(value) || value <= 0 || value > maximum) ? { kind: 'goalRange' } : undefined;
}

function firstQueryValue(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

@Component({
    selector: 'fd-user-manage',
    imports: [
        FdUiPreventUnloadDirective,
        TranslatePipe,
        FdUiFormDirective,
        FdUiHintDirective,
        FdUiButtonComponent,
        FdUiFormErrorComponent,
        PageHeaderComponent,
        PwaInstallCardComponent,
        PageBodyComponent,
        FdPageContainerDirective,
        UserManageDietologistCardComponent,
        UserManageNotificationsCardComponent,
        UserManageSecurityCardComponent,
        FdUiFocusWhenDirective,
        UserManageBackupEmailComponent,
        UserManageComparisonWidgetsComponent,
    ],
    templateUrl: './user-manage.html',
    styleUrl: './user-manage.scss',
    providers: [ProfileManageFacade, UserManageNotificationsFacade, ProfileDietologistFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserManageComponent {
    private readonly dietologist = inject(ProfileDietologistFacade);
    private readonly translateService = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly facade = inject(ProfileManageFacade);
    private readonly measurements = inject(MeasurementSystemService);
    private readonly imageUploadFacade = inject(ImageUploadFacade);
    private readonly unsavedChangesService = inject(UnsavedChangesService);
    private readonly sessions = inject(SessionEventsService);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    protected readonly notifications = inject(UserManageNotificationsFacade);
    private readonly toastService = inject(FdUiToastService);
    private readonly document = inject(DOCUMENT);
    private readonly platformId = inject(PLATFORM_ID);
    private readonly renderer = inject<Renderer2>(Renderer2);

    public readonly intent = input(undefined, { transform: firstQueryValue });
    public readonly googleLink = input(undefined, { transform: firstQueryValue });
    public readonly section = input(undefined, { transform: firstQueryValue });
    private readonly isBrowser = isPlatformBrowser(this.platformId);
    private readonly userFormElement = viewChild<ElementRef<HTMLFormElement>>('userFormElement');
    private readonly comparisonWidgets = viewChild(UserManageComparisonWidgetsComponent);
    private lastProfileSavedVersion = 0;
    private lastGoalSavedVersion = 0;
    private goalsRevision: string | undefined;
    protected readonly editingMetrics = signal(false);
    protected readonly planKey = this.facade.planKey;
    private pendingProfileSave: ProfileSaveSnapshot | null = null;
    private activeProfileSave: Promise<boolean> | null = null;
    private activeAvatarSave: Promise<boolean | undefined> | null = null;
    private readonly pendingAutosave = signal<Promise<void> | null>(null);
    private readonly autosaveSessionChanges = merge(
        this.sessions.authenticated$,
        this.sessions.sessionEnded$,
        this.sessions.localSessionInvalidating$,
    );
    private readonly autosaveQueue = new Map<AutosaveField, string | null>();
    private readonly failedAutosaves = new Map<AutosaveField, FailedAutosave>();
    private autosaveError: FdUiToastRef | null = null;
    private readonly pendingPasswordSetupIntent = linkedSignal(() => this.intent() === 'set-password');

    protected genderOptions: Array<FdUiSelectOption<Gender | null>> = [];
    protected activityLevelOptions: Array<FdUiSelectOption<ActivityLevelOption | null>> = [];
    protected languageOptions: Array<FdUiSelectOption<string | null>> = [];
    protected readonly userFormModel = signal<UserFormValues>(createUserManageFormModel());
    protected readonly birthDateInputInvalid = signal(false);
    protected readonly heightInputInvalid = signal(false);
    protected readonly lastSyncedUserFormData = signal<UserFormValues>(createUserManageFormModel());
    private readonly userFormInputVersion = signal(0);
    protected readonly userForm = form(this.userFormModel, path => {
        validate(path.desiredWeightKg, ({ value }) => validateTarget(value(), MAX_GOAL_WEIGHT_KG));
        validate(path.desiredWaistCm, ({ value }) => validateTarget(value(), MAX_GOAL_WAIST_CM));
        validate(path.dailyCalorieTarget, ({ value }) => validateTarget(value()));
        validate(path.waterGoal, ({ value }) => validateTarget(value()));
        validate(path.birthDate, () => (this.birthDateInputInvalid() ? { kind: 'birthDateInput' } : undefined));
        validate(path.heightCm, ({ value }) => {
            if (this.heightInputInvalid()) {
                return { kind: 'heightDraft' };
            }
            const height = value();
            return height !== null && (!Number.isFinite(height) || height <= 0 || height > MAX_PROFILE_HEIGHT_CM)
                ? { kind: 'heightRange' }
                : undefined;
        });
    });
    protected readonly dietologistFormModel = this.dietologist.dietologistFormModel;
    protected readonly dietologistForm = this.dietologist.dietologistForm;
    protected readonly globalError = this.facade.globalError;
    protected readonly dietologistRelationship = this.dietologist.dietologistRelationship;
    protected readonly dietologistLoadFailed = this.dietologist.loadFailed;
    protected readonly dietologistPermissionsSaved = this.dietologist.permissionsSaved;
    protected readonly dietologistStatus = computed(() => {
        if (!this.hasLoadedProfile() || this.isLoadingDietologist() || this.dietologistLoadFailed()) {
            return null;
        }
        if (this.isDietologistConnected()) {
            return 'connected';
        }
        return this.isDietologistPending() ? 'pending' : 'none';
    });
    protected readonly dietologistError = this.dietologist.dietologistError;
    protected readonly dietologistPermissions = this.dietologist.dietologistPermissions;
    protected readonly isLoadingDietologist = this.dietologist.isLoadingDietologist;
    protected readonly isSavingDietologistPermissions = this.dietologist.isSavingDietologistPermissions;
    protected readonly isSavingDietologistRelationshipAction = this.dietologist.isSavingDietologistRelationshipAction;
    protected readonly isSavingDietologist = this.dietologist.isSavingDietologist;
    protected readonly hasRelationshipResult = computed(() => this.hasLoadedProfile() || this.dietologistRelationship() !== null);
    protected readonly relationshipLoading = computed(
        () => this.isLoadingDietologist() || (this.overviewLoading() && !this.hasRelationshipResult()),
    );
    protected readonly overviewLoading = this.facade.overviewLoading;
    protected readonly hasLoadedProfile = computed(() => this.facade.user() !== null);
    protected readonly avatar = computed(() => {
        const user = this.facade.user();
        return user === null ? null : mapUserProfileImage(user);
    });
    protected readonly isSavingProfile = computed(() => this.facade.isSavingProfile() && this.pendingAutosave() === null);
    protected readonly isSurfaceBusy = computed(() => this.surfaceBusySignals().includes(true));
    protected readonly focusSecurity = computed(
        () => this.section() === 'security' && this.hasLoadedProfile() && this.intent() !== 'set-password',
    );
    protected readonly focusFastingReminders = computed(
        () => this.section() === 'fasting-reminders' && this.hasLoadedProfile() && this.intent() !== 'set-password',
    );
    protected readonly hasPassword = computed(() => hasProfilePassword(this.facade.user()));
    protected readonly hasGoogleIdentity = computed(() => this.facade.user()?.hasGoogleIdentity ?? false);
    protected readonly hasTelegramIdentity = computed(() => this.facade.user()?.hasTelegramIdentity ?? false);
    protected readonly canUnlinkTelegram = computed(() => {
        const user = this.facade.user();
        return user !== null && (user.hasGoogleIdentity === true || (user.hasPassword && user.isEmailConfirmed && user.email !== null));
    });
    protected readonly isUnlinkingTelegram = this.facade.isUnlinkingTelegram;
    protected readonly telegramUnlinkError = this.facade.telegramUnlinkError;

    protected unlinkTelegram(): void {
        void this.facade.unlinkTelegramAsync();
    }
    protected readonly accountEmail = computed(() => this.facade.user()?.email ?? '');
    protected readonly canUsePassword = computed(
        () =>
            this.hasLoadedProfile() &&
            (this.hasPassword() || (Boolean(this.facade.user()?.email) && this.facade.user()?.isEmailConfirmed === true)),
    );
    protected readonly isLinkingGoogle = this.facade.isLinkingGoogle;
    protected readonly hasDietologistRelationship = this.dietologist.hasDietologistRelationship;
    protected readonly isDietologistPending = this.dietologist.isDietologistPending;
    protected readonly isDietologistConnected = this.dietologist.isDietologistConnected;
    protected readonly currentWeight = this.facade.currentWeight;
    protected readonly currentWaist = this.facade.currentWaist;
    protected readonly weightLoading = this.facade.weightLoading;
    protected readonly hasWeightLoadError = this.facade.hasWeightLoadError;
    protected readonly hasWaistLoadError = this.facade.hasWaistLoadError;
    protected readonly dietologistInviteEmailError = this.dietologist.dietologistInviteEmailError;
    protected readonly hasUnsavedProfileChanges = computed(() => {
        this.userFormInputVersion();
        return this.pendingAutosave() !== null || this.birthDateInputInvalid() || this.heightInputInvalid() || this.hasUserFormChanges();
    });

    protected readonly hasMetricChanges = computed(() => {
        const data = this.readUserFormValues();
        const baseline = this.lastSyncedUserFormData();
        return this.heightInputInvalid() || !this.areMetricsEqual(data, baseline);
    });

    protected cancelMetrics(): void {
        const baseline = this.lastSyncedUserFormData();
        this.userFormModel.update(current => ({
            ...current,
            heightCm: baseline.heightCm,
            activityLevel: baseline.activityLevel,
            desiredWeightKg: baseline.desiredWeightKg,
            desiredWaistCm: baseline.desiredWaistCm,
            dailyCalorieTarget: baseline.dailyCalorieTarget,
            waterGoal: baseline.waterGoal,
        }));
        this.comparisonWidgets()?.resetHeightInputDrafts();
        this.editingMetrics.set(false);
        this.markUserFormChanged();
    }

    protected retryWeight(): void {
        this.facade.retryWeight();
    }

    protected retryWaist(): void {
        this.facade.retryWaist();
    }

    public constructor() {
        this.buildSelectOptions();
        this.watchTranslations();
        this.watchGoogleLinkResult();
        this.watchUserProfile();
        this.watchPasswordSetupDialog();
        this.watchNotificationDestination();
        this.watchTourSection();

        this.watchNotificationRelationshipRefresh();
        this.watchUserFormChanges();

        this.updateDietologistInviteEmailError();

        const unsavedChangesHandler: UnsavedChangesHandler = {
            hasChanges: () => this.hasUnsavedProfileChanges(),
            pendingAutosave: this.pendingAutosave.asReadonly(),
            save: (): boolean | Promise<boolean> => this.activeProfileSave ?? this.onSubmit(),
            discard: () => {
                this.discardUserFormChanges();
            },
        };
        this.unsavedChangesService.register(unsavedChangesHandler);
        this.autosaveSessionChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.clearAutosaveFailures();
        });
        this.destroyRef.onDestroy(() => {
            this.clearAutosaveFailures();
            this.unsavedChangesService.clear(unsavedChangesHandler);
        });

        this.facade.initialize();
    }

    private watchTranslations(): void {
        merge(this.translateService.onLangChange, this.translateService.onTranslationChange)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.buildSelectOptions();
                this.updateDietologistInviteEmailError();
            });
    }

    private watchGoogleLinkResult(): void {
        effect(() => {
            const result = this.googleLink();
            if (result !== 'success' && result !== 'failed') {
                return;
            }
            untracked(() => {
                if (result === 'success') {
                    this.toastService.success(this.translateService.instant('USER_MANAGE.GOOGLE_LINK_SUCCESS'));
                } else {
                    this.toastService.error(this.translateService.instant('USER_MANAGE.GOOGLE_LINK_ERROR'));
                }
                void this.clearGoogleLinkQueryParamAsync();
            });
        });
    }

    private watchUserProfile(): void {
        effect(() => {
            const user = this.facade.user();
            const profileSavedVersion = this.facade.profileSavedVersion();
            const goalVersion = this.facade.goalSavedVersion();
            if (user === null) {
                return;
            }

            untracked(() => {
                this.syncUserProfileForm(user, profileSavedVersion, goalVersion);
            });
            this.notifications.syncFromUser(user);
        });
    }

    private syncUserProfileForm(user: User, profileSavedVersion: number, goalVersion: number): void {
        if (this.lastGoalSavedVersion !== goalVersion) {
            this.lastGoalSavedVersion = goalVersion;
            this.goalsRevision = user.goalsRevision;
            this.lastSyncedUserFormData.update(previous => ({ ...previous, ...profileGoals(user) }));
        }
        const userData = {
            ...createUserManageFormModel(),
            ...mapUserToForm(user),
            ...profileGoals(user),
        };
        const wasProfileSaved = profileSavedVersion !== this.lastProfileSavedVersion;
        this.lastProfileSavedVersion = profileSavedVersion;
        if (wasProfileSaved) {
            this.goalsRevision = user.goalsRevision;
        }
        const currentFormData = this.readUserFormValues();
        const submission = this.pendingProfileSave;
        if (wasProfileSaved && submission !== null) {
            this.pendingProfileSave = null;
            if (submission.autosaveField !== undefined) {
                this.acknowledgeField(submission.autosaveField, submission.values, userData);
                return;
            }
            this.clearAutosaveFailures();
            submission.hasNewerEdits = this.hasProfileDraftChanged(submission.values, currentFormData);
            if (submission.hasNewerEdits) {
                this.lastSyncedUserFormData.set(userData);
                return;
            }
        }

        if (wasProfileSaved || !this.hasUserFormChanges(currentFormData) || this.areUserFormValuesEqual(userData, currentFormData)) {
            this.goalsRevision = user.goalsRevision;
            this.applyUserData(userData);
        }
    }

    private watchPasswordSetupDialog(): void {
        effect(() => {
            const user = this.facade.user();
            if (user === null || !this.pendingPasswordSetupIntent()) {
                return;
            }

            void this.clearProfileIntentQueryParamAsync();
            this.pendingPasswordSetupIntent.set(false);

            if (!user.hasPassword) {
                this.facade.openChangePasswordDialog();
            }
        });
    }

    private watchNotificationRelationshipRefresh(): void {
        effect(() => {
            if (this.notifications.notificationsChangedVersion() !== 0) {
                untracked(() => {
                    this.loadDietologistRelationship();
                });
            }
        });
    }

    private watchUserFormChanges(): void {
        effect(() => {
            this.userFormInputVersion();
            this.facade.clearGlobalError();
        });
    }

    protected commitField(field: AutosaveField): void {
        const values = this.readUserFormValues();
        const value = values[field];
        this.forgetFailedAutosave(field);
        this.previewPreference(field, values);
        if (field === 'birthDate' && this.birthDateInputInvalid()) {
            return;
        }
        const pending = this.pendingProfileSave;
        if (pending?.autosaveField === field && pending.values[field] === value) {
            this.autosaveQueue.delete(field);
            return;
        }
        if (this.pendingAutosave() === null && this.activeProfileSave === null && value === this.lastSyncedUserFormData()[field]) {
            return;
        }

        this.queueAutosave(field, value);
    }

    private previewPreference(field: AutosaveField, values: UserFormValues): void {
        if (isAppearanceField(field)) {
            this.facade.previewAppearance(values);
        } else if (field === 'measurementSystem' && this.measurements.system() !== values.measurementSystem) {
            this.comparisonWidgets()?.resetHeightInputDrafts();
            this.measurements.setSystem(values.measurementSystem);
        }
    }

    private queueAutosave(field: AutosaveField, value: UserFormValues[AutosaveField]): void {
        // Queue only confirmed values. Text typed while a request is pending is still a draft.
        this.autosaveQueue.set(field, value);
        if (this.pendingAutosave() === null) {
            this.pendingAutosave.set(
                this.drainAutosaveQueueAsync().finally(() => {
                    this.pendingAutosave.set(null);
                }),
            );
        }
    }

    private async drainAutosaveQueueAsync(): Promise<void> {
        const owner = this.facade.user()?.id;
        if (owner === undefined) {
            this.autosaveQueue.clear();
            return;
        }
        const sessionChange = this.autosaveSessionChanges.pipe(take(1)).subscribe();
        const ownsSave = (): boolean => !sessionChange.closed && !this.destroyRef.destroyed && this.facade.user()?.id === owner;
        try {
            const earlier = this.activeProfileSave ?? this.activeAvatarSave;
            if (earlier !== null) {
                await earlier;
            }
            for (const [field, value] of this.autosaveQueue) {
                this.autosaveQueue.delete(field);
                if (!ownsSave()) {
                    break;
                }
                this.syncCompletedSave();
                const values = this.readUserFormValues();
                if (values[field] !== value || this.lastSyncedUserFormData()[field] === value) {
                    continue;
                }
                await this.saveFieldAsync(field, values, ownsSave);
            }
        } finally {
            sessionChange.unsubscribe();
            this.autosaveQueue.clear();
        }
    }

    private async saveFieldAsync(field: AutosaveField, values: UserFormValues, ownsSave: () => boolean): Promise<void> {
        this.pendingProfileSave = { values, autosaveField: field, hasNewerEdits: null };
        const patch = { [field]: values[field] };
        const saved = await this.facade.saveProfileAsync(
            isAppearanceField(field) ? new UpdateUserAppearanceDto(patch) : buildUserUpdateDto(patch),
        );
        if (!ownsSave()) {
            this.pendingProfileSave = null;
            return;
        }
        if (saved) {
            this.syncCompletedSave();
        } else {
            this.facade.clearGlobalError();
            this.handleAutosaveFailure(field, values);
        }
        this.pendingProfileSave = null;
    }

    private acknowledgeField(field: AutosaveField, submitted: UserFormValues, saved: UserFormValues): void {
        this.lastSyncedUserFormData.update(baseline => ({ ...baseline, [field]: saved[field] }));
        if (this.readUserFormValues()[field] === submitted[field]) {
            this.userFormModel.update(current => ({ ...current, [field]: saved[field] }));
            if (saved[field] !== submitted[field]) {
                this.previewPreference(field, this.readUserFormValues());
            }
        }
    }

    private handleAutosaveFailure(field: AutosaveField, submitted: UserFormValues): void {
        if (this.readUserFormValues()[field] !== submitted[field]) {
            return;
        }
        const revert = isAppearanceField(field) || field === 'measurementSystem' || field === 'language' || field === 'timeZoneId';
        if (revert) {
            const previous = this.lastSyncedUserFormData()[field];
            this.userFormModel.update(current => ({ ...current, [field]: previous }));
            this.previewPreference(field, this.readUserFormValues());
        }
        const retryFrom = revert ? this.lastSyncedUserFormData()[field] : submitted[field];
        this.failedAutosaves.set(field, { submitted: submitted[field], retryFrom });
        this.autosaveError?.dismiss();
        this.autosaveError = this.toastService.error(this.translateService.instant('USER_MANAGE.UPDATE_ERROR'), {
            action: this.translateService.instant('ERRORS.RETRY'),
        });
        this.autosaveError
            .onAction()
            .pipe(takeUntil(this.autosaveSessionChanges), takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.retryFailedAutosaves();
            });
    }

    private forgetFailedAutosave(field: AutosaveField): void {
        if (this.failedAutosaves.delete(field) && this.failedAutosaves.size === 0) {
            this.clearAutosaveFailures();
        }
    }

    private retryFailedAutosaves(): void {
        const failures = [...this.failedAutosaves];
        this.failedAutosaves.clear();
        this.autosaveError = null;
        for (const [field, { submitted, retryFrom }] of failures) {
            if (this.readUserFormValues()[field] !== retryFrom) {
                continue;
            }
            if (submitted !== retryFrom) {
                this.userFormModel.update(current => ({ ...current, [field]: submitted }));
            }
            this.commitField(field);
        }
    }

    private clearAutosaveFailures(): void {
        this.failedAutosaves.clear();
        this.autosaveError?.dismiss();
        this.autosaveError = null;
    }

    protected onSubmit(): boolean | Promise<boolean> {
        const pending = this.pendingAutosave();
        if (pending !== null) {
            return pending.then((): boolean | Promise<boolean> => !this.destroyRef.destroyed && this.onSubmit());
        }
        this.userForm().markAsTouched();
        if (this.userForm().invalid() || this.facade.isSavingProfile() || this.activeProfileSave !== null) {
            if (this.userForm().invalid()) {
                this.focusInvalidProfileField();
            }
            return false;
        }
        this.syncCompletedSave();
        const submission: ProfileSaveSnapshot = { values: this.readUserFormValues(), hasNewerEdits: null };
        this.pendingProfileSave = submission;
        const baseline = this.lastSyncedUserFormData();
        const targets = profileGoalUpdate(submission.values, baseline, this.goalsRevision);
        const dto = buildUserUpdateDto(submission.values, baseline);
        const save =
            targets === undefined
                ? this.facade.saveProfileAsync(dto)
                : this.facade.saveProfileAsync(this.sameProfile(submission.values, baseline) ? null : dto, targets);
        this.activeProfileSave = save.then(saved => {
            try {
                if (!saved) {
                    this.pendingProfileSave = null;
                    return false;
                }
                const changed = submission.hasNewerEdits ?? this.hasProfileDraftChanged(submission.values, this.readUserFormValues());
                if (!changed) {
                    this.editingMetrics.set(false);
                }
                return !changed;
            } finally {
                this.activeProfileSave = null;
            }
        });
        return this.activeProfileSave;
    }

    private syncCompletedSave(): void {
        const user = this.facade.user();
        const profileSavedVersion = this.facade.profileSavedVersion();
        const goalVersion = this.facade.goalSavedVersion();
        if (user !== null && (profileSavedVersion !== this.lastProfileSavedVersion || goalVersion !== this.lastGoalSavedVersion)) {
            // The previous save can finish before the profile effect reconciles its form snapshot.
            this.syncUserProfileForm(user, profileSavedVersion, goalVersion);
        }
    }

    protected onUserFormSubmit(event: SubmitEvent): void {
        event.preventDefault();
        void this.onSubmit();
    }

    private focusInvalidProfileField(): void {
        this.comparisonWidgets()?.revealInvalidFields();
        focusFirstInvalidField(this.userForm);
        if (this.userForm.heightCm().invalid() && !this.userForm.birthDate().invalid()) {
            this.userFormElement()
                ?.nativeElement.querySelector<HTMLInputElement>('[data-profile-height-field] input[aria-invalid="true"]')
                ?.focus();
        }
    }

    protected startUserManageTour(): void {
        this.tourService.start(this.localizedTour.build(USER_MANAGE_TOUR), { force: true });
    }

    private watchNotificationDestination(): void {
        afterRenderEffect(() => {
            const section = this.section();
            if (
                (section !== 'notifications' && section !== 'dietologist') ||
                !this.hasLoadedProfile() ||
                this.intent() === 'set-password'
            ) {
                return;
            }
            const key = section === 'dietologist' ? 'coach' : 'notifications';
            const details = this.userFormElement()?.nativeElement.querySelector<HTMLDetailsElement>(
                `details[data-profile-settings="${key}"]`,
            );
            if (details === undefined || details === null) {
                return;
            }
            this.renderer.setProperty(details, 'open', true);
            details.querySelector('summary')?.focus({ preventScroll: true });
            details.scrollIntoView({ block: 'start', behavior: 'instant' });
            void this.router.navigate([], {
                relativeTo: this.route,
                queryParams: { section: null },
                queryParamsHandling: 'merge',
                preserveFragment: true,
                replaceUrl: true,
                scroll: 'manual',
            });
        });
    }

    private watchTourSection(): void {
        effect(onCleanup => {
            if (this.tourService.activeTour()?.id !== USER_MANAGE_TOUR.id) {
                return;
            }

            const section = this.tourService.target()?.closest('details') ?? null;
            if (section === null || section.open) {
                return;
            }

            const previous = section.parentElement?.querySelector<HTMLDetailsElement>(':scope > details[open]') ?? null;
            this.renderer.setProperty(section, 'open', true);
            onCleanup(() => {
                if (section.open) {
                    this.renderer.setProperty(section, 'open', false);
                    if (previous !== null) {
                        this.renderer.setProperty(previous, 'open', true);
                    }
                }
            });
        });
    }

    protected onUserFormInput(event: Event): void {
        if (!this.syncUserFormInputEvent(event)) {
            return;
        }

        this.markUserFormChanged();
    }

    protected onUserFormPatch(patch: UserManageFormPatch): void {
        const formData = {
            ...this.readUserFormValues(),
            ...patch,
        };
        this.userFormModel.set(formData);
        this.markUserFormChanged();
    }

    protected openChangePasswordDialog(): void {
        this.facade.openChangePasswordDialog();
    }

    protected linkGoogle(credential: string): void {
        this.facade.linkGoogle(credential);
    }

    protected inviteDietologist(): void {
        this.dietologist.inviteDietologist();
    }

    protected applyInvitationPreset(preset: DietologistInvitationPreset): void {
        this.dietologist.applyInvitationPreset(preset);
    }

    protected updateDietologistPermission(controlName: DietologistPermissionControlName, nextValue: boolean): void {
        this.dietologist.updateDietologistPermission(controlName, nextValue);
    }

    protected onDietologistPermissionChangeRequest(change: DietologistPermissionChange): void {
        this.dietologist.onDietologistPermissionChangeRequest(change);
    }

    protected revokeDietologistRelationship(): void {
        this.dietologist.revokeDietologistRelationship();
    }

    private updateDietologistInviteEmailError(): void {
        this.dietologist.updateDietologistInviteEmailError();
    }

    private applyUserData(userData: Partial<UserFormValues>): void {
        const formData = {
            ...createUserManageFormModel(),
            ...userData,
        };
        this.userForm().reset(formData);
        this.previewPreference('measurementSystem', formData);
        this.lastSyncedUserFormData.set(formData);
    }

    private readUserFormValues(): UserFormValues {
        return this.userForm().value();
    }

    private syncUserFormInputEvent(event: Event): boolean {
        const view = this.document.defaultView;
        if (view === null || !this.isBrowser || !(event.target instanceof view.HTMLInputElement)) {
            return false;
        }

        const field = event.target.closest('[data-user-field]')?.getAttribute('data-user-field');
        if (field === null || field === undefined) {
            return false;
        }

        this.syncUserFormFieldValue(field, event.target.value);
        return true;
    }

    private syncUserFormFieldValue(field: string, value: string): void {
        switch (field) {
            case 'firstName': {
                this.userForm.firstName().value.set(normalizeOptionalTextInput(value));
                break;
            }
            case 'lastName': {
                this.userForm.lastName().value.set(normalizeOptionalTextInput(value));
                break;
            }
            default: {
                break;
            }
        }
    }

    protected markUserFormChanged(): void {
        this.facade.clearGlobalError();
        this.userFormInputVersion.update(version => version + 1);
    }

    protected async saveAvatarAsync(image: ImageSelection | null): Promise<void> {
        const ownerId = this.facade.user()?.id;
        const pending = this.pendingAutosave() ?? this.activeProfileSave;
        if (pending !== null) {
            await pending;
            if (this.destroyRef.destroyed || this.facade.user()?.id !== ownerId) {
                return;
            }
        }
        this.activeAvatarSave = this.facade.saveAvatarAsync(image);
        const saved = await this.activeAvatarSave;
        this.activeAvatarSave = null;
        if (saved === false) {
            this.releaseFailedAvatar(image);
        }
    }

    private releaseFailedAvatar(image: ImageSelection | null): void {
        if (image?.kind === 'uploaded' && image.assetId !== this.avatar()?.assetId && !this.destroyRef.destroyed) {
            this.imageUploadFacade
                .deleteAsset(image.assetId)
                .pipe(
                    catchError(() => EMPTY),
                    takeUntilDestroyed(this.destroyRef),
                )
                .subscribe();
        }
    }

    protected discardUserFormChanges(): void {
        this.clearAutosaveFailures();
        this.userForm().reset(this.lastSyncedUserFormData());
        this.previewPreference('measurementSystem', this.lastSyncedUserFormData());
        this.editingMetrics.set(false);
        this.comparisonWidgets()?.resetHeightInputDrafts();
        this.facade.clearGlobalError();
        this.userFormInputVersion.update(version => version + 1);
    }

    private hasUserFormChanges(formData: UserFormValues = this.readUserFormValues()): boolean {
        return !this.areUserFormValuesEqual(formData, this.lastSyncedUserFormData());
    }

    private hasProfileDraftChanged(submitted: UserFormValues, current: UserFormValues): boolean {
        return this.userForm().invalid() || !this.areUserFormValuesEqual(submitted, current);
    }

    private areUserFormValuesEqual(formData: UserFormValues, synced: UserFormValues): boolean {
        return this.areMetricsEqual(formData, synced) && this.sameSettings(formData, synced);
    }

    private areMetricsEqual(formData: UserFormValues, synced: UserFormValues): boolean {
        const fields = ['heightCm', 'activityLevel', 'desiredWeightKg', 'desiredWaistCm', 'dailyCalorieTarget', 'waterGoal'] as const;
        return fields.every(field => Object.is(formData[field], synced[field]));
    }

    private sameSettings(formData: UserFormValues, synced: UserFormValues): boolean {
        return (
            formData.email === synced.email &&
            formData.stepGoal === synced.stepGoal &&
            autosaveFields.every(field => formData[field] === synced[field])
        );
    }

    private sameProfile(formData: UserFormValues, synced: UserFormValues): boolean {
        return (
            formData.heightCm === synced.heightCm && formData.activityLevel === synced.activityLevel && this.sameSettings(formData, synced)
        );
    }

    protected loadDietologistRelationship(): void {
        this.dietologist.loadDietologistRelationship();
    }

    private buildSelectOptions(): void {
        const options = buildUserManageSelectOptions(key => this.translateService.instant(key));
        this.genderOptions = options.genderOptions;
        this.activityLevelOptions = options.activityLevelOptions;
        this.languageOptions = options.languageOptions;
    }

    private async clearProfileIntentQueryParamAsync(): Promise<void> {
        await this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { intent: null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
        });
    }

    private async clearGoogleLinkQueryParamAsync(): Promise<void> {
        await this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { googleLink: null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
        });
    }

    private surfaceBusySignals(): boolean[] {
        return [
            this.facade.isSavingProfile(),
            this.notifications.isUpdatingNotifications(),
            this.notifications.isSchedulingTestNotification(),
            this.isSavingDietologist(),
            this.isLoadingDietologist(),
            this.notifications.isLoadingConnectedDevices(),
            this.notifications.removingConnectedDeviceEndpoint() !== null,
        ];
    }
}
