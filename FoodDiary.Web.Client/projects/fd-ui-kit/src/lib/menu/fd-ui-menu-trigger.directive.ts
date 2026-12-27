import { type ConnectedPosition, Overlay, type OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import {
    afterNextRender,
    ChangeDetectorRef,
    computed,
    DestroyRef,
    Directive,
    effect,
    ElementRef,
    inject,
    Injector,
    input,
    ViewContainerRef,
} from '@angular/core';
import { Subscription } from 'rxjs';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import type { FdUiMenuComponent } from './fd-ui-menu';

const MENU_OFFSET_Y = 8;
const MENU_VIEWPORT_MARGIN = 8;

@Directive({
    selector: '[fdUiMenuTrigger]',
    host: {
        '[attr.aria-haspopup]': 'menu() === null ? null : "menu"',
        '[attr.aria-expanded]': 'menu() === null ? null : overlayRef?.hasAttached() ? "true" : "false"',
        '(click)': 'toggleMenuFromClick($event)',
        '(keydown)': 'toggleMenuFromKeyboard($event)',
    },
})
export class FdUiMenuTriggerDirective {
    private readonly overlay = inject(Overlay);
    private readonly changeDetector = inject(ChangeDetectorRef);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly viewContainerRef = inject(ViewContainerRef);
    private readonly button = inject(FdUiButtonComponent, { optional: true, self: true });
    private activeSubscriptions = new Subscription();

    public readonly menu = input<FdUiMenuComponent | null>(null, { alias: 'fdUiMenuTrigger' });
    public readonly fdUiMenuAlign = input<'start' | 'end'>('start');

    protected overlayRef: OverlayRef | null = null;

    private readonly positions = computed<ConnectedPosition[]>(() => [
        {
            originX: this.fdUiMenuAlign(),
            originY: 'bottom',
            overlayX: this.fdUiMenuAlign(),
            overlayY: 'top',
            offsetY: MENU_OFFSET_Y,
        },
        {
            originX: this.fdUiMenuAlign(),
            originY: 'top',
            overlayX: this.fdUiMenuAlign(),
            overlayY: 'bottom',
            offsetY: -MENU_OFFSET_Y,
        },
    ]);

    public constructor() {
        effect(() => {
            const currentMenu = this.menu();
            if (currentMenu === null && this.overlayRef?.hasAttached() === true) {
                this.close();
            }
            this.button?.setMenuState(currentMenu === null ? null : this.overlayRef?.hasAttached() === true);
        });
        this.destroyRef.onDestroy(() => {
            this.activeSubscriptions.unsubscribe();
            this.overlayRef?.dispose();
            this.button?.setMenuState(null);
        });
    }

    protected toggleMenuFromClick(event: MouseEvent): void {
        event.preventDefault();
        this.toggle();
    }

    protected toggleMenuFromKeyboard(event: KeyboardEvent): void {
        switch (event.key) {
            case 'ArrowDown':
            case 'Enter':
            case ' ': {
                event.preventDefault();
                this.open();
                break;
            }
            case 'ArrowUp': {
                event.preventDefault();
                this.open('last');
                break;
            }
            case 'Escape': {
                if (this.overlayRef?.hasAttached() === true) {
                    event.preventDefault();
                    event.stopPropagation();
                    this.close();
                }
                break;
            }
        }
    }

    protected toggle(): void {
        if (this.overlayRef?.hasAttached() === true) {
            this.close();
            return;
        }

        this.open();
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- Public container orchestration API.
    public isOpen(): boolean {
        return this.overlayRef?.hasAttached() === true;
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- Public container orchestration API.
    public open(focusTarget: 'first' | 'last' | 'none' = 'first'): void {
        const menu = this.menu();
        if (menu === null) {
            return;
        }

        const overlayRef = this.getOverlayRef();
        if (overlayRef.hasAttached()) {
            return;
        }

        this.activeSubscriptions.unsubscribe();
        this.activeSubscriptions = new Subscription();
        this.activeSubscriptions.add(
            menu.closed.subscribe(() => {
                this.close();
            }),
        );
        this.activeSubscriptions.add(
            overlayRef.backdropClick().subscribe(() => {
                this.close();
            }),
        );
        this.activeSubscriptions.add(
            overlayRef.keydownEvents().subscribe(event => {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    this.close();
                    return;
                }

                if (event.key === 'Tab') {
                    // Anchor the browser's default Tab movement before removing the focused portal.
                    this.close();
                }
            }),
        );

        overlayRef.updateSize({ minWidth: this.elementRef.nativeElement.getBoundingClientRect().width });
        overlayRef.attach(new TemplatePortal(menu.templateRef, this.viewContainerRef));
        this.changeDetector.markForCheck();
        afterNextRender(
            () => {
                if (overlayRef.hasAttached()) {
                    overlayRef.updatePosition();
                }
            },
            { injector: this.injector },
        );
        this.button?.setMenuState(true);
        if (focusTarget === 'last') {
            menu.focusLastItem();
            return;
        }

        if (focusTarget !== 'none') {
            menu.focusFirstItem();
        }
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- Public container orchestration API.
    public close(restoreFocus = true): void {
        if (this.overlayRef?.hasAttached() !== true) {
            return;
        }

        this.overlayRef.detach();
        this.changeDetector.markForCheck();
        this.button?.setMenuState(false);
        if (restoreFocus) {
            if (this.button !== null) {
                this.button.focus();
            } else {
                this.elementRef.nativeElement.focus();
            }
        }
    }

    private getOverlayRef(): OverlayRef {
        if (this.overlayRef !== null) {
            return this.overlayRef;
        }

        this.overlayRef = this.overlay.create({
            hasBackdrop: true,
            backdropClass: 'cdk-overlay-transparent-backdrop',
            positionStrategy: this.overlay
                .position()
                .flexibleConnectedTo(this.elementRef)
                .withLockedPosition()
                .withFlexibleDimensions(false)
                .withPush(true)
                .withViewportMargin(MENU_VIEWPORT_MARGIN)
                .withPositions(this.positions()),
            scrollStrategy: this.overlay.scrollStrategies.reposition(),
            panelClass: 'fd-ui-menu-panel',
        });

        return this.overlayRef;
    }
}
