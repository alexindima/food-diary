import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiSwitchComponent } from 'fd-ui-kit/switch/fd-ui-switch';

import type { DietologistPermissions } from '../../../../../shared/models/dietologist.data';
import { DIETOLOGIST_PERMISSION_OPTIONS } from '../../../lib/user-manage.config';
import type { DietologistPermissionChange } from '../../../lib/user-manage.types';
import { DIETOLOGIST_INVITATION_PRESETS, type DietologistInvitationPreset } from '../../../lib/user-manage-dietologist-form.mapper';

const PRESETS = [
    { value: 'nutrition', label: 'USER_MANAGE.DIETOLOGIST_PRESET_NUTRITION' },
    { value: 'all', label: 'USER_MANAGE.DIETOLOGIST_PRESET_ALL' },
] as const;

@Component({
    selector: 'fd-user-manage-dietologist-permissions',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, FdUiSwitchComponent],
    templateUrl: './user-manage-dietologist-permissions.html',
    styleUrl: './user-manage-dietologist-permissions.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserManageDietologistPermissionsComponent {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    public readonly permissions = input.required<DietologistPermissions>();
    public readonly isSavingDietologist = input.required<boolean>();
    public readonly saved = input(false);
    public readonly inviting = input(false);

    public readonly permissionChange = output<DietologistPermissionChange>();
    public readonly invitationPreset = output<DietologistInvitationPreset>();

    protected readonly permissionOptions = DIETOLOGIST_PERMISSION_OPTIONS;
    protected readonly presets = computed(() => {
        const current = this.permissions();
        return PRESETS.map(preset => {
            const values = DIETOLOGIST_INVITATION_PRESETS[preset.value];
            const selected = this.permissionOptions.every(option => current[option.controlName] === values[option.controlName]);
            return { ...preset, selected, variant: selected ? 'primary' : 'secondary' } as const;
        });
    });
    protected readonly permissionCount = computed(() => {
        const permissions = this.permissions();
        return {
            count: this.permissionOptions.filter(option => permissions[option.controlName]).length,
            total: this.permissionOptions.length,
        };
    });

    // eslint-disable-next-line local/prefer-protected-template-members -- Parent restores focus here after the access confirmation.
    public focusPermissionAction(kind: 'profile' | 'nutrition'): void {
        const selector =
            kind === 'nutrition' ? '[data-preset="nutrition"] button' : '[data-permission="shareProfile"] button[role="switch"]';
        this.host.nativeElement.querySelector<HTMLButtonElement>(selector)?.focus();
    }
}
