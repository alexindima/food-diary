import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { TelegramWebAppService } from '../../../../shared/auth/telegram-web-app.service';
import { TelegramAuthFacade } from '../../lib/telegram-auth.facade';
import { AuthMethodButtonComponent } from '../auth/auth-method-button/auth-method-button';

@Component({
    selector: 'fd-telegram-entry-button',
    imports: [TranslatePipe, AuthMethodButtonComponent],
    templateUrl: './telegram-entry-button.html',
    styleUrl: './telegram-entry-button.scss',
    providers: [TelegramAuthFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[hidden]': '!available() && !configurationStatus()',
    },
})
export class TelegramEntryButtonComponent {
    private readonly facade = inject(TelegramAuthFacade);
    private readonly telegram = inject(TelegramWebAppService);

    public readonly selected = output();
    public readonly featured = input(false);
    public readonly disabled = input(false);
    public readonly availability = output<boolean>();
    protected readonly configurationStatus = this.facade.configurationStatus;
    protected readonly available = computed(
        () =>
            this.facade.configuration()?.loginEnabled === true &&
            (this.facade.configuration()?.oidcEnabled === true || this.telegram.isMiniAppLaunch()),
    );

    public constructor() {
        effect(() => {
            this.availability.emit(this.available());
        });
        afterNextRender(() => {
            void this.facade.loadConfigurationAsync();
        });
    }
}
