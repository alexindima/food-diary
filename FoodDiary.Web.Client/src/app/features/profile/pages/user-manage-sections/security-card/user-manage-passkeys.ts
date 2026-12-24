import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { form, FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiFocusWhenDirective, FdUiTextEnterDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiConfirmDialogComponent } from 'fd-ui-kit/dialog/fd-ui-confirm-dialog';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import type { Passkey } from '../../../../../shared/models/passkey.model';
import { ActiveSessionsFacade } from '../../../lib/active-sessions.facade';
import { PasskeysFacade } from '../../../lib/passkeys.facade';
import { UserManageSecurityLinkComponent } from './user-manage-security-link';

@Component({
    selector: 'fd-user-manage-passkeys',
    imports: [
        FormField,
        TranslatePipe,
        FdUiFocusWhenDirective,
        FdUiTextEnterDirective,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiInputComponent,
        UserDateTimePipe,
        UserManageSecurityLinkComponent,
    ],
    templateUrl: './user-manage-passkeys.html',
    styleUrl: '../../user-manage/user-manage.scss',
    providers: [PasskeysFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserManagePasskeysComponent {
    private readonly dialogs = inject(FdUiDialogService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly activeSessions = inject(ActiveSessionsFacade);
    protected readonly passkeys = inject(PasskeysFacade);
    public readonly expanded = input(false);
    public readonly openDetails = output();
    protected readonly locale = injectCurrentLanguage();
    protected readonly maxNameLength = 100;
    protected readonly name = form(signal({ name: '' })).name;
    protected readonly editing = linkedSignal({ source: this.expanded, computation: () => false });
    protected readonly restoreAddFocus = linkedSignal({ source: this.expanded, computation: () => false });
    protected readonly count = computed(() => (this.passkeys.busy() || this.passkeys.loadFailed() ? null : this.passkeys.keys().length));
    protected readonly hintKey = computed(() => {
        if (this.passkeys.loadFailed()) {
            return 'USER_MANAGE.PASSKEYS.LOAD_FAILED';
        }
        return this.passkeys.supported ? 'USER_MANAGE.PASSKEYS.HINT' : 'USER_MANAGE.PASSKEYS.UNSUPPORTED';
    });
    protected readonly suggestedName = computed(() => {
        const current = this.activeSessions.sessions().find(session => session.isCurrent);
        const label = [current?.browser?.trim(), current?.operatingSystem?.trim()].filter(Boolean).join(' · ');
        if (label.length > 0) {
            return label.slice(0, this.maxNameLength);
        }
        this.locale();
        return this.translate.instant('USER_MANAGE.PASSKEYS.DEFAULT_NAME');
    });

    public constructor() {
        this.passkeys.load();
    }

    protected startSetup(): void {
        this.passkeys.message.set(null);
        this.name().value.set(this.suggestedName());
        this.editing.set(true);
    }

    protected closeSetup(): void {
        this.editing.set(false);
        this.restoreAddFocus.set(true);
    }

    protected add(): void {
        const draft = this.name().value().trim();
        this.passkeys.create(draft.length > 0 ? draft : this.suggestedName(), () => {
            this.closeSetup();
        });
    }

    protected confirmRemoval(key: Passkey): void {
        if (this.passkeys.busy()) {
            return;
        }
        this.dialogs
            .open(FdUiConfirmDialogComponent, {
                preset: 'confirm',
                data: {
                    title: this.translate.instant('USER_MANAGE.PASSKEYS.REMOVE_TITLE'),
                    message: this.translate.instant('USER_MANAGE.PASSKEYS.REMOVE_MESSAGE', { name: key.name }),
                    confirmLabel: this.translate.instant('USER_MANAGE.PASSKEYS.REMOVE'),
                    cancelLabel: this.translate.instant('COMMON.CANCEL'),
                    danger: true,
                },
            })
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(confirmed => {
                if (confirmed === true) {
                    this.passkeys.remove(key.id);
                }
            });
    }
}
