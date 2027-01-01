import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiCardComponent } from './fd-ui-card';
import { FdUiCardFooterDirective, type FdUiCardFooterLayout } from './fd-ui-card-footer.directive';

@Component({
    imports: [FdUiButtonComponent, FdUiCardComponent, FdUiCardFooterDirective],
    template: `
        <fd-ui-card>
            <footer class="context" [fdUiCardFooter]="layout()" [fdUiCardDivider]="divided()">
                <span role="status">Today</span>
                <fd-ui-button [cardAction]="divided() ? 'tinted' : 'outline'" (click)="toggle()">Edit</fd-ui-button>
            </footer>
        </fd-ui-card>
    `,
})
class CardFooterHostComponent {
    public readonly layout = signal<FdUiCardFooterLayout>('');
    public readonly divided = signal(false);
    public toggle(): void {
        this.divided.update(value => !value);
    }
}

describe('FdUiCardFooterDirective', () => {
    it('updates only the selected layout and leaves the native footer and control in place', () => {
        const fixture = TestBed.createComponent(CardFooterHostComponent);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const footer = element.querySelector('footer.context');
        const button = element.querySelector('footer button');
        expect(button).toBeInstanceOf(HTMLButtonElement);
        expect(element.querySelector('[role="status"]')?.textContent).toBe('Today');
        const layouts = ['equal', 'status', 'stack', 'between', 'end', 'start', ''] as const;
        for (const layout of layouts) {
            fixture.componentInstance.layout.set(layout);
            fixture.detectChanges();
            const active = Array.from(footer?.classList ?? []).filter(name => name.startsWith('fd-ui-card-footer--'));
            expect(active).toEqual(layout !== '' && layout !== 'start' ? [`fd-ui-card-footer--${layout}`] : []);
            expect(footer?.classList.contains('fd-ui-card-footer')).toBe(true);
            expect(element.querySelector('footer.context')).toBe(footer);
            expect(element.querySelector('footer button')).toBe(button);
        }
    });

    it('changes the divider and action together without losing focus or the click handler', () => {
        const fixture = TestBed.createComponent(CardFooterHostComponent);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const button = element.querySelector('button');
        if (button === null) {
            throw new Error('Missing footer button');
        }
        button.focus();
        for (const divided of [true, false]) {
            button.click();
            fixture.detectChanges();
            expect(element.querySelector('footer')?.classList.contains('fd-ui-card-footer--divided')).toBe(divided);
            expect(button.classList.contains('fd-ui-button--card-tinted')).toBe(divided);
            expect(document.activeElement).toBe(button);
        }
    });
});
