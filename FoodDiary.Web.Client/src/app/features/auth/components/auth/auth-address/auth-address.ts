import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

@Component({
    selector: 'fd-auth-address',
    imports: [FdUiButtonComponent, TranslatePipe],
    templateUrl: './auth-address.html',
    styleUrl: '../auth.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthAddressComponent {
    public readonly email = input.required<string>();
    public readonly disabled = input.required<boolean>();
    public readonly edit = output();
}
