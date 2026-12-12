import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import { adminLoginLabelKey } from '../lib/admin-login-label';
import type { AdminUserLoginEvent, AdminUserRoleAuditEvent } from '../models/admin-user.models';

@Component({
    selector: 'fd-admin-user-details-body',
    imports: [AdminUtcDateTimePipe, TranslatePipe, AdminLoadErrorComponent],
    templateUrl: './admin-user-details-body.html',
    styleUrl: './admin-user-details-body.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUserDetailsBodyComponent {
    public readonly loginEventsLoading = input(false);
    public readonly loginEventsFailed = input(false);
    public readonly roleAuditLoading = input(false);
    public readonly roleAuditFailed = input(false);
    public readonly retryLoginEvents = output();
    public readonly retryRoleAudit = output();
    public readonly roleAuditEvents = input.required<AdminUserRoleAuditEvent[]>();
    public readonly loginEvents = input.required<AdminUserLoginEvent[]>();

    protected readonly roleRows = computed(() => this.roleAuditEvents().map(event => ({ ...event, actor: this.describeRoleActor(event) })));
    protected readonly loginRows = computed(() =>
        this.loginEvents().map(event => ({
            ...event,
            providerKey: adminLoginLabelKey(event.authProvider, 'provider'),
            browserKey: adminLoginLabelKey(event.browserName, 'client'),
            operatingSystemKey: adminLoginLabelKey(event.operatingSystem, 'client'),
            deviceKey: adminLoginLabelKey(event.deviceType, 'device'),
        })),
    );
    private describeRoleActor(event: AdminUserRoleAuditEvent): string {
        if (event.actorEmail !== null && event.actorEmail !== undefined && event.actorEmail.trim().length > 0) {
            return event.actorEmail;
        }

        if (event.actorUserId !== null && event.actorUserId !== undefined && event.actorUserId.trim().length > 0) {
            return event.actorUserId;
        }

        return event.source;
    }
}
