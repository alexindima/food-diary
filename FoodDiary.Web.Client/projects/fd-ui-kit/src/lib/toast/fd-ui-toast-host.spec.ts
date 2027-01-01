import { ViewEncapsulation } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../src/testing/required-item';
import { FdUiToastService } from './fd-ui-toast.service';
import { FdUiToastHostComponent } from './fd-ui-toast-host';
import { FdUiToastItemComponent } from './fd-ui-toast-item';

const GOAL_KCAL = 2000;
const UPDATED_KCAL = 800;
const EXIT_ANIMATION_MS = 150;
const ENTER_ANIMATION_MS = 180;
const MESSAGE_DURATION = 1000;
const HALF_DURATION = MESSAGE_DURATION / 2;
const FULL_LIFETIME = ENTER_ANIMATION_MS + MESSAGE_DURATION + EXIT_ANIMATION_MS;
const MINUTE_MS = 60_000;
const SHORT_DRAG_PX = 10;
const SWIPE_PX = 80;

function element(root: HTMLElement, selector: string): HTMLElement {
    const found = root.querySelector(selector);
    if (!(found instanceof HTMLElement)) {
        throw new Error(`Missing toast element: ${selector}`);
    }
    return found;
}

let service: FdUiToastService;

beforeEach(() => {
    vi.useFakeTimers();
    service = TestBed.inject(FdUiToastService);
});

afterEach(() => {
    service.dismissAll();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
});

describe('toast progress', () => {
    it('keeps the same actionable toast in the innermost host and returns it to the page on close', () => {
        const page = TestBed.createComponent(FdUiToastHostComponent);
        const dialog = TestBed.createComponent(FdUiToastHostComponent);
        const ref = service.success('Read', { duration: 0, action: 'Undo' });
        page.detectChanges();
        dialog.detectChanges();
        expect((page.nativeElement as HTMLElement).textContent).not.toContain('Undo');
        expect((dialog.nativeElement as HTMLElement).textContent).toContain('Undo');
        dialog.destroy();
        page.detectChanges();
        const dismissed = vi.fn();
        ref.afterDismissed().subscribe(dismissed);
        element(page.nativeElement as HTMLElement, '.fd-ui-toast-host__action').click();
        vi.advanceTimersByTime(EXIT_ANIMATION_MS);
        expect(dismissed).toHaveBeenCalledWith({ dismissedByAction: true });
    });

    it('renders accessible goal progress and preserves the actual total above the goal', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        service.success('Today: 2300 / 2000 kcal', { duration: 0, progress: { value: 2300, max: 2000, label: 'Daily calorie goal' } });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const progress = host.querySelector('progress');
        expect(progress?.getAttribute('aria-label')).toBe('Daily calorie goal');
        expect(progress?.value).toBe(GOAL_KCAL);
        expect(host.textContent).toContain('2300 / 2000');
    });

    it('updates progress when a matching notification is refreshed', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        service.open('Daily progress', { duration: 0, progress: { value: 500, max: 2000, label: 'Goal' } });
        service.open('Daily progress', { duration: 0, progress: { value: 800, max: 2000, label: 'Goal' } });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('progress')).toHaveLength(1);
        expect(host.querySelector('progress')?.value).toBe(UPDATED_KCAL);
    });

    it('merges save confirmation and progress in either response order', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        const confirmation = service.success('Meal saved', { key: 'meal-feedback', duration: 0 });
        const progress = service.success('Today: 800 / 2000 kcal', {
            key: 'meal-feedback',
            duration: 0,
            progress: { value: UPDATED_KCAL, max: GOAL_KCAL, label: 'Goal' },
        });
        service.success('Meal saved', { key: 'meal-feedback', duration: 0 });
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(progress).toBe(confirmation);
        expect(service.toasts()).toHaveLength(1);
        expect(host.querySelector('progress')?.value).toBe(UPDATED_KCAL);
        expect(host.textContent).toContain('Today: 800 / 2000 kcal');
    });
});

describe('toast details', () => {
    it('limits the visible message without shortening the live text or hiding the action', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        const message = 'Removed “Whole grain oatmeal with blueberries, dried apricots and toasted almonds”';
        const undo = vi.fn();
        const options = { key: 'removal', action: 'Undo' };
        const ref = service.open(message, { ...options, messageLines: 2 });
        ref.onAction().subscribe(undo);
        fixture.detectChanges();
        const toast = element(fixture.nativeElement as HTMLElement, '[role="status"]');
        const content = element(toast, '.fd-ui-toast-host__content');
        const text = element(content, '.fd-ui-toast-host__message');
        expect(content.classList.contains('is-clamped')).toBe(true);
        expect(content.style.getPropertyValue('--message-lines')).toBe('2');
        expect(text.textContent).toBe(message);
        expect(text.title).toBe(message);
        const action = element(content, '.fd-ui-toast-host__action');
        expect(action.textContent).toBe('Undo');

        expect(service.open('Two items removed', options)).toBe(ref);
        fixture.detectChanges();
        expect(content.classList.contains('is-clamped')).toBe(false);
        expect(text.hasAttribute('title')).toBe(false);
        expect(text.textContent).toBe('Two items removed');
        action.click();
        expect(undo).toHaveBeenCalledOnce();
    });

    it('keeps retry errors until acted on and exposes the detail without a countdown', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        const action = vi.fn();
        service.error('Water not added', { action: 'Retry', detail: 'Check your connection.' }).onAction().subscribe(action);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const toast = element(host, '[role="alert"]');
        expect(toast.querySelector('svg')).toBeNull();
        const toggle = element(toast, 'button[aria-expanded="false"]');
        const detail = element(toast, '.fd-ui-toast-host__detail');
        expect(detail.hidden).toBe(true);
        expect(toggle.getAttribute('aria-controls')).toBe(detail.id);
        toggle.click();
        fixture.detectChanges();
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(detail.hidden).toBe(false);
        expect(detail.textContent).toBe('Check your connection.');
        toggle.click();
        fixture.detectChanges();
        expect(detail.hidden).toBe(true);
        vi.advanceTimersByTime(MINUTE_MS);
        fixture.detectChanges();
        const retry = element(host, '.fd-ui-toast-host__action');
        retry.click();
        retry.click();
        vi.advanceTimersByTime(EXIT_ANIMATION_MS);
        expect(action).toHaveBeenCalledOnce();
        expect(service.toasts()).toHaveLength(0);
    });

    it('keeps details open on duplicate messages and resumes the timer when a replacement removes them', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        const options = { key: 'connection', detail: 'Server unavailable', duration: MESSAGE_DURATION };
        service.error('Offline', options);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const toggle = element(host, 'button[aria-expanded]');
        toggle.click();
        fixture.detectChanges();
        service.error('Offline', options);
        fixture.detectChanges();
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        vi.advanceTimersByTime(FULL_LIFETIME);
        expect(service.toasts()).toHaveLength(1);
        service.success('Online', { key: options.key, duration: MESSAGE_DURATION });
        fixture.detectChanges();
        expect(host.querySelector('button[aria-expanded]')).toBeNull();
        vi.advanceTimersByTime(FULL_LIFETIME);
        expect(service.toasts()).toHaveLength(0);
    });
});

describe('toast countdown and gestures', () => {
    it('pauses for overlapping focus and hover, resuming only the remaining time', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        service.success('Updated', { duration: MESSAGE_DURATION, action: 'Undo' });
        fixture.detectChanges();
        const item = element(fixture.nativeElement as HTMLElement, 'fd-ui-toast-item');
        expect(item.querySelector('svg[aria-hidden="true"] circle[pathLength]')).toBeInstanceOf(SVGElement);
        vi.advanceTimersByTime(ENTER_ANIMATION_MS + HALF_DURATION);
        item.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
        const button = element(item, '.fd-ui-toast-host__action');
        button.focus();
        vi.advanceTimersByTime(FULL_LIFETIME);
        item.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
        vi.advanceTimersByTime(FULL_LIFETIME);
        expect(service.toasts()[0]?.leaving).toBe(false);
        button.blur();
        vi.advanceTimersByTime(HALF_DURATION - 1);
        expect(service.toasts()[0]?.leaving).toBe(false);
        vi.advanceTimersByTime(1);
        expect(service.toasts()[0]?.leaving).toBe(true);
    });

    it('lets the user hold an undo button through its deadline without swiping it away', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        const action = vi.fn();
        service.success('Saved', { duration: MESSAGE_DURATION, action: 'Undo' }).onAction().subscribe(action);
        fixture.detectChanges();
        const button = element(fixture.nativeElement as HTMLElement, '.fd-ui-toast-host__action');
        button.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, bubbles: true, pointerType: 'touch' }));
        vi.advanceTimersByTime(FULL_LIFETIME);
        button.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true, pointerType: 'touch' }));
        button.click();
        expect(action).toHaveBeenCalledOnce();
    });

    it('allows horizontal swipes but ignores cancelled or short gestures', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        const dismissed = vi.fn();
        service.info('Report ready', { duration: 0 }).afterDismissed().subscribe(dismissed);
        fixture.detectChanges();
        const item = element(fixture.nativeElement as HTMLElement, 'fd-ui-toast-item');
        const swipe = (clientX: number, end: string): void => {
            item.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 0 }));
            item.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX }));
            item.dispatchEvent(new PointerEvent(end, { pointerId: 1, clientX }));
        };
        swipe(SWIPE_PX, 'pointercancel');
        swipe(SHORT_DRAG_PX, 'pointerup');
        expect(service.toasts()[0]?.leaving).toBe(false);
        swipe(-SWIPE_PX, 'pointerup');
        vi.advanceTimersByTime(EXIT_ANIMATION_MS);
        expect(dismissed).toHaveBeenCalledExactlyOnceWith({ dismissedByAction: false });
    });
});

describe('toast placement and actions', () => {
    it('groups messages in the same viewport and makes urgent or negative feedback an alert', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        service.info('Changes available', { duration: 0, horizontalPosition: 'end' });
        service.open('Cannot undo', { duration: 0, appearance: 'negative', politeness: 'polite', horizontalPosition: 'end' });
        service.info('Check connection', { duration: 0, politeness: 'assertive', verticalPosition: 'top', horizontalPosition: 'start' });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const viewports = host.querySelectorAll('.fd-ui-toast-host__viewport');
        expect(viewports).toHaveLength(2);
        const bottom = host.querySelector('.fd-ui-toast-host__viewport--bottom.fd-ui-toast-host__viewport--end');
        expect(bottom?.querySelector('[role="status"]')?.textContent).toContain('Changes available');
        expect(bottom?.querySelector('[role="alert"]')?.textContent).toContain('Cannot undo');
        const top = host.querySelector('.fd-ui-toast-host__viewport--top.fd-ui-toast-host__viewport--start');
        expect(top?.querySelector('[role="alert"][aria-live="assertive"]')?.textContent).toContain('Check connection');
    });

    it('emits an action once, then dismisses after the exit animation without closing another toast', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        fixture.componentRef.setInput('closeLabel', 'Dismiss notice');
        const actionable = service.open('Meal removed', { action: 'Undo', duration: 0 });
        const other = service.open('Ready', { duration: 0 });
        const action = vi.fn();
        const dismissed = vi.fn();
        const otherDismissed = vi.fn();
        actionable.onAction().subscribe(action);
        actionable.afterDismissed().subscribe(dismissed);
        other.afterDismissed().subscribe(otherDismissed);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const undo = host.querySelector<HTMLButtonElement>('.fd-ui-toast-host__action');
        undo?.click();
        fixture.detectChanges();

        expect(action).toHaveBeenCalledOnce();
        expect(dismissed).not.toHaveBeenCalled();
        expect(undo?.disabled).toBe(true);
        undo?.click();
        vi.advanceTimersByTime(EXIT_ANIMATION_MS);
        fixture.detectChanges();
        expect(action).toHaveBeenCalledOnce();
        expect(dismissed).toHaveBeenCalledExactlyOnceWith({ dismissedByAction: true });
        expect(host.textContent).not.toContain('Meal removed');
        expect(otherDismissed).not.toHaveBeenCalled();

        host.querySelector<HTMLButtonElement>('button[aria-label="Dismiss notice"]')?.click();
        vi.advanceTimersByTime(EXIT_ANIMATION_MS);
        fixture.detectChanges();
        expect(otherDismissed).toHaveBeenCalledExactlyOnceWith({ dismissedByAction: false });
        expect(host.querySelector('.fd-ui-toast-host__viewport')).toBeNull();
    });
});

describe('Toast ring animation', () => {
    const prototype = SVGElement.prototype;
    const original = Object.getOwnPropertyDescriptor(prototype, 'animate');

    afterEach(() => {
        vi.unstubAllGlobals();
        if (original === undefined) {
            Reflect.deleteProperty(prototype, 'animate');
        } else {
            Object.defineProperty(prototype, 'animate', original);
        }
    });

    it.each([true, false])('mirrors pause, resume and exit with reduced motion set to %s', reduced => {
        const ring = { currentTime: 0, pause: vi.fn(), cancel: vi.fn() };
        const animate = vi.fn(() => ring);
        Object.defineProperty(prototype, 'animate', { configurable: true, value: animate });
        vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        const ref = service.success('Updated', { duration: MESSAGE_DURATION });
        fixture.detectChanges();
        expect(animate).toHaveBeenCalledWith([{ strokeDashoffset: '0' }, { strokeDashoffset: '100' }], {
            duration: MESSAGE_DURATION,
            delay: ENTER_ANIMATION_MS,
            fill: 'both',
            easing: reduced ? 'steps(1)' : 'linear',
        });
        const item = element(fixture.nativeElement as HTMLElement, 'fd-ui-toast-item');
        vi.advanceTimersByTime(HALF_DURATION);
        item.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
        fixture.detectChanges();
        expect(ring.pause).toHaveBeenCalledOnce();
        expect(ring.currentTime).toBe(HALF_DURATION);
        vi.advanceTimersByTime(MESSAGE_DURATION);
        item.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
        fixture.detectChanges();
        expect(ring.currentTime).toBe(HALF_DURATION);
        const starts = animate.mock.calls.length;
        ref.dismiss();
        fixture.detectChanges();
        expect(animate).toHaveBeenCalledTimes(starts);
        expect(ring.cancel).toHaveBeenCalledTimes(starts);
    });
});

describe('Toast pointer ownership', () => {
    it('keeps the timer paused between internal controls and ignores touch hover', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        service.success('Updated', { duration: MESSAGE_DURATION, action: 'Undo' });
        fixture.detectChanges();
        const item = element(fixture.nativeElement as HTMLElement, 'fd-ui-toast-item');
        const button = element(item, '.fd-ui-toast-host__action');
        item.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'touch' }));
        button.focus();
        button.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: element(item, '.fd-ui-toast-host__close') }));
        vi.advanceTimersByTime(FULL_LIFETIME);
        expect(service.toasts()[0]?.leaving).toBe(false);
        button.blur();
        vi.advanceTimersByTime(FULL_LIFETIME);
        expect(service.toasts()).toHaveLength(0);
    });

    it('captures only the primary pointer and ignores another press or release during the swipe', () => {
        const fixture = TestBed.createComponent(FdUiToastHostComponent);
        service.info('Ready', { duration: 0 });
        fixture.detectChanges();
        const debug = fixture.debugElement.query(By.css('fd-ui-toast-item'));
        const item = debug.nativeElement as HTMLElement;
        const capture = vi.fn();
        item.setPointerCapture = capture;
        const surface = element(item, '.fd-ui-toast-host__surface');
        const press = { target: document.createTextNode('Ready'), button: 0, clientX: 0, pointerId: 1, isTrusted: true };
        debug.triggerEventHandler('pointerdown', { ...press, button: 2 });
        expect(capture).not.toHaveBeenCalled();
        debug.triggerEventHandler('pointerdown', press);
        debug.triggerEventHandler('pointerdown', { ...press, pointerId: 2 });
        expect(capture).toHaveBeenCalledExactlyOnceWith(1);
        item.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, clientX: SWIPE_PX }));
        item.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2 }));
        fixture.detectChanges();
        expect(surface.style.transform).toBe('translateX(0px)');
        expect(surface.classList.contains('is-dragging')).toBe(true);
        item.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: SWIPE_PX }));
        item.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }));
        fixture.detectChanges();
        expect(surface.classList.contains('is-dragging')).toBe(false);
        expect(service.toasts()[0]?.leaving).toBe(false);
        item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();
        debug.triggerEventHandler('pointerdown', press);
        expect(capture).toHaveBeenCalledOnce();
        expect(service.toasts()[0]?.leaving).toBe(true);
    });
});

it('keeps the countdown and action available inside a shadow root and delivers undo only once', async () => {
    await TestBed.resetTestingModule()
        .configureTestingModule({ imports: [FdUiToastItemComponent] })
        .overrideComponent(FdUiToastItemComponent, { set: { encapsulation: ViewEncapsulation.ShadowDom } })
        .compileComponents();
    service = TestBed.inject(FdUiToastService);
    const fixture = TestBed.createComponent(FdUiToastItemComponent);
    const action = vi.fn();
    service.success('Saved', { action: 'Undo' }).onAction().subscribe(action);
    fixture.componentRef.setInput('entry', requiredItem(service.visibleToasts(), 0));
    fixture.componentRef.setInput('closeLabel', 'Dismiss');
    fixture.detectChanges();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot;
    expect(root?.querySelector('circle[pathLength]')).toBeInstanceOf(SVGElement);
    expect(root?.querySelector('.fd-ui-toast-host__close')?.getAttribute('aria-label')).toBe('Dismiss');
    const button = root?.querySelector<HTMLButtonElement>('.fd-ui-toast-host__action');
    button?.click();
    fixture.componentRef.setInput('entry', requiredItem(service.visibleToasts(), 0));
    fixture.detectChanges();
    expect(button?.disabled).toBe(true);
    button?.click();
    expect(action).toHaveBeenCalledOnce();
    expect(service.toasts()[0]?.leaving).toBe(true);
});
