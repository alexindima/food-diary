import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiStatusBadgeComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCheckboxComponent } from 'fd-ui-kit/checkbox/fd-ui-checkbox';

import { INCOMING_MAILBOXES, type IncomingMailbox } from '../lib/admin-mail-inbox-preferences';
import type { AdminMailInboxUnreadCounts } from '../models/admin-mail-inbox.data';

@Component({
    selector: 'fd-admin-mailbox-views',
    imports: [FdUiButtonComponent, FdUiCheckboxComponent, FdUiStatusBadgeComponent, TranslatePipe],
    templateUrl: './admin-mailbox-views.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminMailboxViewsComponent {
    public readonly recipient = input.required<string>();
    public readonly hiddenRecipients = input.required<readonly IncomingMailbox[]>();
    public readonly unreadSummary = input<AdminMailInboxUnreadCounts | null>(null);
    public readonly recipientSelected = output<string>();
    public readonly recipientVisibilityChanged = output<{ recipient: IncomingMailbox; hidden: boolean }>();

    protected readonly incomingMailboxes = INCOMING_MAILBOXES;
    protected readonly showPreferences = signal(false);
    protected readonly selectedRecipient = computed(() => this.recipient().toLowerCase());
}
