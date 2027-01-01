import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FdUiCardHeaderDirective, FdUiCardHeadingComponent, type FdUiCardIconTone } from 'fd-ui-kit';

@Component({
    selector: 'fd-dashboard-widget-frame',
    imports: [FdUiCardHeaderDirective, FdUiCardHeadingComponent],
    templateUrl: './dashboard-widget-frame.html',
    styleUrl: './dashboard-widget-frame.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardWidgetFrameComponent {
    public readonly title = input.required<string>();
    public readonly headingLevel = input<number | null>(null);
    public readonly helpText = input<string | null>(null);
    public readonly description = input<string | null>(null);
    public readonly iconName = input<string | null>(null);
    public readonly iconLabel = input<string | null>(null);
    public readonly iconTone = input<FdUiCardIconTone>('neutral');
}
