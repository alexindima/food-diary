import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { environment } from '../../../../../environments/environment';

@Component({
    selector: 'fd-privacy-policy',
    imports: [TranslatePipe],
    templateUrl: './privacy-policy.html',
    styleUrl: './privacy-policy.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrivacyPolicyComponent {
    protected readonly supportEmail = environment.supportEmail;
}
