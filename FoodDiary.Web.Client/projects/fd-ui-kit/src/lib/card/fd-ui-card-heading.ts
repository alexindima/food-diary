import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiHintDirective } from '../hint/fd-ui-hint.directive';
import { FdUiIconComponent } from '../icon/fd-ui-icon';
import { FdUiStopActivationDirective } from '../interaction/fd-ui-stop-activation.directive';
import { FdUiCardTitleDirective } from './fd-ui-card-title.directive';

export type FdUiCardIconTone = 'neutral' | 'info' | 'success' | 'energy' | 'accent';

@Component({
    selector: 'fd-ui-card-heading',
    imports: [FdUiCardTitleDirective, FdUiStopActivationDirective, FdUiIconComponent, FdUiButtonComponent, FdUiHintDirective],
    templateUrl: './fd-ui-card-heading.html',
    styleUrl: './fd-ui-card-heading.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiCardHeadingComponent {
    public readonly title = input.required<string>();
    public readonly headingLevel = input<number | null>(null);
    public readonly helpText = input<string | null>(null);
    public readonly description = input<string | null>(null);
    public readonly iconName = input<string | null>(null);
    public readonly iconLabel = input<string | null>(null);
    public readonly iconTone = input<FdUiCardIconTone>('neutral');

    protected readonly hasIcon = computed(() => {
        const iconName = this.iconName();
        const iconLabel = this.iconLabel();
        return (iconName !== null && iconName.length > 0) || (iconLabel !== null && iconLabel.length > 0);
    });
}
