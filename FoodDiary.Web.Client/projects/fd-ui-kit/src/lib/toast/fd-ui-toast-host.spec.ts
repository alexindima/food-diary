import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FdUiToastService } from './fd-ui-toast.service';
import { FdUiToastHostComponent } from './fd-ui-toast-host';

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
