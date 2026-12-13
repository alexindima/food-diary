import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import type { AdminContentReport } from '../models/admin-moderation.data';

const MILLISECONDS_PER_DAY = 86400000;

@Component({
    selector: 'fd-admin-moderation-context',
    imports: [AdminUtcDateTimePipe, RouterLink, TranslatePipe],
    templateUrl: './admin-moderation-context.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminModerationContextComponent {
    public readonly now = input.required<number>();
    public readonly report = input.required<AdminContentReport>();
    protected readonly ageDays = computed(() =>
        Math.max(0, Math.floor((this.now() - Date.parse(this.report().createdAtUtc)) / MILLISECONDS_PER_DAY)),
    );
}
