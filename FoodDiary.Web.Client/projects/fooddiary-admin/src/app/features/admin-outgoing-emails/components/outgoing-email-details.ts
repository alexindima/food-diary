import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardSurfaceDirective } from 'fd-ui-kit';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import type { OutgoingEmail } from '../models/outgoing-email';

@Component({
    selector: 'fd-outgoing-email-details',
    imports: [FdUiCardSurfaceDirective, RouterLink, TranslatePipe, FdUiButtonComponent, AdminUtcDateTimePipe],
    templateUrl: './outgoing-email-details.html',
    styleUrl: './outgoing-email-details.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OutgoingEmailDetailsComponent {
    public readonly mail = input.required<OutgoingEmail>();
    protected readonly sourceMessageId = computed(() => {
        const { purpose, correlationId } = this.mail();
        return purpose === 'bug_report_received' || purpose === 'admin_mail_reply' ? correlationId : null;
    });
    public readonly closed = output();
}
