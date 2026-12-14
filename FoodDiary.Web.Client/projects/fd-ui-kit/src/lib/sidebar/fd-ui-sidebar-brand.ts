import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

@Component({
    selector: 'fd-ui-sidebar-brand',
    templateUrl: './fd-ui-sidebar-brand.html',
    styleUrl: './fd-ui-sidebar-brand.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.fd-ui-sidebar__brand--collapsed]': 'collapsed()' },
})
export class FdUiSidebarBrandComponent {
    public readonly brandTitle = input.required<string>();
    public readonly brandSubtitle = input<string | undefined>();
    public readonly logoText = input<string | undefined>();
    public readonly logoMaskUrl = input<string | undefined>();
    public readonly collapsed = input(false);

    protected readonly logoMaskStyle = computed(() => {
        const url = this.logoMaskUrl();

        return url === undefined || url.length === 0 ? undefined : `url('${url}')`;
    });
}
