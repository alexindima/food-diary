import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

@Component({
    selector: 'fd-user-manage-security-link',
    imports: [FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './user-manage-security-link.html',
    styleUrl: '../../user-manage/user-manage.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserManageSecurityLinkComponent {
    public readonly icon = input.required<string>();
    public readonly label = input.required<string>();
    public readonly description = input.required<string>();
    public readonly count = input<number | null>(null);
    public readonly activate = output();
}
