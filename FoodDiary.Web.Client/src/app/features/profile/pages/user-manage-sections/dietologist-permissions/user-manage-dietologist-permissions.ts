import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiSwitchComponent } from 'fd-ui-kit/switch/fd-ui-switch';

import type { DietologistPermissions } from '../../../../../shared/models/dietologist.data';
import { DIETOLOGIST_PERMISSION_OPTIONS } from '../../../lib/user-manage.config';
import type { DietologistPermissionChange } from '../../../lib/user-manage.types';

@Component({
    selector: 'fd-user-manage-dietologist-permissions',
    imports: [TranslatePipe, FdUiIconComponent, FdUiSwitchComponent],
    templateUrl: './user-manage-dietologist-permissions.html',
    styleUrl: './user-manage-dietologist-permissions.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserManageDietologistPermissionsComponent {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    public readonly permissions = input.required<DietologistPermissions>();
    public readonly isSavingDietologist = input.required<boolean>();
    public readonly saved = input(false);

    public readonly permissionChange = output<DietologistPermissionChange>();

    protected readonly permissionOptions = DIETOLOGIST_PERMISSION_OPTIONS;
    protected readonly permissionCount = computed(() => {
        const permissions = this.permissions();
        return {
            count: this.permissionOptions.filter(option => permissions[option.controlName]).length,
            total: this.permissionOptions.length,
        };
    });

    // eslint-disable-next-line local/prefer-protected-template-members -- Parent restores focus here after cancelling the access confirmation.
    public focusProfileSwitch(): void {
        this.host.nativeElement.querySelector<HTMLButtonElement>('[data-permission="shareProfile"] button[role="switch"]')?.focus();
    }
}
