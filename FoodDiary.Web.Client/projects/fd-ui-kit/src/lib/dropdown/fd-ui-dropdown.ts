import { CdkConnectedOverlay } from '@angular/cdk/overlay';
import { afterRenderEffect, ChangeDetectionStrategy, Component, input, output, viewChild } from '@angular/core';

@Component({
    selector: 'fd-ui-dropdown',
    imports: [CdkConnectedOverlay],
    templateUrl: './fd-ui-dropdown.html',
    styleUrl: './fd-ui-dropdown.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiDropdownComponent {
    private readonly overlay = viewChild.required(CdkConnectedOverlay);
    public readonly origin = input.required<HTMLElement>();
    public readonly ariaLabel = input.required<string>();
    public readonly dismissed = output();

    public constructor() {
        afterRenderEffect(onCleanup => {
            const origin = this.origin();
            const panel = this.overlay().overlayRef;
            // CDK matches the initial width, but the field can resize while the panel is open.
            if (typeof ResizeObserver !== 'undefined') {
                const observer = new ResizeObserver(() => {
                    panel.updateSize({ width: origin.getBoundingClientRect().width });
                    panel.updatePosition();
                });
                observer.observe(origin);
                onCleanup(() => {
                    observer.disconnect();
                });
            }
            if (typeof IntersectionObserver !== 'undefined') {
                const visibility = new IntersectionObserver(([entry]) => {
                    if (entry?.isIntersecting === false) {
                        this.dismissed.emit();
                    }
                });
                visibility.observe(origin);
                onCleanup(() => {
                    visibility.disconnect();
                });
            }
        });
    }

    protected onKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
            event.preventDefault();
            event.stopPropagation();
            this.origin().focus({ preventScroll: true });
            this.dismissed.emit();
        }
    }

    protected onFocusOut(event: FocusEvent, panel: HTMLElement): void {
        const next = event.relatedTarget;
        if (next instanceof Node && !panel.contains(next) && !this.origin().contains(next)) {
            this.dismissed.emit();
        }
    }
}
