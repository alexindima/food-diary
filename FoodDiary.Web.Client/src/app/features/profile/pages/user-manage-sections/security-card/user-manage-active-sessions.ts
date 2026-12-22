import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import { ActiveSessionsFacade } from '../../../lib/active-sessions.facade';
import type { ActiveSession } from '../../../models/active-session.model';

@Component({
    selector: 'fd-user-manage-active-sessions',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, UserDateTimePipe],
    templateUrl: './user-manage-active-sessions.html',
    styleUrl: '../../user-manage/user-manage.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class UserManageActiveSessionsComponent {
    private readonly translateService = inject(TranslateService);
    protected readonly activeSessions = inject(ActiveSessionsFacade);
    protected readonly locale = injectCurrentLanguage();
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
    protected readonly sessionCount = computed(() =>
        this.activeSessions.isLoading() || this.activeSessions.error() === 'load' ? null : this.activeSessions.sessions().length,
    );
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
}
