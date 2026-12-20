import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, noop, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { AdminUsersSdk } from '../../../shared/api/sdk/generated/api/admin-users.service';
import { createSdkConnection, sdkRequestOptions } from '../../../shared/api/sdk/sdk-connection';
import { requireSdkFields, sdkPage } from '../../../shared/api/sdk/sdk-response';
import type { AdminId } from '../../../shared/models/semantics/admin-meaning';
import type { AdminDiaryFeedbackPreview } from '../models/admin-diary-feedback';
import { parseLoginEventSort } from '../models/admin-login-activity-table.models';
import type { AdminTestNotification } from '../models/admin-test-notification';
import type {
    AdminImpersonationSession,
    AdminImpersonationStart,
    AdminUser,
    AdminUserCreate,
    AdminUserCreation,
    AdminUserLoginDeviceSummary,
    AdminUserLoginEvent,
    AdminUserPremiumGrant,
    AdminUserRoleAuditEvent,
    AdminUserSetPassword,
    AdminUserUpdate,
    PagedResponse,
} from '../models/admin-user.models';
import { parseAdminUsersSort } from '../models/admin-users-table.models';
import {
    adminImpersonationSessionFromSdk,
    adminImpersonationStartFromSdk,
    adminUserCreationFromSdk,
    adminUserFromSdk,
    adminUserLoginDeviceSummaryFromSdk,
    adminUserLoginEventFromSdk,
    adminUserPremiumGrantFromSdk,
    adminUserRoleAuditEventFromSdk,
    diaryFeedbackPreviewFromSdk,
} from './admin-users-sdk.mapper';

const DEFAULT_ROLE_AUDIT_LIMIT = 20;
const SDK_ACCOUNT_FILTERS = new Set(['expiredTrialWithoutSubscriptionOnly', 'feedbackCandidatesOnly', 'sort']);

function enabledAccountFilter(value: string | undefined): true | undefined {
    return value === 'true' ? true : undefined;
}

@Service()
export class AdminUsersService {
    private readonly http = inject(HttpClient);
    private readonly document = inject(DOCUMENT);
    private readonly baseUrl = `${environment.apiUrls.auth.replace(/\/auth$/, '')}/admin/users`;
    private readonly sdk = createSdkConnection(AdminUsersSdk, this.baseUrl, this.http);

    public createUser(payload: AdminUserCreate): Observable<AdminUserCreation> {
        return this.sdk.client
            .postAdminUsers({ version: this.sdk.version, adminUserCreateHttpRequest: payload })
            .pipe(map(adminUserCreationFromSdk));
    }

    public getUsers(
        page: number,
        limit: number,
        search?: string | null,
        filters: Record<string, string> = {},
    ): Observable<PagedResponse<AdminUser>> {
        let params = new HttpParams()
            .set('page', page)
            .set('limit', limit)
            .set('status', filters['status'] ?? 'active');
        for (const [key, value] of Object.entries(filters)) {
            if (!SDK_ACCOUNT_FILTERS.has(key) && value.length > 0) {
                params = params.set(key, value);
            }
        }

        if (search !== null && search !== undefined && search.length > 0) {
            params = params.set('search', search);
        }

        return this.sdk.client
            .getAdminUsers(
                {
                    version: this.sdk.version,
                    feedbackCandidatesOnly: enabledAccountFilter(filters['feedbackCandidatesOnly']),
                    expiredTrialWithoutSubscriptionOnly: enabledAccountFilter(filters['expiredTrialWithoutSubscriptionOnly']),
                    sort: parseAdminUsersSort(filters['sort']),
                },
                'body',
                false,
                sdkRequestOptions(undefined, params),
            )
            .pipe(map(response => sdkPage(response, adminUserFromSdk)))
            .pipe(
                map(response => ({
                    items: response.data,
                    page: response.page,
                    limit: response.limit,
                    totalPages: response.totalPages,
                    totalItems: response.totalItems,
                })),
            );
    }

    public updateUser(userId: AdminId<'user'>, payload: AdminUserUpdate): Observable<AdminUser> {
        return this.sdk.client
            .patchAdminUsersById({ version: this.sdk.version, id: userId, adminUserUpdateHttpRequest: payload })
            .pipe(map(adminUserFromSdk));
    }

    public setPassword(userId: AdminId<'user'>, payload: AdminUserSetPassword): Observable<void> {
        return this.sdk.client.patchAdminUsersByIdPassword({
            version: this.sdk.version,
            id: userId,
            adminUserSetPasswordHttpRequest: payload,
        });
    }

    public getUser(userId: AdminId<'user'>): Observable<AdminUser> {
        return this.sdk.client.getAdminUsersById({ version: this.sdk.version, id: userId }).pipe(map(adminUserFromSdk));
    }

    public getTester(userId: AdminId<'user'>): Observable<boolean> {
        return this.sdk.client
            .getAdminUsersByIdTester({ version: this.sdk.version, id: userId })
            .pipe(map(value => requireSdkFields(value, ['isTester']).isTester));
    }

    public setTester(userId: AdminId<'user'>, isTester: boolean): Observable<boolean> {
        return this.sdk.client
            .putAdminUsersByIdTester({ version: this.sdk.version, id: userId, adminTesterHttpRequest: { isTester } })
            .pipe(map(value => requireSdkFields(value, ['isTester']).isTester));
    }

    public getPremiumGrant(userId: AdminId<'user'>): Observable<AdminUserPremiumGrant | null> {
        return this.sdk.client
            .getAdminUsersByIdPremiumGrant({ version: this.sdk.version, id: userId })
            .pipe(map(adminUserPremiumGrantFromSdk));
    }

    public setPremiumGrant(userId: AdminId<'user'>, grant: AdminUserPremiumGrant): Observable<AdminUserPremiumGrant | null> {
        return this.sdk.client
            .putAdminUsersByIdPremiumGrant({ version: this.sdk.version, id: userId, adminUserPremiumGrantHttpRequest: grant })
            .pipe(map(adminUserPremiumGrantFromSdk));
    }

    public revokePremiumGrant(userId: AdminId<'user'>): Observable<AdminUserPremiumGrant | null> {
        return this.sdk.client
            .deleteAdminUsersByIdPremiumGrant({ version: this.sdk.version, id: userId })
            .pipe(map(adminUserPremiumGrantFromSdk));
    }

    public scheduleTestNotification(userId: AdminId<'user'>, payload: AdminTestNotification): Observable<void> {
        const crypto: Partial<Pick<Crypto, 'randomUUID'>> | undefined = this.document.defaultView?.crypto;
        const key = crypto?.randomUUID?.();
        if (key === undefined) {
            throw new Error('A secure browser context is required.');
        }
        return this.sdk.client
            .postAdminUsersByIdNotificationsTest({
                version: this.sdk.version,
                id: userId,
                idempotencyKey: key,
                scheduleTestNotificationHttpRequest: payload,
            })
            .pipe(map(noop));
    }

    public getDiaryFeedbackPreview(userId: AdminId<'user'>): Observable<AdminDiaryFeedbackPreview> {
        return this.sdk.client
            .getAdminUsersByIdDiaryFeedback({ version: this.sdk.version, id: userId })
            .pipe(map(diaryFeedbackPreviewFromSdk));
    }

    public queueDiaryFeedback(userId: AdminId<'user'>, confirmationToken: string): Observable<void> {
        return this.sdk.client.postAdminUsersByIdDiaryFeedback({
            version: this.sdk.version,
            id: userId,
            adminDiaryFeedbackConfirmHttpRequest: { confirmationToken },
        });
    }

    public getUserRoleAudit(userId: AdminId<'user'>, limit = DEFAULT_ROLE_AUDIT_LIMIT): Observable<AdminUserRoleAuditEvent[]> {
        const params = new HttpParams().set('limit', limit);
        return this.sdk.client
            .getAdminUsersByIdRoleAudit({ version: this.sdk.version, id: userId }, 'body', false, sdkRequestOptions(undefined, params))
            .pipe(map(items => items.map(adminUserRoleAuditEventFromSdk)));
    }

    public startImpersonation(userId: AdminId<'user'>, reason: string): Observable<AdminImpersonationStart> {
        return this.sdk.client
            .postAdminUsersByIdImpersonation({ version: this.sdk.version, id: userId, adminImpersonationStartHttpRequest: { reason } })
            .pipe(map(adminImpersonationStartFromSdk));
    }

    public getImpersonationSessions(
        page: number,
        limit: number,
        search?: string | null,
        filters: Record<string, string> = {},
    ): Observable<PagedResponse<AdminImpersonationSession>> {
        let params = new HttpParams({ fromObject: filters }).set('page', page).set('limit', limit);

        if (search !== null && search !== undefined && search.length > 0) {
            params = params.set('search', search);
        }

        return this.sdk.client
            .getAdminUsersImpersonationSessions({ version: this.sdk.version }, 'body', false, sdkRequestOptions(undefined, params))
            .pipe(map(response => sdkPage(response, adminImpersonationSessionFromSdk)))
            .pipe(
                map(response => ({
                    items: response.data,
                    page: response.page,
                    limit: response.limit,
                    totalPages: response.totalPages,
                    totalItems: response.totalItems,
                })),
            );
    }

    public getLoginEvents(
        page: number,
        limit: number,
        search?: string | null,
        filters: Record<string, string> = {},
    ): Observable<PagedResponse<AdminUserLoginEvent>> {
        const { sort, ...remainingFilters } = filters;
        let params = new HttpParams({ fromObject: remainingFilters }).set('page', page).set('limit', limit);

        if (search !== null && search !== undefined && search.length > 0) {
            params = params.set('search', search);
        }

        return this.sdk.client
            .getAdminUsersLoginEvents(
                { version: this.sdk.version, sort: parseLoginEventSort(sort) },
                'body',
                false,
                sdkRequestOptions(undefined, params),
            )
            .pipe(map(response => sdkPage(response, adminUserLoginEventFromSdk)))
            .pipe(
                map(response => ({
                    items: response.data,
                    page: response.page,
                    limit: response.limit,
                    totalPages: response.totalPages,
                    totalItems: response.totalItems,
                })),
            );
    }

    public getLoginSummary(): Observable<AdminUserLoginDeviceSummary[]> {
        return this.sdk.client
            .getAdminUsersLoginSummary({ version: this.sdk.version })
            .pipe(map(items => items.map(adminUserLoginDeviceSummaryFromSdk)));
    }
}
