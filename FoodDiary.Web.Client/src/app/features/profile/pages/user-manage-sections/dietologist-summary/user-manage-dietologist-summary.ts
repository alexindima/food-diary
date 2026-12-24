import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { profileFullName } from '../../../../../shared/lib/profile-name';
import type { DietologistRelationship } from '../../../../../shared/models/dietologist.data';
import type { DietologistFormValues } from '../../../lib/user-manage.types';
import { formatUserManageDate } from '../../user-manage/user-manage-lib/user-manage-date.mapper';

@Component({
    selector: 'fd-user-manage-dietologist-summary',
    imports: [FormField, TranslatePipe, FdUiIconComponent, FdUiInputComponent],
    templateUrl: './user-manage-dietologist-summary.html',
    styleUrl: './user-manage-dietologist-summary.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserManageDietologistSummaryComponent {
    private readonly language = injectCurrentLanguage();

    public readonly dietologistForm = input.required<FieldTree<DietologistFormValues>>();
    public readonly dietologistRelationship = input.required<DietologistRelationship | null>();
    public readonly dietologistInviteEmailError = input.required<string | null>();

    protected readonly identity = computed(() => {
        const relationship = this.dietologistRelationship();
        if (relationship === null) {
            return null;
        }

        const { firstName, lastName, status, acceptedAtUtc, expiresAtUtc } = relationship;
        const email = relationship.email?.trim() ?? '';
        if (status !== 'Accepted') {
            return {
                connected: false,
                initials: '',
                icon: 'email',
                title: null,
                titleKey: 'USER_MANAGE.DIETOLOGIST_PENDING_TITLE',
                email,
                dateKey: 'USER_MANAGE.DIETOLOGIST_PENDING_EXPIRES',
                dateLabel: formatUserManageDate(expiresAtUtc, this.language()),
            };
        }

        const name = profileFullName(firstName, lastName);
        const initials = [firstName, lastName]
            .map(part => Array.from(part?.trim() ?? '')[0])
            .join('')
            .toUpperCase();

        return {
            connected: true,
            initials,
            icon: 'person',
            title: name ?? (email.length > 0 ? email : null),
            titleKey: 'USER_MANAGE.DIETOLOGIST_STATUS_CONNECTED',
            email: name === null ? null : email,
            dateKey: 'USER_MANAGE.DIETOLOGIST_CONNECTED_SINCE',
            dateLabel: formatUserManageDate(acceptedAtUtc, this.language()),
        };
    });
}
