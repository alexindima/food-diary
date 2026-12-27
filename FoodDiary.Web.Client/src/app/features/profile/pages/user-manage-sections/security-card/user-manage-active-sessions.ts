import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiFocusWhenDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import { ActiveSessionsFacade } from '../../../lib/active-sessions.facade';
import type { ActiveSession } from '../../../models/active-session.model';
import { UserManageSecurityLinkComponent } from './user-manage-security-link';

type RevokeTarget = ActiveSession | 'others';

@Component({
    selector: 'fd-user-manage-active-sessions',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiFocusWhenDirective,
        FdUiIconComponent,
        UserDateTimePipe,
        UserManageSecurityLinkComponent,
    ],
    templateUrl: './user-manage-active-sessions.html',
    styleUrls: ['../../user-manage/user-manage.scss', './user-manage-active-sessions.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserManageActiveSessionsComponent {
    private readonly translateService = inject(TranslateService);
    protected readonly activeSessions = inject(ActiveSessionsFacade);
    protected readonly locale = injectCurrentLanguage();
    public readonly expanded = input(false);
    public readonly openDetails = output();

    protected readonly pending = linkedSignal({
        source: () => this.expanded() && !this.activeSessions.isBusy() && this.activeSessions.sessions(),
        computation: (): RevokeTarget | null => null,
    });
    protected readonly restoreFocus = signal<RevokeTarget | null>(null);
    protected readonly sessionKindKeys: Record<ActiveSession['sessionKind'], string> = {
        browser: 'USER_MANAGE.SESSION_BROWSER',
        admin: 'USER_MANAGE.SESSION_ADMIN',
        'telegram-mini-app': 'USER_MANAGE.SESSION_TELEGRAM_MINI_APP',
        other: 'USER_MANAGE.SESSION_OTHER',
    };
    protected readonly devices: Record<NonNullable<ActiveSession['deviceType']>, { icon: string; labelKey: string }> = {
        Desktop: { icon: 'desktop_windows', labelKey: 'USER_MANAGE.SESSION_DESKTOP' },
        Mobile: { icon: 'smartphone', labelKey: 'USER_MANAGE.SESSION_MOBILE' },
        Tablet: { icon: 'tablet', labelKey: 'USER_MANAGE.SESSION_TABLET' },
        Other: { icon: 'devices', labelKey: 'USER_MANAGE.UNKNOWN_DEVICE' },
    };
    protected readonly description = computed<string>(() => {
        this.locale();
        if (this.activeSessions.isLoading()) {
            return this.translateService.instant('USER_MANAGE.ACTIVE_SESSIONS_LOADING');
        }
        if (this.activeSessions.error() !== null) {
            return this.translateService.instant(this.sessionErrorKey());
        }
        const sessions = this.activeSessions.sessions();
        const first = sessions.find(session => session.isCurrent) ?? sessions[0];
        if (first === undefined) {
            return this.translateService.instant('USER_MANAGE.ACTIVE_SESSIONS_EMPTY');
        }
        const device = this.deviceName(first);
        return sessions.length === 1
            ? device
            : this.translateService.instant('USER_MANAGE.ACTIVE_SESSIONS_MORE', { device, count: sessions.length - 1 });
    });
    protected readonly confirmation = computed<string | null>(() => {
        const target = this.pending();
        this.locale();
        if (target === null) {
            return null;
        }
        if (target === 'others') {
            return this.translateService.instant('USER_MANAGE.REVOKE_OTHER_SESSIONS_CONFIRM');
        }
        const device =
            target.sessionKind === 'browser'
                ? this.deviceName(target)
                : `${this.deviceName(target)} · ${this.translateService.instant(this.sessionKindKeys[target.sessionKind])}`;
        return this.translateService.instant('USER_MANAGE.REVOKE_SESSION_CONFIRM', { device });
    });
    protected readonly sessionErrorKey = computed(() =>
        this.activeSessions.error() === 'revoke' ? 'USER_MANAGE.ACTIVE_SESSIONS_REVOKE_ERROR' : 'USER_MANAGE.ACTIVE_SESSIONS_ERROR',
    );
    protected readonly sessionBusyReason = computed(() => {
        this.locale();
        return this.activeSessions.isBusy() ? this.translateService.instant('DISABLED_HINTS.OPERATION_BUSY') : null;
    });

    public constructor() {
        this.activeSessions.load();
    }

    protected cancel(): void {
        this.restoreFocus.set(this.pending());
        this.pending.set(null);
    }

    protected confirm(): void {
        const target = this.pending();
        if (target === null || this.activeSessions.isBusy()) {
            return;
        }
        this.pending.set(null);
        if (target === 'others') {
            this.activeSessions.revokeOthers();
        } else if (!target.isCurrent && this.activeSessions.sessions().includes(target)) {
            this.activeSessions.revoke(target.id);
        }
    }

    private deviceName(session: ActiveSession): string {
        const browser =
            (session.browser?.trim().length ?? 0) > 0 ? session.browser : this.translateService.instant('USER_MANAGE.UNKNOWN_BROWSER');
        const os =
            (session.operatingSystem?.trim().length ?? 0) > 0
                ? session.operatingSystem
                : this.translateService.instant('USER_MANAGE.UNKNOWN_DEVICE');
        return `${browser} · ${os}`;
    }
}
