import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiDialogService,
} from 'fd-ui-kit';
import { map } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import { AdminLocalizationService } from '../../../shared/i18n/admin-localization.service';
import { optionalAdminId } from '../../../shared/models/semantics/admin-meaning';
import { AdminUserDetailsBodyComponent } from '../components/admin-user-details-body';
import { AdminUserPremiumGrantComponent } from '../components/admin-user-premium-grant';
import { AdminUserTesterComponent } from '../components/admin-user-tester';
import { AdminDiaryFeedbackDialogComponent } from '../dialogs/admin-diary-feedback-dialog';
import { AdminUserEditDialogComponent } from '../dialogs/admin-user-edit-dialog';
import { AdminUserImpersonationDialogComponent } from '../dialogs/admin-user-impersonation-dialog';
import { AdminUserNotificationDialogComponent } from '../dialogs/admin-user-notification-dialog';
import { AdminUserSetPasswordDialogComponent } from '../dialogs/admin-user-set-password-dialog';
import { resolveAdminAvatarUrl } from '../lib/admin-avatar-url';
import { buildAdminUserSections } from '../lib/admin-user-sections';
import { AdminUsersFacade } from '../lib/admin-users.facade';
import type { AdminImpersonationStart, AdminUser } from '../models/admin-user.models';

const ACTIVITY_PREVIEW_LIMIT = 3;

@Component({
    selector: 'fd-admin-user-page',
    imports: [
        AdminUserDetailsBodyComponent,
        AdminUserPremiumGrantComponent,
        AdminUserTesterComponent,
        RouterLink,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        AdminLoadErrorComponent,
    ],
    templateUrl: './admin-user-page.html',
    styleUrl: './admin-user-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'fd-grid fd-gap-card-group' },
})
export class AdminUserPageComponent {
    private readonly route = inject(ActivatedRoute);
    private readonly users = inject(AdminUsersFacade);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly document = inject(DOCUMENT);
    private readonly localization = inject(AdminLocalizationService);

    // The account belongs to the path segment. Matrix parameters may contain a separate id.
    private readonly accountId = toSignal(this.route.url.pipe(map(segments => optionalAdminId<'user'>(segments.at(0)?.path))), {
        requireSync: true,
    });
    private readonly loadVersion = signal(0);
    private readonly userRequest = computed(() => {
        const id = this.accountId();
        return id === undefined ? undefined : { id, version: this.loadVersion() };
    });
    private readonly userResource = rxResource({ params: this.userRequest, stream: ({ params }) => this.users.getUser(params.id) });
    protected readonly user = computed(() => (this.userResource.hasValue() ? this.userResource.value() : null));
    protected readonly failed = computed(() => this.accountId() === undefined || this.userResource.error() !== undefined);
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.userResource.isLoading(), this.userResource.hasValue()));
    private readonly activityRequest = computed(() => {
        const user = this.user();
        return user === null ? undefined : { id: user.id, owner: this.userRequest() };
    });
    protected readonly loginEventsResource = rxResource({
        params: this.activityRequest,
        stream: ({ params }) => this.users.getLoginEvents(1, ACTIVITY_PREVIEW_LIMIT, null, { userId: params.id }),
    });
    protected readonly roleAuditResource = rxResource({
        params: this.activityRequest,
        stream: ({ params }) => this.users.getUserRoleAudit(params.id),
    });
    protected readonly loginEvents = computed(() => (this.loginEventsResource.hasValue() ? this.loginEventsResource.value().items : []));
    protected readonly roleAuditEvents = computed(() => (this.roleAuditResource.hasValue() ? this.roleAuditResource.value() : []));
    private readonly avatarLoadFailure = linkedSignal({
        source: this.userRequest,
        computation: (): { userId: AdminUser['id']; url: string } | null => null,
    });
    protected readonly details = computed(() => {
        const account = this.user();
        if (account === null) {
            return null;
        }
        const url = resolveAdminAvatarUrl(account.profileImage, this.document.baseURI);
        const failure = this.avatarLoadFailure();
        return {
            account,
            avatarUrl: failure?.userId === account.id && failure.url === url ? null : url,
            initials: this.buildInitials(account),
            sections: buildAdminUserSections(account, this.localization.getLanguage()),
        };
    });
    protected readonly canImpersonate = computed(() => {
        const user = this.user();
        return user !== null && (user.deletedAt === null || user.deletedAt === undefined) && !user.roles.includes('Admin');
    });
    protected readonly canNotify = computed(() => {
        const user = this.user();
        return user !== null && user.isActive && (user.deletedAt === null || user.deletedAt === undefined);
    });
    private readonly diaryFeedbackStatus = rxResource({
        params: this.activityRequest,
        stream: ({ params }) => this.users.getDiaryFeedbackPreview(params.id).pipe(map(preview => preview.status)),
    });
    private readonly diaryFeedbackQueuedFor = linkedSignal({
        source: this.accountId,
        computation: (): AdminUser['id'] | null => null,
    });
    protected readonly diaryFeedbackChecking = computed(() => this.diaryFeedbackStatus.status() === 'loading');
    protected readonly diaryFeedbackRequested = computed(
        () =>
            this.diaryFeedbackQueuedFor() === this.accountId() ||
            (this.diaryFeedbackStatus.hasValue() && this.diaryFeedbackStatus.value() === 'queued'),
    );

    protected reload(): void {
        this.loadVersion.update(version => version + 1);
    }

    protected reloadPremiumAccess(): void {
        this.userResource.reload();
    }

    protected onAvatarError(userId: AdminUser['id'], url: string): void {
        const details = this.details();
        if (details?.account.id === userId && details.avatarUrl === url) {
            this.avatarLoadFailure.set({ userId, url });
        }
    }

    protected edit(user: AdminUser): void {
        this.dialogs
            .open(AdminUserEditDialogComponent, { size: 'sm', data: user })
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(updated => {
                if (updated === true) {
                    this.reload();
                }
            });
    }

    protected setPassword(user: AdminUser): void {
        this.dialogs
            .open<AdminUserSetPasswordDialogComponent, AdminUser, boolean>(AdminUserSetPasswordDialogComponent, { size: 'sm', data: user })
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(updated => {
                if (updated === true) {
                    this.reload();
                }
            });
    }

    protected sendNotification(user: AdminUser): void {
        if (this.canNotify()) {
            this.dialogs.open(AdminUserNotificationDialogComponent, { size: 'sm', data: user });
        }
    }

    protected openDiaryFeedback(user: AdminUser): void {
        if (this.diaryFeedbackRequested() || this.diaryFeedbackChecking()) {
            return;
        }
        this.dialogs
            .open<AdminDiaryFeedbackDialogComponent, AdminUser['id'], boolean>(AdminDiaryFeedbackDialogComponent, {
                size: 'md',
                data: user.id,
            })
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(queued => {
                if (this.accountId() !== user.id) {
                    return;
                }
                if (queued === true) {
                    this.diaryFeedbackQueuedFor.set(user.id);
                } else if (queued === undefined) {
                    this.diaryFeedbackStatus.reload();
                }
            });
    }

    private buildInitials(user: AdminUser): string {
        const initials = `${user.firstName?.trim()[0] ?? ''}${user.lastName?.trim()[0] ?? ''}`;
        return (initials.length > 0 ? initials : (user.email?.trim().at(0) ?? '?')).toUpperCase();
    }

    protected impersonate(user: AdminUser): void {
        if (!this.canImpersonate()) {
            return;
        }
        this.dialogs
            .open<AdminUserImpersonationDialogComponent, AdminUser, AdminImpersonationStart | null>(AdminUserImpersonationDialogComponent, {
                size: 'sm',
                data: user,
            })
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                if (result === null || result === undefined) {
                    return;
                }
                const url = new URL('/dashboard', environment.mainAppUrl);
                url.hash = new URLSearchParams({ impersonationCode: result.code }).toString();
                this.document.defaultView?.open(url.toString(), '_blank', 'noopener,noreferrer');
            });
    }
}
