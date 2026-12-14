import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

@Component({
    selector: 'fd-product-ai-recognition-actions',
    imports: [TranslatePipe, FdUiButtonComponent],
    templateUrl: './product-ai-recognition-actions.html',
    styleUrl: './product-ai-recognition-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class ProductAiRecognitionActionsComponent {
    public readonly isBusy = input.required<boolean>();
    public readonly hasResult = input.required<boolean>();
    public readonly hasAnalyzed = input.required<boolean>();
    public readonly isAnalyzeDisabled = input.required<boolean>();
    public readonly analyzeDisabledReason = input.required<string | null>();
    public readonly canApply = input.required<boolean>();
    public readonly photoUploading = input.required<boolean>();
    public readonly cancelled = output();
    public readonly analyze = output();
    public readonly applied = output();
}
