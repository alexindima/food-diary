import { afterNextRender, ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { TelegramWebAppService } from '../../../../shared/auth/telegram-web-app.service';
import { TelegramAuthFacade } from '../../lib/telegram-auth.facade';

@Component({
    selector: 'fd-telegram-entry-button',
    imports: [TranslatePipe, FdUiButtonComponent],
    templateUrl: './telegram-entry-button.html',
    styleUrls: ['./telegram-entry-button.scss', '../auth/auth-provider-label.scss'],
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
    protected readonly configurationStatus = this.facade.configurationStatus;
    protected readonly available = computed(
        () =>
            this.facade.configuration()?.loginEnabled === true &&
            (this.facade.configuration()?.oidcEnabled === true || this.telegram.isMiniAppLaunch()),
    );

    public constructor() {
        afterNextRender(() => {
            void this.facade.loadConfigurationAsync();
        });
    }
}
