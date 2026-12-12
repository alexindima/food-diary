import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import { safeReportPullRequestUrl } from '../lib/admin-bug-presentation';
import type { AdminBugReport, AdminBugReportPage } from '../models/admin-bug-report';
import { AdminAuditStatusComponent } from './admin-audit-status';
import { AdminBugReportCardComponent } from './admin-bug-report-card';

@Component({
    selector: 'fd-admin-bug-report-list',
    imports: [AdminUtcDateTimePipe, TranslatePipe, AdminAuditStatusComponent, AdminBugReportCardComponent],
    templateUrl: './admin-bug-report-list.html',
    styleUrl: './admin-bug-report-list.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminBugReportListComponent {
    public readonly data = input.required<AdminBugReportPage>();
    public readonly source = input.required<string>();
    protected readonly groups = computed(() => {
        const reports = this.data().items.map(report => ({ ...report, pullRequestUrl: safeReportPullRequestUrl(report.mergeRequestUrl) }));
        if (this.source() !== 'logs') {
            return [{ id: 'email', fromUtc: null, toUtc: null, items: reports }];
        }
        const groups = new Map<
            string,
            { id: string; fromUtc: AdminBugReport['auditFromUtc']; toUtc: AdminBugReport['auditToUtc']; items: typeof reports }
        >();
        for (const report of reports) {
            const id = report.auditRunId ?? report.id;
            let group = groups.get(id);
            if (group === undefined) {
                group = { id, fromUtc: report.auditFromUtc, toUtc: report.auditToUtc, items: [] };
                groups.set(id, group);
            }
            group.items.push(report);
        }
        return [...groups.values()];
    });
}
