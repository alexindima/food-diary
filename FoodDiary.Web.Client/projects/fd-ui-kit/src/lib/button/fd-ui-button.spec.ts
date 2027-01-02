import { ViewEncapsulation } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it } from 'vitest';

import { FdUiIconComponent } from '../icon/fd-ui-icon';
import { FdUiButtonComponent } from './fd-ui-button';

type ButtonTestContext = {
    button: () => HTMLButtonElement;
    fixture: ComponentFixture<FdUiButtonComponent>;
};

function setupButton(): ButtonTestContext {
    TestBed.configureTestingModule({
        imports: [FdUiButtonComponent],
    });

    const fixture = TestBed.createComponent(FdUiButtonComponent);
    fixture.detectChanges();

    const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const button = (): HTMLButtonElement => {
        const element = host().querySelector<HTMLButtonElement>('button');
        if (element === null) {
            throw new Error('Expected button to exist.');
        }

        return element;
    };

    return { button, fixture };
}

describe('FdUiButtonComponent', () => {
    it('restores focus to the native control inside a shadow root', async () => {
        await TestBed.configureTestingModule({ imports: [FdUiButtonComponent] })
            .overrideComponent(FdUiButtonComponent, { set: { encapsulation: ViewEncapsulation.ShadowDom } })
            .compileComponents();
        const fixture = TestBed.createComponent(FdUiButtonComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const control = host.shadowRoot?.querySelector('button');
        expect(control).toBeInstanceOf(HTMLButtonElement);
        expect(fixture.componentInstance.nativeControl()).toBe(control);

        fixture.componentInstance.focus();

        expect(host.ownerDocument.activeElement).toBe(host);
        expect(host.shadowRoot?.activeElement).toBe(control);
    });

    it('updates local palette references and clears them when switching back to primary', () => {
        const { button, fixture } = setupButton();
        const token = (name: string): string => button().style.getPropertyValue(name);
        fixture.componentRef.setInput('variant', 'danger');
        fixture.componentRef.setInput('fill', 'text');
        fixture.detectChanges();
        expect(token('--btn-fg')).toBe('var(--fd-button-danger-ghost-text-default)');
        expect(token('--btn-fg-hover')).toBe('var(--btn-fg)');
        expect(token('--btn-bg-active')).toBe('var(--fd-button-danger-ghost-background-active)');

        fixture.componentRef.setInput('variant', 'secondary');
        fixture.detectChanges();
        expect(token('--btn-fg')).toBe('var(--fd-button-secondary-text-text-default)');
        expect(token('--btn-fg-hover')).toBe('');

        fixture.componentRef.setInput('appearance', 'filter-chip');
        fixture.detectChanges();
        expect(token('--btn-bg-active')).toBe('');
        expect(token('--btn-fg-disabled')).toBe('var(--fd-button-secondary-text-text-disabled)');

        fixture.componentRef.setInput('variant', 'primary');
        fixture.componentRef.setInput('fill', 'solid');
        fixture.detectChanges();
        expect(token('--btn-fg-disabled')).toBe('');
    });

    it('publishes consumer relationships and state on its native button', () => {
        const { button, fixture } = setupButton();
        fixture.componentRef.setInput('ariaControls', 'history');
        fixture.componentRef.setInput('ariaCurrent', 'page');
        fixture.componentRef.setInput('ariaBusy', true);
        fixture.componentRef.setInput('ariaPressed', true);
        fixture.componentRef.setInput('ariaDescribedBy', 'help');
        fixture.detectChanges();
        expect(button().getAttribute('aria-controls')).toBe('history');
        expect(button().getAttribute('aria-current')).toBe('page');
        expect(button().getAttribute('aria-busy')).toBe('true');
        expect(button().getAttribute('aria-pressed')).toBe('true');
        expect(button().getAttribute('aria-describedby')).toBe('help');
    });
    it('exposes disclosure state on the native button only when provided', () => {
        const { button, fixture } = setupButton();
        expect(button().hasAttribute('aria-expanded')).toBe(false);
        for (const expanded of [false, true, null]) {
            fixture.componentRef.setInput('ariaExpanded', expanded);
            fixture.detectChanges();
            expect(button().getAttribute('aria-expanded')).toBe(expanded === null ? null : String(expanded));
        }
    });

    it('should have default classes (primary, solid, md)', () => {
        const { button } = setupButton();
        const classes = button().classList;

        expect(classes).toContain('fd-ui-button');
        expect(classes).toContain('fd-ui-button--primary');
        expect(classes).toContain('fd-ui-button--solid');
        expect(classes).toContain('fd-ui-button--appearance-default');
        expect(classes).toContain('fd-ui-button--size-md');
        expect(classes).toContain('fd-ui-button--icon-md');
    });
});

describe('FdUiButtonComponent card actions', () => {
    it.each([
        { action: 'outline', fullWidth: false, variant: 'primary', fill: 'outline', size: 'sm' },
        { action: 'tinted', fullWidth: false, variant: 'primary', fill: 'outline', size: 'sm' },
        { action: 'primary', fullWidth: false, variant: 'primary', fill: 'solid', size: 'sm' },
        { action: 'primary', fullWidth: true, variant: 'primary', fill: 'solid', size: 'md' },
        { action: 'secondary', fullWidth: true, variant: 'secondary', fill: 'outline', size: 'md' },
    ] as const)(
        'applies $action (full width $fullWidth) while retaining native disabled and accessible state',
        ({ action, fullWidth, variant, fill, size }) => {
            const { button, fixture } = setupButton();
            fixture.componentRef.setInput('cardAction', action);
            fixture.componentRef.setInput('fullWidth', fullWidth);
            fixture.componentRef.setInput('loading', true);
            fixture.componentRef.setInput('ariaLabel', 'Record');
            fixture.detectChanges();
            const control = button();
            for (const suffix of [variant, fill, `size-${size}`, 'appearance-compact-action']) {
                expect(control.classList).toContain(`fd-ui-button--${suffix}`);
            }
            expect(control.classList.contains('fd-ui-button--card-tinted')).toBe(action === 'tinted');
            expect(control.disabled).toBe(true);
            expect(control.getAttribute('aria-busy')).toBe('true');
            expect(control.getAttribute('aria-label')).toBe('Record');
            fixture.componentRef.setInput('cardAction', undefined);
            fixture.componentRef.setInput('loading', false);
            fixture.detectChanges();
            expect(button()).toBe(control);
            expect(control.disabled).toBe(false);
            expect(control.classList).toContain('fd-ui-button--appearance-default');
            expect(control.classList).not.toContain('fd-ui-button--card-tinted');
            expect((fixture.nativeElement as HTMLElement).classList).not.toContain('fd-ui-button--card-wide');
        },
    );
});

describe('FdUiButtonComponent classes', () => {
    it.each([
        { variant: 'primary', size: 'sm' },
        { variant: 'ghost', size: 'md' },
    ])('keeps the text palette for tinted $variant actions at size $size', ({ variant, size }) => {
        const { button, fixture } = setupButton();
        fixture.componentRef.setInput('variant', variant);
        fixture.componentRef.setInput('fill', 'text');
        fixture.componentRef.setInput('size', size);
        fixture.componentRef.setInput('appearance', 'tinted');
        fixture.detectChanges();

        expect(button().classList).toContain('fd-ui-button--appearance-tinted');
        expect(button().classList).toContain(`fd-ui-button--size-${size}`);
        expect(button().style.getPropertyValue('--btn-bg')).toBe('var(--fd-button-ghost-background-default)');
        expect(button().style.getPropertyValue('--btn-bg-disabled')).toBe('var(--fd-button-ghost-background-disabled)');
    });

    it('keeps rich text actions stretched across the row', () => {
        const { button, fixture } = setupButton();
        fixture.componentRef.setInput('appearance', 'action-row');
        fixture.componentRef.setInput('fill', 'text');
        fixture.componentRef.setInput('fullWidth', true);
        fixture.componentRef.setInput('stretchContent', true);
        fixture.detectChanges();

        expect(button().classList).toContain('fd-ui-button--appearance-action-row');
        expect(button().classList).toContain('fd-ui-button--full-width');
        expect(button().querySelector<HTMLElement>('.fd-ui-button__label')?.style.width).toBe('100%');
    });

    it('exposes selection on the named toggle icon without replacing the native button', () => {
        const { button, fixture } = setupButton();
        fixture.componentRef.setInput('appearance', 'toggle-icon');
        fixture.componentRef.setInput('fill', 'text');
        fixture.componentRef.setInput('variant', 'secondary');
        fixture.componentRef.setInput('icon', 'grid_view');
        fixture.componentRef.setInput('ariaLabel', 'Grid');
        const control = button();
        for (const pressed of [false, true, false]) {
            fixture.componentRef.setInput('ariaPressed', pressed);
            fixture.detectChanges();
            expect(button()).toBe(control);
            expect(control.classList).toContain('fd-ui-button--appearance-toggle-icon');
            expect(control.getAttribute('aria-pressed')).toBe(String(pressed));
            expect(control.getAttribute('aria-label')).toBe('Grid');
            expect(control.style.getPropertyValue('--btn-bg')).toBe('var(--fd-button-secondary-text-background-default)');
        }
    });

    it.each([
        { input: 'appearance', value: 'toolbar', added: 'appearance-toolbar', removed: 'appearance-default' },
        { input: 'variant', value: 'danger', added: 'danger', removed: 'primary' },
        { input: 'variant', value: 'ghost', added: 'text', removed: 'solid' },
        { input: 'variant', value: 'outline', added: 'outline', removed: 'solid' },
        { input: 'fill', value: 'ghost', added: 'text', removed: 'ghost' },
    ])('renders $added instead of $removed for $input=$value', ({ input, value, added, removed }) => {
        const { button, fixture } = setupButton();
        fixture.componentRef.setInput(input, value);
        fixture.detectChanges();

        expect(button().classList).toContain(`fd-ui-button--${added}`);
        expect(button().classList).not.toContain(`fd-ui-button--${removed}`);
    });

    it('should add full-width class when fullWidth is true', () => {
        const { button, fixture } = setupButton();

        fixture.componentRef.setInput('fullWidth', true);
        fixture.detectChanges();

        const classes = button().classList;
        expect(classes).toContain('fd-ui-button--full-width');
    });
});

describe('FdUiButtonComponent content feedback', () => {
    it('limits content feedback to opted-in secondary buttons and keeps the compact surface', () => {
        const { button, fixture } = setupButton();
        const control = button();
        const feedback = 'fd-ui-button--content-feedback';
        fixture.componentRef.setInput('variant', 'secondary');
        fixture.componentRef.setInput('appearance', 'compact-action');
        fixture.detectChanges();
        expect(control.classList.contains(feedback)).toBe(false);

        fixture.componentRef.setInput('contentFeedback', '');
        fixture.detectChanges();
        expect(control.classList.contains(feedback)).toBe(true);
        expect(control.classList.contains('fd-ui-button--appearance-compact-action')).toBe(true);

        fixture.componentRef.setInput('variant', 'primary');
        fixture.detectChanges();
        expect(control.classList.contains(feedback)).toBe(false);
    });

    it.each([
        { pointerType: 'mouse', isPrimary: true },
        { pointerType: 'touch', isPrimary: false },
    ])('ignores $pointerType presses with isPrimary=$isPrimary for touch feedback', pointer => {
        const { button, fixture } = setupButton();
        fixture.componentRef.setInput('variant', 'secondary');
        fixture.componentRef.setInput('contentFeedback', true);
        fixture.detectChanges();
        const control = button();
        expect(control.classList).toContain('fd-ui-button--content-feedback');

        control.dispatchEvent(new PointerEvent('pointerdown', pointer));
        fixture.detectChanges();

        expect(control.classList).not.toContain('fd-ui-button--touch-pressed');
    });

    it('releases touch feedback on scroll cancellation, pointer up and disabling the control', () => {
        const { button, fixture } = setupButton();
        fixture.componentRef.setInput('variant', 'secondary');
        fixture.componentRef.setInput('contentFeedback', true);
        fixture.detectChanges();
        const control = button();
        const touch = (type: string): boolean => {
            control.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', isPrimary: true }));
            fixture.detectChanges();
            return control.classList.contains('fd-ui-button--touch-pressed');
        };
        expect(touch('pointerdown')).toBe(true);
        expect(touch('pointercancel')).toBe(false);
        expect(touch('pointerdown')).toBe(true);
        expect(touch('pointerup')).toBe(false);
        expect(touch('pointerdown')).toBe(true);
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        expect(touch('pointerdown')).toBe(false);
    });
});

describe('FdUiButtonComponent rendering', () => {
    it('should set button type attribute', () => {
        const { button, fixture } = setupButton();

        fixture.componentRef.setInput('type', 'submit');
        fixture.detectChanges();

        expect(button().getAttribute('type')).toBe('submit');
    });

    it('should set disabled attribute', () => {
        const { button, fixture } = setupButton();

        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();

        expect(button().disabled).toBe(true);
    });

    it('should disable button and show spinner when loading', () => {
        const { button, fixture } = setupButton();

        fixture.componentRef.setInput('loading', true);
        fixture.detectChanges();

        const spinner = button().querySelector('.fd-ui-button__spinner');

        expect(button().disabled).toBe(true);
        expect(button().getAttribute('aria-busy')).toBe('true');
        expect(spinner?.getAttribute('aria-hidden')).toBe('true');
        expect(button().classList).toContain('fd-ui-button--loading');
    });

    it('should keep spinner positioned inside the button', () => {
        const { button, fixture } = setupButton();

        fixture.componentRef.setInput('loading', true);
        fixture.detectChanges();

        expect(getComputedStyle(button()).position).toBe('relative');
    });

    it('should set aria-label attribute', () => {
        const { button, fixture } = setupButton();

        fixture.componentRef.setInput('ariaLabel', 'Close dialog');
        fixture.detectChanges();

        expect(button().getAttribute('aria-label')).toBe('Close dialog');
    });

    it.each([true, false, null])('reflects the toggle state %s on the native button', pressed => {
        const { button, fixture } = setupButton();
        fixture.componentRef.setInput('ariaPressed', pressed);
        fixture.detectChanges();
        expect(button().getAttribute('aria-pressed')).toBe(pressed === null ? null : String(pressed));
    });

    it('should render icon when provided', () => {
        const { fixture } = setupButton();

        fixture.componentRef.setInput('icon', 'add');
        fixture.detectChanges();

        const icon = fixture.debugElement.query(By.directive(FdUiIconComponent));
        expect(icon).toBeTruthy();
        expect((icon.componentInstance as FdUiIconComponent).name()).toBe('add');
    });
});

describe('Shared button appearances', () => {
    it.each([
        { appearance: 'inline-action', variant: 'secondary' },
        { appearance: 'remove-icon', variant: 'danger' },
    ])('keeps feedback on the content for $appearance and clears it when switching appearance', ({ appearance, variant }) => {
        const { button, fixture } = setupButton();
        fixture.componentRef.setInput('variant', variant);
        fixture.componentRef.setInput('fill', 'text');
        fixture.componentRef.setInput('appearance', appearance);
        fixture.componentRef.setInput('ariaLabel', 'Edit item');
        fixture.detectChanges();
        const control = button();
        expect(control.classList).toContain('fd-ui-button--content-feedback');
        expect(control.getAttribute('aria-label')).toBe('Edit item');
        fixture.componentRef.setInput('appearance', 'default');
        fixture.detectChanges();
        expect(button()).toBe(control);
        expect(control.classList).not.toContain('fd-ui-button--content-feedback');
    });

    it('uses the pressed state to switch capture colors and restores the regular palette on reuse', () => {
        const { button, fixture } = setupButton();
        fixture.componentRef.setInput('variant', 'secondary');
        fixture.componentRef.setInput('appearance', 'ai-capture');
        for (const pressed of [false, true, false]) {
            fixture.componentRef.setInput('ariaPressed', pressed);
            fixture.detectChanges();
            const control = button();
            const tone = pressed ? 'danger' : 'ai';
            expect(control.getAttribute('aria-pressed')).toBe(String(pressed));
            expect(control.style.getPropertyValue('--btn-bg')).toBe(`var(--fd-bg-${tone}-button-surface)`);
            expect(control.style.getPropertyValue('--btn-bg-active')).toBe(`var(--fd-bg-${tone}-button-surface-active)`);
            expect(control.style.getPropertyValue('--btn-fg-hover')).toBe(pressed ? 'var(--fd-color-red-600)' : 'var(--btn-fg)');
        }
        fixture.componentRef.setInput('appearance', 'default');
        fixture.detectChanges();
        expect(button().style.getPropertyValue('--btn-bg')).toBe('var(--fd-button-secondary-background-default)');
    });

    it('keeps the dashed surface and the secondary disabled and hover states', () => {
        const { button, fixture } = setupButton();
        fixture.componentRef.setInput('variant', 'secondary');
        fixture.componentRef.setInput('appearance', 'dashed');
        fixture.detectChanges();
        const palette = button().style;
        expect(palette.getPropertyValue('--btn-bg')).toBe('');
        expect(palette.getPropertyValue('--btn-fg')).toBe('');
        expect(palette.getPropertyValue('--btn-bg-hover')).toBe('var(--fd-button-secondary-background-hover)');
        expect(palette.getPropertyValue('--btn-bg-disabled')).toBe('var(--fd-button-secondary-background-disabled)');
    });
});
