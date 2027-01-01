import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiEmptyStateComponent } from './fd-ui-empty-state';

@Component({
    imports: [FdUiEmptyStateComponent],
    template: '<fd-ui-empty-state [title]="title" [message]="message" [appearance]="appearance"></fd-ui-empty-state>',
})
class TestHostComponent {
    public title: string | null = 'Nothing here';
    public message = 'Start by adding an item.';
    public appearance: 'default' | 'compact' = 'default';
}

@Component({
    imports: [FdUiButtonComponent, FdUiEmptyStateComponent],
    template: `
        <fd-ui-empty-state appearance="card" [inlineAction]="inline()" [caption]="caption()" [message]="hint()">
            <span fdUiEmptyIllustration class="scale" aria-hidden="true"></span>
            <fd-ui-button fdUiEmptyAction cardAction="outline" (click)="record()">Add measurement</fd-ui-button>
        </fd-ui-empty-state>
    `,
})
class MeasurementHostComponent {
    public readonly inline = signal(false);
    public readonly caption = signal(false);
    public readonly hint = signal('Enter your weight.');
    public records = 0;

    public record(): void {
        this.records++;
    }
}

@Component({
    imports: [FdUiEmptyStateComponent],
    template: `
        <fd-ui-empty-state appearance="card" aria-hidden="true" title="First entry" [message]="hint()">
            <span fdUiEmptyPlaceholder class="copy-skeleton"></span>
            <span fdUiEmptyAction class="action-skeleton"></span>
        </fd-ui-empty-state>
    `,
})
class MeasurementSkeletonHostComponent {
    public readonly hint = signal('Enter your weight.');
}

describe('FdUiEmptyStateComponent', () => {
    function host(fixture: ComponentFixture<TestHostComponent>): HTMLElement {
        return fixture.nativeElement as HTMLElement;
    }

    function requireElement(fixture: ComponentFixture<TestHostComponent>, selector: string): HTMLElement {
        const element = host(fixture).querySelector<HTMLElement>(selector);
        if (element === null) {
            throw new Error(`Expected element ${selector} to exist.`);
        }

        return element;
    }

    async function createComponentAsync(appearance: 'default' | 'compact' = 'default'): Promise<ComponentFixture<TestHostComponent>> {
        await TestBed.configureTestingModule({
            imports: [TestHostComponent],
        }).compileComponents();

        const fixture = TestBed.createComponent(TestHostComponent);
        fixture.componentInstance['appearance'] = appearance;
        fixture.detectChanges();
        return fixture;
    }

    it('renders title and message', async () => {
        const fixture = await createComponentAsync();
        expect(host(fixture).textContent).toContain('Nothing here');
        expect(host(fixture).textContent).toContain('Start by adding an item.');
    });

    it('applies compact appearance class', async () => {
        const fixture = await createComponentAsync('compact');
        const emptyState = requireElement(fixture, 'fd-ui-empty-state');
        expect(emptyState.classList.contains('fd-ui-empty-state--compact')).toBe(true);
    });
});

describe('Illustrated card states', () => {
    it('omits unused copy and removes the fallback illustration when the icon is cleared', () => {
        const fixture = TestBed.createComponent(FdUiEmptyStateComponent);
        const hostElement = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('appearance', 'card');
        fixture.componentRef.setInput('title', 'No entries');
        fixture.detectChanges();
        expect(hostElement.querySelector('fd-ui-icon')).toBeInstanceOf(HTMLElement);
        expect(hostElement.textContent).toContain('No entries');
        expect(hostElement.querySelector('.fd-ui-empty-state__message')).toBeNull();

        fixture.componentRef.setInput('title', null);
        fixture.componentRef.setInput('icon', null);
        fixture.componentRef.setInput('message', 'Add a measurement.');
        fixture.detectChanges();
        expect(hostElement.querySelector('fd-ui-icon')).toBeNull();
        expect(hostElement.querySelector('.fd-ui-empty-state__title')).toBeNull();
        expect(hostElement.textContent.trim()).toBe('Add a measurement.');
    });

    it('keeps the custom illustration, focused action and click handler when the card layout and text change', () => {
        const fixture = TestBed.createComponent(MeasurementHostComponent);
        fixture.detectChanges();
        const hostElement = fixture.nativeElement as HTMLElement;
        const illustration = hostElement.querySelector('.scale');
        const control = hostElement.querySelector('button');
        expect(illustration).toBeInstanceOf(HTMLElement);
        expect(hostElement.querySelector('fd-ui-icon')).toBeNull();
        expect(hostElement.querySelectorAll('button')).toHaveLength(1);
        if (control === null) {
            throw new Error('Missing measurement action.');
        }
        expect(control.textContent.trim()).toBe('Add measurement');
        control.focus();
        fixture.componentInstance.inline.set(true);
        fixture.componentInstance.caption.set(true);
        fixture.componentInstance.hint.set('Record a second day to see the trend.');
        fixture.detectChanges();

        expect(hostElement.querySelector('.fd-ui-empty-state--inline-action')).toBeInstanceOf(HTMLElement);
        expect(hostElement.querySelector('.fd-ui-empty-state__message.fd-ui-caption')?.textContent.trim()).toBe(
            'Record a second day to see the trend.',
        );
        expect(hostElement.querySelector('.scale')).toBe(illustration);
        expect(hostElement.querySelector('button')).toBe(control);
        expect(document.activeElement).toBe(control);
        control.click();
        expect(fixture.componentInstance.records).toBe(1);
    });

    it('retains localized sizing copy with the loading placeholders and no interactive action', () => {
        const fixture = TestBed.createComponent(MeasurementSkeletonHostComponent);
        fixture.detectChanges();
        const hostElement = fixture.nativeElement as HTMLElement;
        expect(hostElement.querySelector('.copy-skeleton')).toBeInstanceOf(HTMLElement);
        expect(hostElement.querySelector('.action-skeleton')).toBeInstanceOf(HTMLElement);
        expect(hostElement.querySelector('button')).toBeNull();
        expect(hostElement.textContent).toContain('First entry');
        fixture.componentInstance.hint.set('Record your weight to follow changes over time.');
        fixture.detectChanges();
        expect(hostElement.textContent).toContain('Record your weight to follow changes over time.');
    });
});
