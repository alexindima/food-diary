import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { focusFirstInvalidField } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizationService } from '../../../../../shared/i18n/localization.service';
import type { DietologistRelationship } from '../../../../../shared/models/dietologist.data';
import type { DietologistFormValues } from '../../../lib/user-manage.types';
import { formatUserManageDate } from '../../user-manage/user-manage-lib/user-manage-date.mapper';

type DietologistSummaryAction = {
    fill: 'outline' | 'solid';
    variant: 'primary' | 'secondary';
    icon: string;
    labelKey: string;
    disabled: boolean;
    action: 'invite' | 'revoke';
};

@Component({
    selector: 'fd-user-manage-dietologist-summary',
    imports: [FormField, TranslatePipe, FdUiButtonComponent, FdUiInputComponent],
    templateUrl: './user-manage-dietologist-summary.html',
    styleUrl: '../../user-manage/user-manage.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserManageDietologistSummaryComponent {
    private readonly localizationService = inject(LocalizationService);
    private readonly language = injectCurrentLanguage();

    public readonly dietologistForm = input.required<FieldTree<DietologistFormValues>>();
    public readonly dietologistRelationship = input.required<DietologistRelationship | null>();
    public readonly dietologistInviteEmailError = input.required<string | null>();
    public readonly isSavingDietologist = input.required<boolean>();

    public readonly dietologistInvite = output();
    public readonly dietologistRevoke = output();

    protected readonly hasDietologistRelationship = computed(() => this.dietologistRelationship() !== null);
    protected readonly isDietologistPending = computed(() => this.dietologistRelationship()?.status === 'Pending');
    protected readonly isDietologistConnected = computed(() => this.dietologistRelationship()?.status === 'Accepted');

    protected readonly labelView = computed(() => {
        if (this.isDietologistConnected()) {
            return {
                key: 'USER_MANAGE.DIETOLOGIST_CONNECTED_INFO',
                params: { email: this.dietologistRelationship()?.email },
            };
        }

        if (this.isDietologistPending()) {
            return { key: 'USER_MANAGE.DIETOLOGIST_PENDING_TITLE', params: null };
        }

        return { key: 'USER_MANAGE.DIETOLOGIST_EMPTY_TITLE', params: null };
    });

    protected readonly hintView = computed(() => {
        if (this.isDietologistPending()) {
            return {
                key: 'USER_MANAGE.DIETOLOGIST_PENDING_HINT',
                params: { email: this.dietologistRelationship()?.email },
            };
        }

        return { key: 'USER_MANAGE.DIETOLOGIST_EMPTY_HINT', params: null };
    });

    protected readonly summaryAction = computed<DietologistSummaryAction>(() => {
        if (this.isDietologistConnected()) {
            return {
                fill: 'outline',
                variant: 'secondary',
                icon: 'link_off',
                labelKey: 'USER_MANAGE.DIETOLOGIST_DISCONNECT_ACTION',
                disabled: this.isSavingDietologist(),
                action: 'revoke',
            };
        }

        if (this.hasDietologistRelationship()) {
            return {
                fill: 'outline',
                variant: 'secondary',
                icon: 'link_off',
                labelKey: 'USER_MANAGE.DIETOLOGIST_CANCEL_INVITE',
                disabled: this.isSavingDietologist(),
                action: 'revoke',
            };
        }

        return {
            fill: 'solid',
            variant: 'primary',
            icon: 'person_add',
            labelKey: 'USER_MANAGE.DIETOLOGIST_INVITE_ACTION',
            disabled: this.isSavingDietologist(),
            action: 'invite',
        };
    });

    protected readonly showPendingStatus = computed(() => this.hasDietologistRelationship() && !this.isDietologistConnected());

    protected executeSummaryAction(action: DietologistSummaryAction['action']): void {
        if (action === 'invite') {
            this.dietologistForm()().markAsTouched();
            if (this.dietologistForm()().invalid()) {
                focusFirstInvalidField(this.dietologistForm());
                return;
            }
            this.dietologistInvite.emit();
            return;
        }

        this.dietologistRevoke.emit();
    }

    protected readonly acceptedDate = computed(() => this.formatDate(this.dietologistRelationship()?.acceptedAtUtc));
    protected readonly expiresDate = computed(() => this.formatDate(this.dietologistRelationship()?.expiresAtUtc));

    private formatDate(value: string | null | undefined): string | null {
        this.language();
        return formatUserManageDate(value, this.localizationService.getCurrentLanguage());
    }
}
