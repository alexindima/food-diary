import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiMenuComponent } from 'fd-ui-kit/menu/fd-ui-menu';
import { FdUiMenuItemComponent } from 'fd-ui-kit/menu/fd-ui-menu-item';
import { FdUiMenuTriggerDirective } from 'fd-ui-kit/menu/fd-ui-menu-trigger.directive';

import { ImageUploadFieldComponent } from '../../../../../components/shared/image-upload-field/image-upload-field';
import { calculateProfileCompleteness, type ProfileCompletionTarget } from '../../../../../shared/lib/profile-completeness';
import { profileFullName } from '../../../../../shared/lib/profile-name';
import type { ImageSelection } from '../../../../../shared/models/image-upload.data';
import type { UserFormValues } from '../../../lib/user-manage.types';
import { ProfileCompletionComponent } from './profile-completion';

@Component({
    selector: 'fd-profile-cover',
    imports: [
        RouterLink,
        TranslatePipe,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        ImageUploadFieldComponent,
        ProfileCompletionComponent,
    ],
    templateUrl: './profile-cover.html',
    styleUrl: './profile-cover.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileCoverComponent {
    public readonly userForm = input.required<FieldTree<UserFormValues>>();
    public readonly savedProfile = input.required<UserFormValues>();
    public readonly currentWeight = input.required<number | null | undefined>();
    public readonly weightLoading = input(false);
    public readonly hasWeightLoadError = input(false);
    public readonly weightRetry = output();
    public readonly planLabel = input('');
    public readonly saving = input(false);
    public readonly avatar = input<ImageSelection | null>(null);
    public readonly avatarSelected = output<ImageSelection | null>();

    public readonly complete = output<ProfileCompletionTarget>();

    protected readonly avatarClearRequest = signal(0);
    protected readonly preparing = signal(false);
    protected readonly busy = computed(() => this.saving() || this.preparing());
    protected readonly fullName = computed(() => {
        const form = this.userForm();
        return profileFullName(form.firstName().value(), form.lastName().value());
    });
    protected readonly emailParts = computed(() => {
        const address = this.userForm().email().value() ?? '';
        const at = address.lastIndexOf('@');
        const split = at === -1 ? address.length : at + 1;
        return { prefix: address.slice(0, split), domain: address.slice(split) };
    });
    protected readonly initials = computed(() => {
        const form = this.userForm();
        return [form.firstName().value(), form.lastName().value()]
            .map(name => Array.from(name?.trim() ?? '')[0])
            .join('')
            .toUpperCase();
    });

    protected readonly completion = computed(() => {
        const weightKg = this.currentWeight();
        if (weightKg === undefined || this.hasWeightLoadError()) {
            return null;
        }

        const { birthDate, gender, heightCm, activityLevel } = this.savedProfile();
        return calculateProfileCompleteness({ birthDate, gender, heightCm, activityLevel, weightKg });
    });

    protected requestAvatarClear(): void {
        this.avatarClearRequest.update(request => request + 1);
    }

    protected onAvatarChange(selection: ImageSelection | null): void {
        this.preparing.set(false);
        this.avatarSelected.emit(selection);
    }
}
