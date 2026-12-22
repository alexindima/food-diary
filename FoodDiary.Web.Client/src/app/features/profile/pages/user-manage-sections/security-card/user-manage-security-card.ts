import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    effect,
    type ElementRef,
    inject,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { environment } from '../../../../../../environments/environment';
import { GoogleIdentityService } from '../../../../../shared/auth/google-identity.service';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { ActiveSessionsFacade } from '../../../lib/active-sessions.facade';
import type { PasswordActionState } from '../../../lib/user-manage.types';
import { UserManageActiveSessionsComponent } from './user-manage-active-sessions';
import { UserManageFacebookComponent } from './user-manage-facebook';
import { UserManagePasskeysComponent } from './user-manage-passkeys';
import { UserManagePasswordMethodComponent } from './user-manage-password-method';
import { UserManageTelegramConnectionComponent } from './user-manage-telegram-connection';

@Component({
    selector: 'fd-user-manage-security-card',
    imports: [
        FdUiIconComponent,
        FdUiButtonComponent,
        UserManageActiveSessionsComponent,
        UserManageFacebookComponent,
        UserManagePasskeysComponent,
        TranslatePipe,
        UserManageTelegramConnectionComponent,
        UserManagePasswordMethodComponent,
    ],
    templateUrl: './user-manage-security-card.html',
    styleUrl: '../../user-manage/user-manage.scss',
    providers: [ActiveSessionsFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(focusin)': 'focused.set(true)' },
})
export class UserManageSecurityCardComponent {
    private readonly destroyRef = inject(DestroyRef);
    private readonly googleIdentityService = inject(GoogleIdentityService);

    private readonly googleButton = viewChild<ElementRef<HTMLDivElement>>('googleButton');
    protected readonly locale = injectCurrentLanguage();
    protected readonly focused = signal(false);
    protected readonly googleExpanded = signal(false);
    private initializing = false;
    public readonly email = input.required<string>();
    public readonly unsavedChanges = input(false);
    public readonly hasGoogleIdentity = input.required<boolean>();
    public readonly hasTelegramIdentity = input(false);
    public readonly canUnlinkTelegram = input(false);
    public readonly isUnlinkingTelegram = input(false);
    public readonly telegramUnlinkError = input<string | null>(null);
    public readonly telegramUnlink = output();
    public readonly isLinkingGoogle = input.required<boolean>();
    public readonly passwordActionState = input.required<PasswordActionState>();
    public readonly canUsePassword = input(true);
    public readonly googleCredential = output<string>();
    public readonly passwordChange = output();
    protected readonly isGoogleReady = signal(false);
    protected readonly isGoogleUnavailable = signal(false);

    public constructor() {
        effect(() => {
            const target = this.googleButton()?.nativeElement;
            if (target !== undefined && this.isGoogleReady()) {
                this.googleIdentityService.renderButton(target, 'filled_blue', this.locale() === 'ru' ? 'ru' : 'en');
            }
        });
    }

    protected toggleGoogle(): void {
        if (this.isLinkingGoogle()) {
            return;
        }
        this.googleExpanded.update(open => !open);
        if (this.googleExpanded() && !this.isGoogleReady() && !this.initializing) {
            this.isGoogleUnavailable.set(false);
            void this.initializeGoogleAsync();
        }
    }

    private async initializeGoogleAsync(): Promise<void> {
        const clientId = environment.googleClientId ?? '';
        if (clientId.length === 0) {
            this.isGoogleUnavailable.set(true);
            return;
        }

        this.initializing = true;
        try {
            await this.googleIdentityService.initializeAsync({
                clientId,
                callback: credential => {
                    if (!this.destroyRef.destroyed && this.googleExpanded() && !this.hasGoogleIdentity() && !this.isLinkingGoogle()) {
                        this.googleCredential.emit(credential);
                    }
                },
            });
            this.isGoogleReady.set(true);
        } catch {
            this.isGoogleUnavailable.set(true);
        } finally {
            this.initializing = false;
        }
    }
}
