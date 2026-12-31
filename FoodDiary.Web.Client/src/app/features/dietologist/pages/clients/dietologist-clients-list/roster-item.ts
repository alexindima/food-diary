import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import { CurrentLocalDayService } from '../../../../../shared/platform/current-local-day.service';
import type { RosterRow } from '../dietologist-clients-lib/roster';
@Component({
    selector: 'fd-roster-item',
    imports: [FdUiIconComponent, FdUiButtonComponent, TranslatePipe, UserDateTimePipe, NgOptimizedImage],
    templateUrl: './roster-item.html',
    styleUrl: './roster-item.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RosterItemComponent {
    private readonly today = inject(CurrentLocalDayService).today;
    public readonly item = input.required<RosterRow>();
    public readonly active = input(false);
    public readonly choose = output();
    public readonly reply = output();
    protected readonly locale = injectCurrentLanguage();
    protected readonly day = computed(() => {
        const date = new Date(this.item().excerptAt).toDateString();
        const today = this.today();
        if (date === today.toDateString()) {
            return 'today';
        }
        const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
        return date === yesterday.toDateString() ? 'yesterday' : 'date';
    });
    protected readonly tags = computed(() => {
        const row = this.item();
        const tags = [];
        if (row.unread) {
            tags.push({ key: 'NEW', icon: 'chat_bubble_outline' });
        }
        if (row.late) {
            tags.push({ key: 'LATE', icon: 'schedule' });
        }
        if (row.alerts.length > 0) {
            tags.push({ key: 'ALERTS', icon: 'notifications_none' });
        }
        return tags;
    });
    protected readonly quick = computed(
        () => this.item().unread && this.item().canWrite && this.item().client.latestReply?.canComment === true,
    );
}
