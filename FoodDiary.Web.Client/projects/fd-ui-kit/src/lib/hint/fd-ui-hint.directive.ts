import { type ConnectedPosition, type FlexibleConnectedPositionStrategy, Overlay, type OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { DOCUMENT } from '@angular/common';
import {
    afterEveryRender,
    booleanAttribute,
    type ComponentRef,
    DestroyRef,
    Directive,
    effect,
    ElementRef,
    inject,
    input,
    TemplateRef,
} from '@angular/core';
import { merge } from 'rxjs';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FD_UI_HINT_SHOW_DELAY_MS } from './fd-ui-hint.tokens';
import { FdUiHintOverlayComponent } from './fd-ui-hint-overlay';

type HintContent = string | TemplateRef<unknown> | null;
type HintPosition = 'top' | 'bottom' | 'left' | 'right';

const OVERLAY_VIEWPORT_MARGIN = 8;
const OVERLAY_POSITION_OFFSET = 10;
const HINT_POSITIONS: Record<HintPosition, ConnectedPosition[]> = {
    top: [
        {
            originX: 'center',
            originY: 'top',
            overlayX: 'center',
            overlayY: 'bottom',
            offsetY: -OVERLAY_POSITION_OFFSET,
        },
        {
            originX: 'center',
            originY: 'bottom',
            overlayX: 'center',
            overlayY: 'top',
            offsetY: OVERLAY_POSITION_OFFSET,
        },
    ],
    bottom: [
        {
            originX: 'center',
            originY: 'bottom',
            overlayX: 'center',
            overlayY: 'top',
            offsetY: OVERLAY_POSITION_OFFSET,
        },
        {
            originX: 'center',
            originY: 'top',
            overlayX: 'center',
            overlayY: 'bottom',
            offsetY: -OVERLAY_POSITION_OFFSET,
        },
    ],
    left: [
        {
            originX: 'start',
            originY: 'center',
            overlayX: 'end',
            overlayY: 'center',
            offsetX: -OVERLAY_POSITION_OFFSET,
        },
        {
            originX: 'end',
            originY: 'center',
            overlayX: 'start',
            overlayY: 'center',
            offsetX: OVERLAY_POSITION_OFFSET,
        },
    ],
    right: [
        {
            originX: 'end',
            originY: 'center',
            overlayX: 'start',
            overlayY: 'center',
            offsetX: OVERLAY_POSITION_OFFSET,
        },
        {
            originX: 'start',
            originY: 'center',
            overlayX: 'end',
            overlayY: 'center',
            offsetX: -OVERLAY_POSITION_OFFSET,
        },
    ],
};

let nextHintId = 0;

@Directive({
    selector: '[fdUiHint]',
    host: {
        '(pointerenter)': 'onPointerEnter($event)',
        '(pointerleave)': 'onPointerLeave($event)',
        '(focusin)': 'onFocusIn()',
        '(focusout)': 'onFocusOut()',
        '(click)': 'toggleHint($event)',
        '(keydown.escape)': 'dismiss($event)',
    },
})
export class FdUiHintDirective {
    private readonly defaultShowDelayMs = inject(FD_UI_HINT_SHOW_DELAY_MS);
    private readonly overlay = inject(Overlay);
    private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);
    private readonly document = inject(DOCUMENT);
    private readonly button = inject(FdUiButtonComponent, { self: true, optional: true });

    public readonly fdUiHint = input<HintContent>(null);
    public readonly fdUiHintToggleOnClick = input(false, { transform: booleanAttribute });
    public readonly fdUiHintHtml = input(false);
    public readonly fdUiHintContext = input<Record<string, unknown> | null>(null);
    public readonly fdUiHintShowDelay = input(this.defaultShowDelayMs);
    public readonly fdUiHintFocusShowDelay = input(0);
    public readonly fdUiHintHideDelay = input(0);
    public readonly fdUiHintPosition = input<HintPosition>('bottom');
    public readonly fdUiHintDisabled = input(false, { transform: booleanAttribute });
    private readonly tooltipId = `fd-ui-hint-${nextHintId++}`;
    private overlayRef: OverlayRef | null = null;
    private hintRef: ComponentRef<FdUiHintOverlayComponent> | null = null;
    private positionStrategy: FlexibleConnectedPositionStrategy | null = null;
    private activated = false;
    private showTimeoutId: number | null = null;
    private hideTimeoutId: number | null = null;

    public constructor() {
        effect(() => {
            const content = this.fdUiHint();
            const disabled = this.fdUiHintDisabled();
            const context = this.fdUiHintContext();
            const html = this.fdUiHintHtml();
            const positions = this.getPositions();
            const hintRef = this.hintRef;
            if (disabled || !this.hasContent()) {
                this.clearTimers();
                this.hide();
            } else if (content !== null && hintRef !== null) {
                this.updateContent(hintRef, content, context, html);
                this.positionStrategy?.withPositions(positions);
                this.overlayRef?.updatePosition();
            }
        });
        afterEveryRender(() => {
            if (this.overlayRef?.hasAttached() === true) {
                this.syncAriaDescribedBy(true);
            }
        });
        this.destroyRef.onDestroy(() => {
            this.clearTimers();
            this.syncAriaDescribedBy(false);
            this.destroyOverlay();
        });
    }

    protected onPointerEnter(event: PointerEvent): void {
        if (event.pointerType !== 'touch') {
            this.queueShow(this.fdUiHintShowDelay());
        }
    }

    protected onPointerLeave(event: PointerEvent): void {
        if (event.pointerType !== 'touch') {
            this.queueHide();
        }
    }

    protected onFocusIn(): void {
        if (!this.isKeyboardVisibleFocus()) {
            return;
        }

        this.queueShow(this.fdUiHintFocusShowDelay());
    }

    protected onFocusOut(): void {
        this.queueHide();
    }

    protected toggleHint(event: MouseEvent): void {
        this.cancelPendingDisplay();
        // Tab can show the preview before Enter or Space activates the button.
        const keyboardPreview = event.detail === 0 && !this.activated && this.isKeyboardVisibleFocus();
        if (this.fdUiHintToggleOnClick() && (keyboardPreview || this.overlayRef?.hasAttached() !== true)) {
            this.show();
            this.activated = this.overlayRef?.hasAttached() === true;
        } else {
            this.hide();
        }
    }

    protected dismiss(event?: Event): void {
        if (this.fdUiHintToggleOnClick() && this.overlayRef?.hasAttached() === true) {
            event?.stopPropagation();
        }
        this.cancelPendingDisplay();
        this.hide();
    }

    private isKeyboardVisibleFocus(): boolean {
        const host: HTMLElement = this.elementRef.nativeElement;
        const focused = this.document.activeElement;
        return host.matches(':focus-visible') || (focused !== null && host.contains(focused) && focused.matches(':focus-visible'));
    }

    private queueShow(delay: number): void {
        if (!this.hasContent() || this.fdUiHintDisabled()) {
            return;
        }

        this.clearHideTimer();

        if (this.showTimeoutId !== null) {
            return;
        }

        const browserWindow = this.document.defaultView;
        if (browserWindow === null) {
            this.show();
            return;
        }

        this.showTimeoutId = browserWindow.setTimeout(() => {
            this.showTimeoutId = null;
            this.show();
        }, delay);
    }

    private queueHide(): void {
        this.clearShowTimer();

        if (this.hideTimeoutId !== null) {
            return;
        }

        const browserWindow = this.document.defaultView;
        if (browserWindow === null) {
            this.hide();
            return;
        }

        this.hideTimeoutId = browserWindow.setTimeout(() => {
            this.hideTimeoutId = null;
            this.hide();
        }, this.fdUiHintHideDelay());
    }

    private show(): void {
        const content = this.fdUiHint();
        if (content === null || !this.hasContent() || this.fdUiHintDisabled()) {
            return;
        }

        this.overlayRef ??= this.createOverlay();
        this.positionStrategy?.withPositions(this.getPositions());

        if (this.overlayRef.hasAttached()) {
            return;
        }

        const portal = new ComponentPortal(FdUiHintOverlayComponent);
        const hintRef = this.overlayRef.attach(portal);
        this.hintRef = hintRef;
        this.overlayRef.overlayElement.style.pointerEvents = 'none';
        this.trackArrow(this.overlayRef, hintRef);
        this.updateContent(hintRef, content, this.fdUiHintContext(), this.fdUiHintHtml());
        this.syncAriaDescribedBy(true);
    }

    private trackArrow(overlay: OverlayRef, ref: ComponentRef<FdUiHintOverlayComponent>): void {
        const view = this.document.defaultView;
        if (view === null || this.positionStrategy === null) {
            return;
        }

        const trigger = this.elementRef.nativeElement;
        const host: unknown = ref.location.nativeElement;
        if (!(host instanceof view.HTMLElement)) {
            return;
        }
        const pane = overlay.overlayElement;
        const placement = this.positionStrategy.positionChanges.subscribe(({ connectionPair: pair }) => {
            const startIsLeft = overlay.getDirection() === 'ltr';
            const horizontalSide = (pair.overlayX === 'start') === startIsLeft ? 'left' : 'right';
            host.dataset['arrowSide'] = pair.overlayY === 'center' ? horizontalSide : pair.overlayY;
        });

        // CDK can push the pane along an edge without emitting a new connection pair.
        // Observe only the pane and write to its child, outside of the entrance animation.
        const movement = new view.MutationObserver(() => {
            const source = trigger.getBoundingClientRect();
            const bounds = pane.getBoundingClientRect();
            const side = host.dataset['arrowSide'];
            const offset =
                side === 'top' || side === 'bottom'
                    ? source.left + source.width / 2 - bounds.left
                    : source.top + source.height / 2 - bounds.top;
            host.style.setProperty('--fd-hint-arrow-offset', `${offset}px`);
        });
        movement.observe(pane, { attributes: true, attributeFilter: ['style'] });
        const size =
            typeof view.ResizeObserver === 'function'
                ? new view.ResizeObserver(() => {
                      overlay.updatePosition();
                  })
                : null;
        size?.observe(trigger);
        size?.observe(pane);
        ref.onDestroy(() => {
            placement.unsubscribe();
            movement.disconnect();
            size?.disconnect();
        });
    }

    private updateContent(
        ref: ComponentRef<FdUiHintOverlayComponent>,
        content: Exclude<HintContent, null>,
        context: Record<string, unknown> | null,
        html: boolean,
    ): void {
        ref.setInput('tooltipId', this.tooltipId);
        ref.setInput('contentContext', context);

        if (content instanceof TemplateRef) {
            ref.setInput('contentTemplate', content);
            ref.setInput('contentText', null);
            ref.setInput('contentHtml', null);
        } else if (html) {
            ref.setInput('contentTemplate', null);
            ref.setInput('contentText', null);
            ref.setInput('contentHtml', content);
        } else {
            ref.setInput('contentTemplate', null);
            ref.setInput('contentText', content);
            ref.setInput('contentHtml', null);
        }
    }

    private hide(): void {
        this.activated = false;
        const overlayRef = this.overlayRef;
        if (overlayRef?.hasAttached() !== true) {
            return;
        }

        overlayRef.detach();
        this.hintRef = null;
        this.syncAriaDescribedBy(false);
    }

    private createOverlay(): OverlayRef {
        this.positionStrategy = this.overlay
            .position()
            .flexibleConnectedTo(this.elementRef)
            .withFlexibleDimensions(false)
            .withViewportMargin(OVERLAY_VIEWPORT_MARGIN)
            .withPositions(this.getPositions());

        const overlay = this.overlay.create({
            positionStrategy: this.positionStrategy,
            scrollStrategy: this.overlay.scrollStrategies.reposition(),
            panelClass: 'fd-ui-hint-panel',
            eventPredicate: event =>
                event instanceof KeyboardEvent
                    ? event.key === 'Escape'
                    : this.fdUiHintToggleOnClick() && !event.composedPath().includes(this.elementRef.nativeElement),
        });
        merge(overlay.keydownEvents(), overlay.outsidePointerEvents()).subscribe(() => {
            this.dismiss();
        });
        return overlay;
    }

    private getPositions(): ConnectedPosition[] {
        return HINT_POSITIONS[this.fdUiHintPosition()];
    }

    private hasContent(): boolean {
        const content = this.fdUiHint();
        if (content instanceof TemplateRef) {
            return true;
        }

        if (content === null) {
            return false;
        }

        return content.trim().length > 0;
    }

    private syncAriaDescribedBy(isVisible: boolean): void {
        const host: HTMLElement = this.elementRef.nativeElement;
        this.button?.setHintDescription(isVisible ? this.tooltipId : null);
        const tokens = new Set(
            (host.getAttribute('aria-describedby') ?? '')
                .split(/\s+/)
                .map((token: string) => token.trim())
                .filter((token: string) => token.length > 0),
        );

        if (isVisible) {
            tokens.add(this.tooltipId);
        } else {
            tokens.delete(this.tooltipId);
        }

        const value = Array.from(tokens).join(' ');
        if (value.length > 0) {
            host.setAttribute('aria-describedby', value);
            return;
        }

        host.removeAttribute('aria-describedby');
    }

    private clearTimers(): void {
        this.clearShowTimer();
        this.clearHideTimer();
    }

    private cancelPendingDisplay(): void {
        this.clearShowTimer();
        this.clearHideTimer();
    }

    private clearShowTimer(): void {
        if (this.showTimeoutId !== null) {
            this.document.defaultView?.clearTimeout(this.showTimeoutId);
            this.showTimeoutId = null;
        }
    }

    private clearHideTimer(): void {
        if (this.hideTimeoutId !== null) {
            this.document.defaultView?.clearTimeout(this.hideTimeoutId);
            this.hideTimeoutId = null;
        }
    }

    private destroyOverlay(): void {
        this.overlayRef?.dispose();
        this.overlayRef = null;
        this.hintRef = null;
        this.positionStrategy = null;
    }
}
