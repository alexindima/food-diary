import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    input,
    linkedSignal,
    signal,
    viewChild,
} from '@angular/core';

import { FdUiIconComponent } from '../icon/fd-ui-icon';
import { type FdUiToastAppearance, FdUiToastService, type ToastPresentation } from './fd-ui-toast.service';
import { TOAST_ENTER_MS } from './toast-timer';

const ICONS: Record<FdUiToastAppearance, string> = {
    default: 'notifications',
    positive: 'check',
    negative: 'error_outline',
    warning: 'warning',
    info: 'info',
};
const SWIPE_THRESHOLD = 44;
const MS_PER_SECOND = 1000;

@Component({
    selector: 'fd-ui-toast-item',
    imports: [FdUiIconComponent],
    templateUrl: './fd-ui-toast-item.html',
    styleUrl: './fd-ui-toast-item.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(pointerenter)': 'hover($event, true)',
        '(pointerleave)': 'hover($event, false)',
        '(pointerdown)': 'press($event)',
        '(pointermove)': 'move($event)',
        '(pointerup)': 'release($event)',
        '(pointercancel)': 'release($event)',
        '(lostpointercapture)': 'release($event)',
        '(focusin)': 'entry().timer.setPaused("focus", true)',
        '(focusout)': 'blur($event)',
        '(keydown.escape)': 'dismiss()',
    },
})
export class FdUiToastItemComponent {
    private readonly service = inject(FdUiToastService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);
    private readonly arc = viewChild<ElementRef<SVGCircleElement>>('arc');

    public readonly entry = input.required<ToastPresentation>();
    public readonly closeLabel = input.required<string>();
    protected readonly toast = computed(() => this.entry().toast);
    protected readonly icon = computed(() => this.toast().icon ?? ICONS[this.toast().appearance]);
    protected readonly expanded = linkedSignal({ source: computed(() => this.toast().detail), computation: () => false });
    protected readonly shift = signal(0);
    protected readonly dragging = signal(false);

    private pointerId?: number;
    private origin = 0;

    public constructor() {
        afterRenderEffect(onCleanup => {
            const circle = this.arc()?.nativeElement;
            const { toast, timer } = this.entry();
            if (typeof circle?.animate !== 'function' || toast.leaving) {
                return;
            }

            const reduced = circle.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches === true;
            const ring = circle.animate([{ strokeDashoffset: '0' }, { strokeDashoffset: '100' }], {
                duration: toast.duration,
                delay: TOAST_ENTER_MS,
                easing: reduced ? `steps(${Math.ceil(toast.duration / MS_PER_SECOND)})` : 'linear',
                fill: 'both',
            });
            ring.currentTime = timer.elapsed;
            if (timer.paused()) {
                ring.pause();
            }
            onCleanup(() => {
                ring.cancel();
            });
        });

        this.destroyRef.onDestroy(() => {
            const timer = this.entry().timer;
            timer.setPaused('focus', false);
            timer.setPaused('hover', false);
            timer.setPaused('press', false);
            timer.setPaused('details', false);
        });
    }

    protected toggleDetails(): void {
        this.expanded.update(value => !value);
        this.entry().timer.setPaused('details', this.expanded());
    }

    protected hover(event: PointerEvent, hovering: boolean): void {
        if (event.pointerType === 'mouse') {
            this.entry().timer.setPaused('hover', hovering);
        }
    }

    protected blur(event: FocusEvent): void {
        if (!(event.relatedTarget instanceof Node && this.host.nativeElement.contains(event.relatedTarget))) {
            this.entry().timer.setPaused('focus', false);
        }
    }

    protected press(event: PointerEvent): void {
        if (this.pointerId !== undefined || event.button !== 0 || this.toast().leaving) {
            return;
        }
        this.pointerId = event.pointerId;
        const button = event.target instanceof Element ? event.target.closest('button') : null;
        this.entry().timer.setPaused('press', true);
        this.origin = event.clientX;
        this.dragging.set(button === null);
        const target = button ?? this.host.nativeElement;
        if (typeof target.setPointerCapture === 'function' && event.isTrusted) {
            target.setPointerCapture(event.pointerId);
        }
    }

    protected move(event: PointerEvent): void {
        if (this.dragging() && event.pointerId === this.pointerId) {
            this.shift.set(event.clientX - this.origin);
        }
    }

    protected release(event: PointerEvent): void {
        if (event.pointerId !== this.pointerId) {
            return;
        }
        this.pointerId = undefined;
        this.dragging.set(false);
        if (event.type === 'pointerup' && Math.abs(this.shift()) >= SWIPE_THRESHOLD) {
            this.shift.set(Math.sign(this.shift()) * this.host.nativeElement.offsetWidth);
            this.dismiss();
        } else {
            this.shift.set(0);
            this.entry().timer.setPaused('press', false);
        }
    }

    protected dismiss(): void {
        this.service.dismiss(this.toast().id);
    }

    protected act(): void {
        this.service.triggerAction(this.toast().id);
    }
}
