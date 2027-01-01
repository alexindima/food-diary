import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import { inject, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HTTP_STATUS } from 'fd-api/http-status';
import { catchError, defer, finalize, map, type Observable, shareReplay, tap, throwError } from 'rxjs';

import { environment } from '../../../environments/environment';
import { SKIP_GLOBAL_LOADING } from '../../constants/global-loading-context.tokens';
import { SessionEventsService } from '../auth/session-events.service';
import { fallbackApiError, rethrowApiError } from '../lib/api-error.utils';
import type { DietologistRelationship } from '../models/dietologist.data';
import type { NotificationPreferences, WebPushSubscriptionItem } from '../models/notification.data';
import { utcInstant } from '../models/semantics/date-value';
import type {
    ChangePasswordRequest,
    DashboardLayoutSettings,
    DesiredWaistResponse,
    DesiredWeightResponse,
    GoalHistoryPage,
    SetPasswordRequest,
    UpdateUserAppearanceDto,
    UpdateUserDto,
    User,
    WaistGoalHistoryItem,
    WeightGoalHistoryItem,
} from '../models/user.data';
import { PrivacyConsentPurpose, type PrivacyConsentPurposeValue } from '../privacy/privacy-consent-purpose';
import { PRIVACY_NOTICE_VERSION } from '../privacy/privacy-notice-version';
import { UsersSdk } from './sdk/generated/api/users.service';
import { createSdkConnection, sdkRequestOptions } from './sdk/sdk-connection';
import { requireSdkFields } from './sdk/sdk-response';
import {
    profileOverviewFromSdk,
    userFromSdk,
    userUpdateToSdk,
    waistGoalFromSdk,
    waistGoalPageFromSdk,
    weightGoalFromSdk,
    weightGoalPageFromSdk,
} from './sdk/user-sdk.mapper';

export type UserProfileOverview = {
    user: User;
    notificationPreferences: NotificationPreferences;
    webPushSubscriptions: WebPushSubscriptionItem[];
    dietologistRelationship: DietologistRelationship | null;
};

export type UserPrivacyState = {
    noticeVersion: string;
    healthAcceptedAtUtc: string | null;
    healthDeclinedAtUtc: string | null;
    aiAcceptedAtUtc: string | null;
    marketingAcceptedAtUtc: string | null;
    weeklyAnalysisAcceptedAtUtc?: string | null;
    weeklyAnalysisNoticeVersion?: string | null;
    weeklyAnalysisAvailable?: boolean;
    weeklyAnalysisPushAvailable?: boolean;
};

type UserRead = { session: number; revision: number };
type PendingUserInfo = { revision: number; response: Observable<User | null> };

@Service()
export class UserService {
    private readonly http = inject(HttpClient);
    private readonly sessionEvents = inject(SessionEventsService);

    protected readonly baseUrl = environment.apiUrls.users;
    private readonly sdk = createSdkConnection(UsersSdk, this.baseUrl, this.http);
    private readonly silentLoadingContext = new HttpContext().set(SKIP_GLOBAL_LOADING, true);
    private readonly userSignal = signal<User | null>(null);
    private sessionVersion = 0;
    private nextUserRevision = 0;
    private appliedUserRevision = 0;
    private pendingSilentInfo: PendingUserInfo | undefined;
    public readonly user = this.userSignal.asReadonly();

    public recordActivity(): Observable<void> {
        return this.sdk.client.postUsersActivity({ version: this.sdk.version }, 'body', false, { context: this.silentLoadingContext });
    }

    public constructor() {
        this.sessionEvents.authenticated$.pipe(takeUntilDestroyed()).subscribe(() => {
            this.clearUser();
        });
        this.sessionEvents.sessionEnded$.pipe(takeUntilDestroyed()).subscribe(() => {
            this.clearUser();
        });
    }

    public getPrivacy(silent = false): Observable<UserPrivacyState> {
        return this.sdk.client
            .getUsersPrivacy({ version: this.sdk.version }, 'body', false, silent ? { context: this.silentLoadingContext } : undefined)
            .pipe(
                map(response => {
                    const value = requireSdkFields(response, ['noticeVersion']);
                    return {
                        noticeVersion: value.noticeVersion,
                        healthAcceptedAtUtc: value.healthAcceptedAtUtc ?? null,
                        healthDeclinedAtUtc: value.healthDeclinedAtUtc ?? null,
                        aiAcceptedAtUtc: value.aiAcceptedAtUtc ?? null,
                        marketingAcceptedAtUtc: value.marketingAcceptedAtUtc ?? null,
                        weeklyAnalysisAcceptedAtUtc: value.weeklyAnalysisAcceptedAtUtc ?? null,
                        weeklyAnalysisNoticeVersion: value.weeklyAnalysisNoticeVersion ?? null,
                        weeklyAnalysisAvailable: value.weeklyAnalysisAvailable ?? false,
                        weeklyAnalysisPushAvailable: value.weeklyAnalysisPushAvailable ?? false,
                    };
                }),
            );
    }

    public updatePrivacy(purpose: PrivacyConsentPurposeValue, granted: boolean, noticeVersion: string): Observable<void> {
        const session = this.sessionVersion;
        return this.sdk.client
            .putUsersPrivacy({
                version: this.sdk.version,
                updatePrivacyConsentHttpRequest: { purpose, granted, noticeVersion },
            })
            .pipe(
                tap(() => {
                    if (purpose === PrivacyConsentPurpose.AiProcessing) {
                        const current = this.userSignal();
                        this.setUserForSession(
                            session,
                            current === null
                                ? null
                                : { ...current, aiConsentAcceptedAt: granted ? utcInstant(new Date().toISOString()) : null },
                        );
                    }
                }),
            );
    }

    public clearUser(): void {
        this.sessionVersion++;
        this.pendingSilentInfo = undefined;
        this.userSignal.set(null);
    }

    public seedRestoredProfile(user: User): void {
        // Only seed the first, untouched session. Never undo a clear or race a newer profile read.
        if (this.sessionVersion === 0 && this.nextUserRevision === 0 && this.userSignal() === null) {
            this.userSignal.set(user);
        }
    }

    public getUserCalories(): Observable<number | null> {
        return this.getInfo().pipe(map(user => user?.calories ?? null));
    }

    public getOverview(): Observable<UserProfileOverview | null> {
        const session = this.sessionVersion;
        return defer(() =>
            this.trackUserRead(
                this.sdk.client.getUsersOverview({ version: this.sdk.version }).pipe(map(profileOverviewFromSdk)),
                { session, revision: ++this.nextUserRevision },
                overview => overview.user,
                'Get user overview error',
            ),
        );
    }

    public getInfo(): Observable<User | null> {
        const session = this.sessionVersion;
        return defer(() => this.readUserInfo({ session, revision: ++this.nextUserRevision }));
    }

    public getInfoSilently({ fresh = false }: { fresh?: boolean } = {}): Observable<User | null> {
        const session = this.sessionVersion;
        return defer(() => {
            const pending = this.pendingSilentInfo;
            if (session !== this.sessionVersion) {
                return this.readUserInfo({ session, revision: ++this.nextUserRevision }, this.silentLoadingContext);
            }
            if (!fresh && pending !== undefined && pending.revision >= this.appliedUserRevision) {
                return pending.response;
            }

            const revision = ++this.nextUserRevision;
            if (fresh) {
                this.appliedUserRevision = revision;
            }
            const response = this.readUserInfo({ session, revision }, this.silentLoadingContext).pipe(
                finalize(() => {
                    if (this.pendingSilentInfo?.response === response) {
                        this.pendingSilentInfo = undefined;
                    }
                }),
                shareReplay({ bufferSize: 1, refCount: true }),
            );
            this.pendingSilentInfo = { revision, response };
            return response;
        });
    }

    public update(data: UpdateUserDto): Observable<User | null> {
        const session = this.sessionVersion;
        return this.sdk.client
            .patchUsersInfo({
                version: this.sdk.version,
                updateUserHttpRequest: userUpdateToSdk(data),
            })
            .pipe(
                map(userFromSdk),
                tap(user => {
                    this.setUserForSession(session, user);
                }),
                catchError((error: unknown) => fallbackApiError('Update user error', error, null)),
            );
    }

    public updateAppearance(data: UpdateUserAppearanceDto): Observable<User | null> {
        const session = this.sessionVersion;
        return this.sdk.client.patchUsersPreferencesAppearance({ version: this.sdk.version, updateUserAppearanceHttpRequest: data }).pipe(
            map(userFromSdk),
            tap(user => {
                this.setUserForSession(session, user);
            }),
            catchError((error: unknown) => fallbackApiError('Update user appearance error', error, null)),
        );
    }

    public updateDashboardLayout(layout: DashboardLayoutSettings): Observable<User | null> {
        const session = this.sessionVersion;
        return this.sdk.client.patchUsersInfo({ version: this.sdk.version, updateUserHttpRequest: { dashboardLayout: layout } }).pipe(
            map(userFromSdk),
            tap(user => {
                this.setUserForSession(session, user);
            }),
            catchError((error: unknown) => fallbackApiError('Update dashboard layout error', error, null)),
        );
    }

    public changePassword(request: ChangePasswordRequest): Observable<boolean> {
        return this.sdk.client.patchUsersPassword({ version: this.sdk.version, changePasswordHttpRequest: request }).pipe(
            map(() => true),
            catchError((error: unknown) =>
                error instanceof HttpErrorResponse && error.status === HTTP_STATUS.TooManyRequests
                    ? rethrowApiError('Change password error', error)
                    : fallbackApiError('Change password error', error, false),
            ),
        );
    }

    public setPassword(request: SetPasswordRequest): Observable<boolean> {
        const session = this.sessionVersion;
        return this.sdk.client.patchUsersPasswordSet({ version: this.sdk.version, setPasswordHttpRequest: request }).pipe(
            tap(() => {
                const current = this.userSignal();
                this.setUserForSession(session, current === null ? null : { ...current, hasPassword: true });
            }),
            map(() => true),
            catchError((error: unknown) => fallbackApiError('Set password error', error, false)),
        );
    }

    public acceptAiConsent(): Observable<void> {
        return this.updatePrivacy(PrivacyConsentPurpose.AiProcessing, true, PRIVACY_NOTICE_VERSION).pipe(
            catchError((error: unknown) => rethrowApiError('Accept AI consent error', error)),
        );
    }

    public revokeAiConsent(): Observable<void> {
        const session = this.sessionVersion;
        return this.sdk.client.deleteUsersAiConsent({ version: this.sdk.version }).pipe(
            tap(() => {
                const current = this.userSignal();
                this.setUserForSession(session, current === null ? null : { ...current, aiConsentAcceptedAt: null });
            }),
            catchError((error: unknown) => rethrowApiError('Revoke AI consent error', error)),
        );
    }

    public deleteCurrentUser(): Observable<boolean> {
        const session = this.sessionVersion;
        return this.sdk.client.deleteUsers({ version: this.sdk.version }).pipe(
            tap(() => {
                this.setUserForSession(session, null);
            }),
            map(() => true),
            catchError((error: unknown) => fallbackApiError('Delete user error', error, false)),
        );
    }

    public getDesiredWeight(): Observable<number | null> {
        return this.sdk.client.getUsersDesiredWeight({ version: this.sdk.version }).pipe(
            map(response => response.desiredWeightKg ?? null),
            catchError((error: unknown) => fallbackApiError('Get desired weight error', error, null)),
        );
    }

    public getWeightGoal(): Observable<DesiredWeightResponse> {
        return this.sdk.client.getUsersDesiredWeight({ version: this.sdk.version }).pipe(
            map(weightGoalFromSdk),
            catchError((error: unknown) =>
                fallbackApiError('Get weight goal error', error, {
                    desiredWeightKg: null,
                    startWeightKg: null,
                    startedAtUtc: null,
                }),
            ),
        );
    }

    public getWeightGoalHistoryPage(cursor?: string): Observable<GoalHistoryPage<WeightGoalHistoryItem>> {
        return this.sdk.client
            .getUsersWeightGoalsPage(
                { version: this.sdk.version, cursor },
                'body',
                false,
                sdkRequestOptions(undefined, this.silentLoadingContext),
            )
            .pipe(map(weightGoalPageFromSdk));
    }

    public updateDesiredWeight(value: number | null, expectedRevision: string): Observable<number | null> {
        return this.updateWeightGoal(value, expectedRevision).pipe(map(goal => goal.desiredWeightKg));
    }

    public updateWeightGoal(value: number | null, expectedRevision: string | undefined): Observable<DesiredWeightResponse> {
        if (expectedRevision === undefined || expectedRevision.trim() === '') {
            return throwError(() => new Error('Reload the goal before saving.'));
        }
        return this.sdk.client
            .putUsersDesiredWeight({
                version: this.sdk.version,
                expectedRevision,
                updateDesiredWeightHttpRequest: { desiredWeightKg: value },
            })
            .pipe(
                map(weightGoalFromSdk),
                catchError((error: unknown) => rethrowApiError('Update weight goal error', error)),
            );
    }

    public getDesiredWaist(): Observable<number | null> {
        return this.sdk.client.getUsersDesiredWaist({ version: this.sdk.version }).pipe(
            map(response => response.desiredWaistCm ?? null),
            catchError((error: unknown) => fallbackApiError('Get desired waist error', error, null)),
        );
    }

    public getWaistGoal(): Observable<DesiredWaistResponse> {
        return this.sdk.client.getUsersDesiredWaist({ version: this.sdk.version }).pipe(
            map(waistGoalFromSdk),
            catchError((error: unknown) =>
                fallbackApiError('Get waist goal error', error, {
                    desiredWaistCm: null,
                    startWaistCm: null,
                    startedAtUtc: null,
                }),
            ),
        );
    }

    public getWaistGoalHistoryPage(cursor?: string): Observable<GoalHistoryPage<WaistGoalHistoryItem>> {
        return this.sdk.client
            .getUsersWaistGoalsPage(
                { version: this.sdk.version, cursor },
                'body',
                false,
                sdkRequestOptions(undefined, this.silentLoadingContext),
            )
            .pipe(map(waistGoalPageFromSdk));
    }

    public updateDesiredWaist(value: number | null, expectedRevision: string): Observable<number | null> {
        return this.updateWaistGoal(value, expectedRevision).pipe(map(goal => goal.desiredWaistCm));
    }

    public updateWaistGoal(value: number | null, expectedRevision: string | undefined): Observable<DesiredWaistResponse> {
        if (expectedRevision === undefined || expectedRevision.trim() === '') {
            return throwError(() => new Error('Reload the goal before saving.'));
        }
        return this.sdk.client
            .putUsersDesiredWaist({ version: this.sdk.version, expectedRevision, updateDesiredWaistHttpRequest: { desiredWaistCm: value } })
            .pipe(
                map(waistGoalFromSdk),
                catchError((error: unknown) => rethrowApiError('Update waist goal error', error)),
            );
    }

    private readUserInfo(owner: UserRead, context?: HttpContext): Observable<User | null> {
        return this.trackUserRead(
            this.sdk.client
                .getUsersInfo({ version: this.sdk.version }, 'body', false, sdkRequestOptions(undefined, context))
                .pipe(map(userFromSdk)),
            owner,
            user => user,
            'Get user info error',
        );
    }

    private trackUserRead<T>(source: Observable<T>, owner: UserRead, getUser: (result: T) => User, message: string): Observable<T | null> {
        return source.pipe(
            tap(result => {
                this.setUserFromRead(owner, getUser(result));
            }),
            catchError((error: unknown) => {
                this.setUserFromRead(owner, null);
                return fallbackApiError(message, error, null);
            }),
        );
    }

    private setUserFromRead({ session, revision }: UserRead, user: User | null): void {
        if (session === this.sessionVersion && revision >= this.appliedUserRevision) {
            this.appliedUserRevision = revision;
            this.userSignal.set(user);
        }
    }

    private setUserForSession(session: number, user: User | null): void {
        if (session === this.sessionVersion) {
            this.appliedUserRevision = ++this.nextUserRevision;
            this.pendingSilentInfo = undefined;
            this.userSignal.set(user);
        }
    }
}
