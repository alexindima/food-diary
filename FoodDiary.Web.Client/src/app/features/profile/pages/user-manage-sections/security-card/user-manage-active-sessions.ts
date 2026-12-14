import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import { ActiveSessionsFacade } from '../../../lib/active-sessions.facade';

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
