import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { form, FormField, maxLength } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiDialogComponent,
    FdUiDialogFooterDirective,
    FdUiInlineAlertComponent,
    FdUiTextareaComponent,
} from 'fd-ui-kit';

const MAX_DESCRIPTION_LENGTH = 2048;

@Component({
    selector: 'fd-ai-photo-review',
    imports: [
        TranslatePipe,
        FormField,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiButtonComponent,
        FdUiTextareaComponent,
        FdUiInlineAlertComponent,
    ],
    templateUrl: './ai-photo-review.html',
    styleUrl: './ai-photo-review.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AiPhotoReviewComponent {
    public readonly imageUrl = input.required<string | null>();
    public readonly isPreparing = input.required<boolean>();
    public readonly errorKey = input.required<string | null>();
    public readonly confirmed = output<string>();
    public readonly cancelled = output();

    private readonly description = signal('');
    protected readonly field = form(this.description, path => {
        maxLength(path, MAX_DESCRIPTION_LENGTH);
    });
    protected readonly disabled = computed(() => this.isPreparing() || this.errorKey() !== null || this.field().invalid());

    protected confirm(): void {
        if (!this.disabled()) {
            this.confirmed.emit(this.description().trim());
        }
    }
}
