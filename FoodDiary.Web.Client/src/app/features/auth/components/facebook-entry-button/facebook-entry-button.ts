import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

@Component({
    selector: 'fd-facebook-entry-button',
    imports: [TranslatePipe, FdUiButtonComponent],
    templateUrl: './facebook-entry-button.html',
    styleUrls: ['./facebook-entry-button.scss', '../auth/auth-provider-label.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[hidden]': '!visible()' },
})
export class FacebookEntryButtonComponent {
    public readonly visible = input.required<boolean>();
    public readonly disabled = input.required<boolean>();
    public readonly selected = output();
}
