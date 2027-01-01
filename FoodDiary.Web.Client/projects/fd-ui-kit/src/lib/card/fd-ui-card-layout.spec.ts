import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { FdUiCardComponent } from './fd-ui-card';
import { FdUiCardActionsDirective } from './fd-ui-card-actions.directive';
import { FdUiCardFooterDirective } from './fd-ui-card-footer.directive';
import { FdUiCardHeaderDirective } from './fd-ui-card-header.directive';
import { FdUiCardSurfaceDirective } from './fd-ui-card-surface.directive';

@Component({
    imports: [FdUiCardComponent, FdUiCardHeaderDirective, FdUiCardFooterDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <fd-ui-card [surface]="surface()" [layout]="layout()" density="compact" appearance="info">
            @if (showHeader()) {
                <header fdUiCardSlot="header" fdUiCardHeader="actions">Measurements</header>
            }
            <button type="button" (click)="showFooter.set(false)">Edit</button>
            @if (showFooter()) {
                <footer fdUiCardSlot="footer" fdUiCardFooter="end">Updated today</footer>
            }
        </fd-ui-card>
    `,
})
class CardLayoutHostComponent {
    public readonly surface = signal<'default' | 'widget'>('default');
    public readonly layout = signal<'fill' | 'stack'>('fill');
    public readonly showHeader = signal(true);
    public readonly showFooter = signal(true);
}

@Component({
    imports: [FdUiCardComponent, FdUiCardActionsDirective, FdUiCardHeaderDirective, FdUiCardFooterDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <fd-ui-card title="Today" meta="12:00">
            <button fdUiCardActions type="button">History</button>
            <div fdUiCardHeader="inline">Breakfast</div>
            <div fdUiCardFooter="between">Total</div>
        </fd-ui-card>
    `,
})
class LegacyCardHostComponent {}

@Component({
    imports: [FdUiCardSurfaceDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <section fdUiCardSurface>Default</section>
        <article class="context" [fdUiCardSurface]="surface()"><button type="button">Edit</button></article>
    `,
})
class NativeSurfaceHostComponent {
    public readonly surface = signal<'default' | 'widget'>('widget');
}

function requireElement(root: HTMLElement, selector: string): HTMLElement {
    const element = root.querySelector<HTMLElement>(selector);
    if (element === null) {
        throw new Error(`Missing ${selector}`);
    }
    return element;
}

describe('FdUiCardComponent layout', () => {
    it('preserves the default fill layout and leaves unmarked directives in the body below the built-in heading', () => {
        const fixture = TestBed.createComponent(LegacyCardHostComponent);
        fixture.detectChanges();
        const card = requireElement(fixture.nativeElement as HTMLElement, 'fd-ui-card > .fd-ui-card.fd-ui-card-surface');
        expect(card.classList.contains('fd-ui-card-surface--widget')).toBe(false);
        expect(card.classList.contains('fd-ui-card--layout-stack')).toBe(false);
        const header = requireElement(card, '.fd-ui-card__header');
        const content = requireElement(card, '.fd-ui-card__content');
        expect(Array.from(card.children)).toEqual([header, content]);
        expect(requireElement(header, '.fd-ui-card__title').textContent).toBe('Today');
        expect(requireElement(header, '.fd-ui-card__meta').textContent).toBe('12:00');
        expect(requireElement(header, '.fd-ui-card__actions button').textContent).toBe('History');
        expect(requireElement(content, '.fd-card-action-heading').textContent).toBe('Breakfast');
        expect(requireElement(content, '.fd-ui-card-footer--between').textContent).toBe('Total');
    });

    it('projects conditional slots as direct siblings of the same content element without empty wrappers', () => {
        const fixture = TestBed.createComponent(CardLayoutHostComponent);
        fixture.detectChanges();
        const card = requireElement(fixture.nativeElement as HTMLElement, '.fd-ui-card');
        const content = requireElement(card, '.fd-ui-card__content');
        const button = requireElement(content, 'button');
        const footer = requireElement(card, 'footer.fd-ui-card-footer--end');
        expect(Array.from(card.children)).toEqual([requireElement(card, 'header.fd-card-action-heading'), content, footer]);

        button.focus();
        fixture.componentInstance.showHeader.set(false);
        fixture.detectChanges();
        expect(Array.from(card.children)).toEqual([content, footer]);
        button.click();
        fixture.detectChanges();
        expect(Array.from(card.children)).toEqual([content]);

        fixture.componentInstance.showHeader.set(true);
        fixture.componentInstance.showFooter.set(true);
        fixture.detectChanges();
        expect(Array.from(card.children)).toEqual([requireElement(card, 'header'), content, requireElement(card, 'footer')]);
        expect(document.activeElement).toBe(button);
    });

    it('switches surface and layout independently without changing appearance, density or focus', () => {
        const fixture = TestBed.createComponent(CardLayoutHostComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const card = requireElement(host, '.fd-ui-card');
        const button = requireElement(card, '.fd-ui-card__content > button');
        button.focus();
        for (const [surface, layout] of [
            ['widget', 'fill'],
            ['widget', 'stack'],
            ['default', 'stack'],
            ['default', 'fill'],
        ] as const) {
            fixture.componentInstance.surface.set(surface);
            fixture.componentInstance.layout.set(layout);
            fixture.detectChanges();
            expect(requireElement(host, '.fd-ui-card.fd-ui-card-surface')).toBe(card);
            expect(card.classList.contains('fd-ui-card-surface--widget')).toBe(surface === 'widget');
            expect(card.classList.contains('fd-ui-card--layout-stack')).toBe(layout === 'stack');
            expect(card.classList.contains('fd-ui-card--density-compact')).toBe(true);
            expect(card.classList.contains('fd-ui-card--appearance-info')).toBe(true);
            expect(requireElement(card, '.fd-ui-card__content > button')).toBe(button);
            expect(document.activeElement).toBe(button);
        }
    });
});

describe('FdUiCardSurfaceDirective', () => {
    it('adds surface classes to native elements without imposing card layout or replacing their children', () => {
        const fixture = TestBed.createComponent(NativeSurfaceHostComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(requireElement(host, 'section').className).toBe('fd-ui-card-surface');
        const article = requireElement(host, 'article.context');
        const button = requireElement(article, 'button');
        button.focus();
        for (const surface of ['widget', 'default', 'widget'] as const) {
            fixture.componentInstance.surface.set(surface);
            fixture.detectChanges();
            expect(article.classList.contains('fd-ui-card-surface')).toBe(true);
            expect(article.classList.contains('fd-ui-card-surface--widget')).toBe(surface === 'widget');
            expect(article.classList.contains('fd-ui-card')).toBe(false);
            expect(requireElement(host, 'article.context > button')).toBe(button);
            expect(document.activeElement).toBe(button);
        }
    });
});
