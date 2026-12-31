import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../shared/i18n/user-date-time.pipe';
import { RecommendationDraftsFacade } from '../../lib/recommendation-drafts.facade';
import { isUnread } from '../../lib/recommendation-inbox';
import { adviceTitle, doctorName, previewFor } from '../../lib/recommendation-view';
import { RecommendationsPlanFacade } from '../../lib/recommendations-plan.facade';

@Component({
    selector: 'fd-advice-list',
    imports: [TranslatePipe, UserDateTimePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './advice-list.html',
    styleUrl: './advice-list.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdviceListComponent {
    protected readonly plan = inject(RecommendationsPlanFacade);
    private readonly drafts = inject(RecommendationDraftsFacade);
    protected readonly locale = injectCurrentLanguage();
    protected readonly rows = computed(() =>
        this.plan.advice.rows().map(item => ({
            item,
            title: adviceTitle(item),
            preview: previewFor(item),
            doctor: doctorName(item),
            date: item.lastCommentAtUtc ?? item.createdAtUtc,
            own:
                Boolean(item.lastCommentText) &&
                item.lastCommentAuthorUserId !== null &&
                item.lastCommentAuthorUserId !== undefined &&
                item.lastCommentAuthorUserId !== item.dietologistUserId,
            draft: this.drafts.draftIds().has(item.id),
            unread: isUnread(item),
        })),
    );
}
