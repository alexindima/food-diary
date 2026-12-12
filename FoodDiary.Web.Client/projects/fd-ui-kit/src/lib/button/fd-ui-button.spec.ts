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

describe('FdUiButtonComponent classes', () => {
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
