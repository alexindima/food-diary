import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
    selector: 'fd-auth-banner',
    templateUrl: './auth-banner.html',
    styleUrl: './auth-banner.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthBannerComponent {
    public readonly heading = input.required<string>();
    public readonly page = input(false);
}
