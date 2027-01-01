import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
    signal,
    viewChild,
} from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective, FdUiFocusWhenDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { focusFirstInvalidField } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import type { DietologistPermissions, DietologistRelationship } from '../../../../../shared/models/dietologist.data';
import type { DietologistFormValues, DietologistPermissionChange } from '../../../lib/user-manage.types';
import type { DietologistInvitationPreset } from '../../../lib/user-manage-dietologist-form.mapper';
import { UserManageDietologistPermissionsComponent } from '../dietologist-permissions/user-manage-dietologist-permissions';
import { UserManageDietologistSummaryComponent } from '../dietologist-summary/user-manage-dietologist-summary';

type Confirmation = {
    kind: 'profile' | 'nutrition' | 'disconnect';
    title: string;
    message: string;
    confirm: string;
};

@Component({
    selector: 'fd-user-manage-dietologist-card',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        SkeletonComponent,
        FdUiFocusWhenDirective,
        FdUiIconComponent,
        FdUiFormErrorComponent,
        UserManageDietologistSummaryComponent,
        UserManageDietologistPermissionsComponent,
    ],
    templateUrl: './user-manage-dietologist-card.html',
    styleUrl: './user-manage-dietologist-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'cancelConfirmation()' },
})
export class UserManageDietologistCardComponent {
    private readonly injector = inject(Injector);

    public readonly dietologistForm = input.required<FieldTree<DietologistFormValues>>();
    public readonly dietologistRelationship = input.required<DietologistRelationship | null>();
    public readonly dietologistPermissions = input.required<DietologistPermissions>();
    public readonly dietologistError = input.required<string | null>();
    public readonly dietologistInviteEmailError = input.required<string | null>();
    public readonly hasRelationshipResult = input.required<boolean>();
    public readonly isLoadingDietologist = input.required<boolean>();
    public readonly isSavingDietologistPermissions = input.required<boolean>();
    public readonly isSavingDietologistRelationshipAction = input.required<boolean>();

    public readonly permissionsSaved = input(false);
    public readonly loadFailed = input(false);
    public readonly retry = output();
    public readonly dietologistInvite = output();
    public readonly dietologistRevoke = output();
    public readonly dietologistPermissionChange = output<DietologistPermissionChange>();
    public readonly invitationPreset = output<DietologistInvitationPreset>();

    private readonly permissions = viewChild(UserManageDietologistPermissionsComponent);
    protected readonly restoreActionFocus = signal(false);
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.isLoadingDietologist(), this.hasRelationshipResult()));
    protected readonly showDetails = computed(() => !this.loadFailed() || this.dietologistRelationship() !== null);
    protected readonly busy = computed(
        () =>
            this.loadFailed() ||
            this.isLoadingDietologist() ||
            this.isSavingDietologistPermissions() ||
            this.isSavingDietologistRelationshipAction(),
    );
    protected readonly confirmation = linkedSignal((): Confirmation | null => {
        // A refresh can replace the invitation while a decision is open.
        this.dietologistRelationship();
        this.isLoadingDietologist();
        return null;
    });
    protected readonly action = computed(() => {
        const status = this.dietologistRelationship()?.status;
        if (status === 'Accepted') {
            return {
                label: 'USER_MANAGE.DIETOLOGIST_DISCONNECT_ACTION',
                hint: 'USER_MANAGE.DIETOLOGIST_CONNECTED_HINT',
                variant: 'danger',
                fill: 'text',
                icon: undefined,
            } as const;
        }
        if (status === 'Pending') {
            return {
                label: 'USER_MANAGE.DIETOLOGIST_CANCEL_INVITE',
                hint: 'USER_MANAGE.DIETOLOGIST_PENDING_HINT',
                variant: 'danger',
                fill: 'text',
                icon: undefined,
            } as const;
        }
        return {
            label: 'USER_MANAGE.DIETOLOGIST_INVITE_ACTION',
            hint: 'USER_MANAGE.DIETOLOGIST_INVITE_NOTE',
            variant: 'primary',
            fill: 'solid',
            icon: 'send',
        } as const;
    });

    protected executeAction(): void {
        if (this.busy() || this.confirmation() !== null) {
            return;
        }
        const relationship = this.dietologistRelationship();
        if (relationship === null) {
            const form = this.dietologistForm();
            form().markAsTouched();
            if (form().invalid()) {
                focusFirstInvalidField(form);
                return;
            }
            this.dietologistInvite.emit();
        } else if (relationship.status === 'Pending') {
            this.dietologistRevoke.emit();
        } else {
            this.confirmation.set({
                kind: 'disconnect',
                title: 'USER_MANAGE.DIETOLOGIST_DISCONNECT_TITLE',
                message: 'USER_MANAGE.DIETOLOGIST_DISCONNECT_MESSAGE',
                confirm: 'USER_MANAGE.DIETOLOGIST_DISCONNECT_CONFIRM',
            });
        }
    }

    protected choosePreset(preset: DietologistInvitationPreset): void {
        if (this.dietologistRelationship() !== null || this.busy() || this.confirmation() !== null) {
            return;
        }
        if (preset === 'nutrition' && this.dietologistPermissions().shareProfile) {
            this.confirmation.set({
                kind: 'nutrition',
                title: 'USER_MANAGE.DIETOLOGIST_NUTRITION_TITLE',
                message: 'USER_MANAGE.DIETOLOGIST_NUTRITION_MESSAGE',
                confirm: 'USER_MANAGE.DIETOLOGIST_NUTRITION_CONFIRM',
            });
            return;
        }
        this.invitationPreset.emit(preset);
    }

    protected changeDietologistPermission(change: DietologistPermissionChange): void {
        if (this.busy() || this.confirmation() !== null) {
            return;
        }
        if (change.controlName === 'shareProfile' && !change.value) {
            this.confirmation.set({
                kind: 'profile',
                title: 'USER_MANAGE.DIETOLOGIST_PROFILE_DISABLE_TITLE',
                message:
                    this.dietologistRelationship()?.status === 'Accepted'
                        ? 'USER_MANAGE.DIETOLOGIST_PROFILE_DISABLE_MESSAGE'
                        : 'USER_MANAGE.DIETOLOGIST_PROFILE_DISABLE_INVITE',
                confirm: 'USER_MANAGE.DIETOLOGIST_PROFILE_DISABLE_CONFIRM',
            });
            return;
        }
        this.dietologistPermissionChange.emit(change);
    }

    protected cancelConfirmation(): void {
        const prompt = this.confirmation();
        if (prompt === null) {
            return;
        }
        this.confirmation.set(null);
        if (prompt.kind === 'disconnect') {
            this.restoreActionFocus.set(true);
        } else {
            this.restorePermissionFocus(prompt.kind);
        }
    }

    private restorePermissionFocus(kind: 'profile' | 'nutrition'): void {
        afterNextRender(() => this.permissions()?.focusPermissionAction(kind), { injector: this.injector });
    }

    protected confirm(prompt: Confirmation): void {
        if (prompt !== this.confirmation() || this.busy()) {
            return;
        }
        this.confirmation.set(null);
        if (prompt.kind === 'profile') {
            this.dietologistPermissionChange.emit({ controlName: 'shareProfile', value: false });
        } else if (prompt.kind === 'nutrition') {
            this.invitationPreset.emit('nutrition');
            this.restorePermissionFocus('nutrition');
        } else {
            this.dietologistRevoke.emit();
        }
    }
}
