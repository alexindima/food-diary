import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { environment } from '../../../../../environments/environment';
import { LegalDocumentComponent } from '../../components/legal-document/legal-document';

@Component({
    selector: 'fd-privacy-policy',
    imports: [TranslatePipe, LegalDocumentComponent],
    templateUrl: './privacy-policy.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrivacyPolicyComponent {
    protected readonly supportEmail = environment.supportEmail;
}
