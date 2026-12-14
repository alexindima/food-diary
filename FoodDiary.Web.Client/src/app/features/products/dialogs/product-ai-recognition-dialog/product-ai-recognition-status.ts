import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
    selector: 'fd-product-ai-recognition-status',
    imports: [TranslatePipe],
    templateUrl: './product-ai-recognition-status.html',
    styleUrl: './product-ai-recognition-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class ProductAiRecognitionStatusComponent {
    public readonly statusKey = input.required<string | null>();
    public readonly notices = input.required<readonly string[]>();
    public readonly reviewHint = input.required<string | null>();
    public readonly notes = input<string | null>();
}
