import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { FdUiCardHeadingComponent } from './fd-ui-card-heading';

async function setupFdUiCardHeadingAsync(): Promise<ComponentFixture<FdUiCardHeadingComponent>> {
    await TestBed.configureTestingModule({
        imports: [FdUiCardHeadingComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(FdUiCardHeadingComponent);
    fixture.componentRef.setInput('title', 'Title');
    return fixture;
}

describe('FdUiCardHeadingComponent', () => {
    it('keeps help separate from the accessible heading and hides decorative icons', async () => {
        const fixture = await setupFdUiCardHeadingAsync();
        const host = fixture.nativeElement as HTMLElement;
        const level = 3;
        fixture.componentRef.setInput('headingLevel', level);
        fixture.componentRef.setInput('description', 'Daily average');
        fixture.componentRef.setInput('helpText', 'How to read this chart');
        fixture.componentRef.setInput('iconName', 'insights');
        fixture.detectChanges();

        const title = host.querySelector('[role="heading"][aria-level="3"]');
        expect(title?.textContent.trim()).toBe('Title');
        expect(title?.querySelector('button')).toBeNull();
        expect(host.querySelector('button')?.getAttribute('aria-label')).toBe('How to read this chart');
        expect(host.querySelector('.fd-ui-card-heading__icon')?.getAttribute('aria-hidden')).toBe('true');
        expect(host.textContent).toContain('Daily average');

        fixture.componentRef.setInput('headingLevel', null);
        fixture.componentRef.setInput('helpText', null);
        fixture.detectChanges();
        expect(host.querySelector('[role="heading"], [aria-level], button')).toBeNull();
        expect(host.querySelector('.fd-ui-card-title')).toBe(title);
    });

    it('detects icon from icon name or label', async () => {
        const fixture = await setupFdUiCardHeadingAsync();
        const component = fixture.componentInstance;
        fixture.detectChanges();

        expect(component['hasIcon']()).toBe(false);

        fixture.componentRef.setInput('iconLabel', 'A');
        fixture.detectChanges();
        expect(component['hasIcon']()).toBe(true);

        fixture.componentRef.setInput('iconLabel', '');
        fixture.componentRef.setInput('iconName', 'restaurant');
        fixture.detectChanges();
        expect(component['hasIcon']()).toBe(true);
    });
});
