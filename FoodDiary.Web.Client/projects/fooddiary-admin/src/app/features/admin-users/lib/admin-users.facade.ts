import { inject, Service } from '@angular/core';
import type { Observable } from 'rxjs';

import type { AdminId } from '../../../shared/models/semantics/admin-meaning';
import { AdminUsersService } from '../api/admin-users.service';
import type { AdminDiaryFeedbackPreview } from '../models/admin-diary-feedback';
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

@Service()
export class AdminUsersFacade {
    private readonly usersService = inject(AdminUsersService);

    public createUser(payload: AdminUserCreate): Observable<AdminUserCreation> {
        return this.usersService.createUser(payload);
    }

    public getUsers(
        page: number,
        limit: number,
        search?: string | null,
        filters: Record<string, string> = {},
    ): Observable<PagedResponse<AdminUser>> {
        return this.usersService.getUsers(page, limit, search, filters);
    }

    public updateUser(userId: AdminId<'user'>, payload: AdminUserUpdate): Observable<AdminUser> {
        return this.usersService.updateUser(userId, payload);
    }

    public setPassword(userId: AdminId<'user'>, payload: AdminUserSetPassword): Observable<void> {
        return this.usersService.setPassword(userId, payload);
    }

    public scheduleTestNotification(userId: AdminId<'user'>, payload: AdminTestNotification): Observable<void> {
        return this.usersService.scheduleTestNotification(userId, payload);
    }

    public getDiaryFeedbackPreview(userId: AdminId<'user'>): Observable<AdminDiaryFeedbackPreview> {
        return this.usersService.getDiaryFeedbackPreview(userId);
    }

    public queueDiaryFeedback(userId: AdminId<'user'>, confirmationToken: string): Observable<void> {
        return this.usersService.queueDiaryFeedback(userId, confirmationToken);
    }

    public getUser(userId: AdminId<'user'>): Observable<AdminUser> {
        return this.usersService.getUser(userId);
    }

    public getTester(userId: AdminId<'user'>): Observable<boolean> {
        return this.usersService.getTester(userId);
    }

    public setTester(userId: AdminId<'user'>, isTester: boolean): Observable<boolean> {
        return this.usersService.setTester(userId, isTester);
    }

    public getPremiumGrant(userId: AdminId<'user'>): Observable<AdminUserPremiumGrant | null> {
        return this.usersService.getPremiumGrant(userId);
    }

    public setPremiumGrant(userId: AdminId<'user'>, grant: AdminUserPremiumGrant): Observable<AdminUserPremiumGrant | null> {
        return this.usersService.setPremiumGrant(userId, grant);
    }

    public revokePremiumGrant(userId: AdminId<'user'>): Observable<AdminUserPremiumGrant | null> {
        return this.usersService.revokePremiumGrant(userId);
    }

    public getUserRoleAudit(userId: AdminId<'user'>): Observable<AdminUserRoleAuditEvent[]> {
        return this.usersService.getUserRoleAudit(userId);
    }

    public startImpersonation(userId: AdminId<'user'>, reason: string): Observable<AdminImpersonationStart> {
        return this.usersService.startImpersonation(userId, reason);
    }

    public getImpersonationSessions(
        page: number,
        limit: number,
        search?: string | null,
        filters: Record<string, string> = {},
    ): Observable<PagedResponse<AdminImpersonationSession>> {
        return this.usersService.getImpersonationSessions(page, limit, search, filters);
    }

    public getLoginEvents(
        page: number,
        limit: number,
        search?: string | null,
        filters: Record<string, string> = {},
    ): Observable<PagedResponse<AdminUserLoginEvent>> {
        return this.usersService.getLoginEvents(page, limit, search, filters);
    }

    public getLoginSummary(): Observable<AdminUserLoginDeviceSummary[]> {
        return this.usersService.getLoginSummary();
    }
}
