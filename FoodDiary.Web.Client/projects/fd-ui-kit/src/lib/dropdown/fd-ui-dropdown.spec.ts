import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { FdUiDropdownComponent } from './fd-ui-dropdown';

@Component({
    imports: [FdUiDropdownComponent],
    template: `
        <button #trigger type="button" aria-haspopup="dialog" [attr.aria-expanded]="shown()" (click)="shown.set(!shown())">
            Choose city
        </button>
        @if (shown()) {
            <fd-ui-dropdown [origin]="trigger" ariaLabel="Choose city" (dismissed)="shown.set(false)">
                <input aria-label="Search" />
            </fd-ui-dropdown>
        }
        <button class="outside" type="button">Other setting</button>
    `,
})
class TestHostComponent {
    protected readonly shown = signal(false);
}

const triggerWidth = 312;

function openDropdown(): {
    fixture: ComponentFixture<TestHostComponent>;
    trigger: HTMLButtonElement;
    outside: HTMLButtonElement;
    panel: HTMLElement;
    input: HTMLInputElement;
} {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const trigger = host.querySelector('[aria-haspopup="dialog"]');
    const outside = host.querySelector('.outside');
    if (!(trigger instanceof HTMLButtonElement) || !(outside instanceof HTMLButtonElement)) {
        throw new Error('Expected both controls in the test host');
    }
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, triggerWidth));
    trigger.click();
    fixture.detectChanges();
    const panel = document.querySelector('[role="dialog"][aria-label="Choose city"]');
    const input = panel?.querySelector('input');
    if (!(panel instanceof HTMLElement) || !(input instanceof HTMLInputElement)) {
        throw new Error('Expected a labelled dropdown with its projected input');
    }
    return { fixture, trigger, outside, panel, input };
}

describe('FdUiDropdownComponent', () => {
    it('matches the trigger width and allows interaction inside until an outside click', () => {
        const { fixture, trigger, outside, panel, input } = openDropdown();
        expect(document.querySelector('.cdk-overlay-backdrop')).toBeNull();
        expect(panel.closest<HTMLElement>('.cdk-overlay-pane')?.style.width).toBe(`${triggerWidth}px`);
        input.focus();
        input.click();
        fixture.detectChanges();
        expect(panel.isConnected).toBe(true);
        expect(trigger.getAttribute('aria-expanded')).toBe('true');

        outside.click();
        fixture.detectChanges();
        expect(panel.isConnected).toBe(false);
    });

    it('dismisses when focus leaves the panel without stealing it back', () => {
        const { fixture, outside, panel, input } = openDropdown();
        input.focus();
        outside.focus();
        fixture.detectChanges();
        expect(panel.isConnected).toBe(false);
        expect(document.activeElement).toBe(outside);
    });

    it('returns focus to the trigger when Escape dismisses the dropdown', () => {
        const { fixture, trigger, panel, input } = openDropdown();
        input.focus();
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        fixture.detectChanges();
        expect(panel.isConnected).toBe(false);
        expect(document.activeElement).toBe(trigger);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
    });

    it('leaves the trigger in charge of toggling without reopening on its own outside click', () => {
        const { fixture, trigger, panel } = openDropdown();
        trigger.click();
        fixture.detectChanges();
        expect(panel.isConnected).toBe(false);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
    });
});
