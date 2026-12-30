import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent, FdUiMenuComponent, FdUiMenuItemComponent, FdUiMenuTriggerDirective } from 'fd-ui-kit';

export type PublicHeaderAppearance = { label: string; icon: string };

@Component({
    selector: 'fd-public-header-menu',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, FdUiMenuComponent, FdUiMenuItemComponent, FdUiMenuTriggerDirective],
    templateUrl: './public-header-menu.html',
    styleUrl: './public-header-menu.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicHeaderMenuComponent {
    public readonly links = input.required<ReadonlyArray<{ label: string; path: string }>>();
    public readonly appearance = input<PublicHeaderAppearance>();
    public readonly showInstall = input.required<boolean>();
    public readonly installRequested = output<FdUiButtonComponent>();
    public readonly appearanceRequested = output();
}
