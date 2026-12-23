import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiMenuComponent } from 'fd-ui-kit/menu/fd-ui-menu';
import { FdUiMenuItemComponent } from 'fd-ui-kit/menu/fd-ui-menu-item';
import { FdUiMenuTriggerDirective } from 'fd-ui-kit/menu/fd-ui-menu-trigger.directive';
import { FdUiProgressRingComponent } from 'fd-ui-kit/progress-ring/fd-ui-progress-ring';

import { ImageUploadFieldComponent } from '../../../../../components/shared/image-upload-field/image-upload-field';
import type { ImageSelection } from '../../../../../shared/models/image-upload.data';
import type { UserFormValues } from '../../../lib/user-manage.types';
import { calculateProfileCompleteness } from '../../user-manage/user-manage-lib/user-profile-completeness.mapper';

const LAST_STEP_PERCENT = 75;
const COMPLETION_STEPS = [
    { field: 'birthDate', target: 'birthDate', label: 'USER_MANAGE.COVER.BIRTH_DATE' },
    { field: 'gender', target: 'gender', label: 'USER_MANAGE.COVER.GENDER' },
    { field: 'heightCm', target: 'height', label: 'USER_MANAGE.COVER.HEIGHT' },
    { field: 'activityLevel', target: 'activity', label: 'USER_MANAGE.COVER.ACTIVITY' },
] as const;

@Component({
    selector: 'fd-profile-cover',
    imports: [
        RouterLink,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        FdUiProgressRingComponent,
        ImageUploadFieldComponent,
    ],
    templateUrl: './profile-cover.html',
    styleUrl: './profile-cover.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileCoverComponent {
    public readonly userForm = input.required<FieldTree<UserFormValues>>();
    public readonly currentWeight = input.required<number | null>();
    public readonly planLabel = input('');
    public readonly saving = input(false);
    public readonly avatar = input<ImageSelection | null>(null);
    public readonly avatarSelected = output<ImageSelection | null>();

    public readonly complete = output<(typeof COMPLETION_STEPS)[number]['target']>();

    protected readonly avatarClearRequest = signal(0);
    protected readonly preparing = signal(false);
    protected readonly busy = computed(() => this.saving() || this.preparing());
    protected readonly fullName = computed(() => {
        const form = this.userForm();
        return [form.firstName().value(), form.lastName().value()].filter(Boolean).join(' ').trim();
    });
    protected readonly email = computed(() => this.userForm().email().value() ?? '');
    protected readonly identityTitle = computed(() => (this.fullName().length > 0 ? this.fullName() : this.email()));
    protected readonly initials = computed(() => {
        const form = this.userForm();
        return [form.firstName().value(), form.lastName().value()]
            .map(name => Array.from(name?.trim() ?? '')[0])
            .join('')
            .toUpperCase();
    });

    private readonly profileFields = computed(() => {
        const form = this.userForm();
        return {
            birthDate: form.birthDate().value(),
            gender: form.gender().value(),
            heightCm: form.heightCm().value(),
            activityLevel: form.activityLevel().value(),
        };
    });
    protected readonly completeness = computed(() => calculateProfileCompleteness(this.profileFields()));
    protected readonly nextStep = computed(() => COMPLETION_STEPS.find(step => this.profileFields()[step.field] === null));
    protected readonly heading = computed(() => {
        if (this.nextStep() === undefined) {
            return 'USER_MANAGE.COVER.COMPLETE';
        }
        return this.completeness() === LAST_STEP_PERCENT ? 'USER_MANAGE.COVER.LAST_STEP' : 'USER_MANAGE.COVER.PROMPT';
    });
    protected readonly destination = computed(() =>
        this.currentWeight() === null
            ? { path: '/weight-history', label: 'USER_MANAGE.COVER.WEIGHT' }
            : { path: '/goals', label: 'USER_MANAGE.COVER.GOALS' },
    );

    protected requestAvatarClear(): void {
        this.avatarClearRequest.update(request => request + 1);
    }

    protected onAvatarChange(selection: ImageSelection | null): void {
        this.preparing.set(false);
        this.avatarSelected.emit(selection);
    }
}
