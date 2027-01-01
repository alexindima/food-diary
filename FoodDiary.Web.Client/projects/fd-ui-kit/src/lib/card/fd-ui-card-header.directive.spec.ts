import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { FdUiCardComponent } from './fd-ui-card';
import { FdUiCardHeaderDirective, type FdUiCardHeaderLayout } from './fd-ui-card-header.directive';
import { FdUiCardTitleDirective } from './fd-ui-card-title.directive';

@Component({
    imports: [FdUiCardComponent, FdUiCardHeaderDirective, FdUiCardTitleDirective],
    template: `
        <fd-ui-card>
            <header [fdUiCardHeader]="layout()" class="context">
                <h2 [fdUiCardTitle]="icon() ? 'icon' : ''">Measurements</h2>
                <button type="button" (click)="icon.set(false)">History</button>
            </header>
        </fd-ui-card>
    `,
})
class CardHeaderHostComponent {
    public readonly layout = signal<FdUiCardHeaderLayout>('');
    public readonly icon = signal(true);
}

describe('FdUiCardHeaderDirective', () => {
    it('switches alignment and phone action offsets without replacing native headings or controls', () => {
        const fixture = TestBed.createComponent(CardHeaderHostComponent);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const header = element.querySelector('header.context');
        const title = element.querySelector('header > h2.fd-ui-card-title');
        const action = element.querySelector<HTMLButtonElement>('header > button');
        expect(element.querySelectorAll('header')).toHaveLength(1);
        expect(title?.classList.contains('fd-gap-card-item')).toBe(true);
        expect(header?.classList.contains('fd-row')).toBe(true);
        const layouts = [
            { layout: 'actions', between: true, raised: true, stacked: false },
            { layout: 'inline', between: false, raised: true, stacked: false },
            { layout: 'stacked', between: false, raised: false, stacked: true },
            { layout: 'start', between: false, raised: false, stacked: false },
            { layout: '', between: true, raised: false, stacked: false },
        ] as const;
        for (const { layout, between, raised, stacked } of layouts) {
            fixture.componentInstance.layout.set(layout);
            fixture.detectChanges();
            expect(header?.classList.contains('fd-justify-between')).toBe(between);
            expect(header?.classList.contains('fd-card-action-heading')).toBe(raised);
            expect(header?.classList.contains('fd-card-stacked-heading')).toBe(stacked);
        }
        expect(element.querySelector('header > button')).toBe(action);
        action?.click();
        fixture.detectChanges();
        expect(element.querySelector('h2.fd-ui-card-title')).toBe(title);
        expect(title?.classList.contains('fd-row')).toBe(false);
        expect(title?.classList.contains('fd-gap-card-item')).toBe(false);
    });
});
