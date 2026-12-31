import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { NoticeBannerComponent } from '../../../../../components/shared/notice-banner/notice-banner';

@Component({
    selector: 'fd-dashboard-edit-hint',
    imports: [FdUiButtonComponent, NoticeBannerComponent, TranslatePipe],
    templateUrl: './dashboard-edit-hint.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardEditHintComponent {
    public readonly actionLabel = input.required<string>();
    public readonly compact = input.required<boolean>();
    public readonly mobileLayout = input.required<boolean>();
    public readonly isSaving = input(false);
    public readonly saveFailed = input(false);
    public readonly save = output();
}
