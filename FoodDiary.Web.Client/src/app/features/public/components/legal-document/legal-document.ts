import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FdUiCardComponent } from 'fd-ui-kit';

import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';

@Component({
    selector: 'fd-legal-document',
    imports: [PageBodyComponent, FdUiCardComponent],
    templateUrl: './legal-document.html',
    styleUrl: './legal-document.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LegalDocumentComponent {
    public readonly heading = input.required<string>();
}
