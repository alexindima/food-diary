import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { FdPageContainerDirective } from './page-container.directive';

@Component({
    imports: [FdPageContainerDirective],
    template: '<main class="catalog" fdPageContainer [fullHeight]="fullHeight()">Content</main>',
})
class PageContainerHostComponent {
    public readonly fullHeight = signal(true);
}

describe('FdPageContainerDirective', () => {
    it('applies shared layout and responsive density without replacing feature classes', () => {
        const fixture = TestBed.createComponent(PageContainerHostComponent);
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const element = host.querySelector('main') as HTMLElement;

        expect(element.matches('.catalog.fd-page-container.fd-compact-cards')).toBe(true);
        expect(element.style.display).toBe('flex');
        expect(element.style.minHeight).toBe('100%');
        expect(element.style.flex).toBe('1 1 auto');
        expect(element.style.flexDirection).toBe('column');
        expect(element.style.gap).toBe('var(--fd-page-header-gap)');
        expect(element.style.maxWidth).toBe('var(--fd-layout-page-content-max-width)');
        expect(element.style.width).toBe('100%');
        expect(element.style.padding).toBe('var(--fd-page-container-padding)');
    });

    it('keeps the same spacing when a list uses its natural height', () => {
        const fixture = TestBed.createComponent(PageContainerHostComponent);
        fixture.detectChanges();
        const element = (fixture.nativeElement as HTMLElement).querySelector('main') as HTMLElement;
        fixture.componentInstance.fullHeight.set(false);
        fixture.detectChanges();

        expect(element.style.minHeight).toBe('auto');
        expect(element.matches('.fd-page-container.fd-compact-cards')).toBe(true);
        expect(element.style.gap).toBe('var(--fd-page-header-gap)');
        expect(element.style.padding).toBe('var(--fd-page-container-padding)');
    });
});
