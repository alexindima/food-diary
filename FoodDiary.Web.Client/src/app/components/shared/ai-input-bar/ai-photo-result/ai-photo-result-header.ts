import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

@Component({
    selector: 'fd-ai-photo-result-header',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, FdUiHintDirective],
    templateUrl: './ai-photo-result-header.html',
    styleUrl: './ai-photo-result-header.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class AiPhotoResultHeaderComponent {
    public readonly titleKey = input.required<string>();
    public readonly photo = input.required<boolean>();
    public readonly hasAnnotations = input.required<boolean>();
    public readonly annotationsVisible = input.required<boolean>();
    public readonly annotationsToggled = output();
    public readonly dismissed = output();
}
