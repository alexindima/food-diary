import { afterNextRender } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../src/testing/required-item';
import { FdUiSelectComponent, type FdUiSelectOption } from './fd-ui-select';

const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
const scrollIntoView = vi.fn<Element['scrollIntoView']>();
beforeEach(() => {
    scrollIntoView.mockClear();
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
});

afterEach(() => {
    if (originalScrollIntoView === undefined) {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    } else {
        Object.defineProperty(Element.prototype, 'scrollIntoView', originalScrollIntoView);
    }
});

const TEST_OPTIONS: Array<FdUiSelectOption<string>> = [
    { value: 'apple', label: 'Apple' },
    { value: 'banana', label: 'Banana' },
    { value: 'cherry', label: 'Cherry' },
];

type SelectTestContext<T> = {
    component: FdUiSelectComponent<T>;
    fixture: ComponentFixture<FdUiSelectComponent<T>>;
    host: () => HTMLElement;
    requireElement: (selector: string) => HTMLElement;
};

async function setupSelectAsync<T = string>(): Promise<SelectTestContext<T>> {
    await TestBed.configureTestingModule({
        imports: [FdUiSelectComponent],
        providers: [],
    }).compileComponents();

    const fixture = TestBed.createComponent(FdUiSelectComponent<T>);
    const component = fixture.componentInstance;
    const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const requireElement = (selector: string): HTMLElement => {
        const element = host().querySelector<HTMLElement>(selector);
        if (element === null) {
            throw new Error(`Expected element ${selector} to exist.`);
        }

        return element;
    };

    fixture.detectChanges();

    return { component, fixture, host, requireElement };
}

function requireListbox(): HTMLElement {
    const listbox = document.querySelector<HTMLElement>('[role="listbox"]');
    if (listbox === null) {
        throw new Error('Expected an open listbox.');
    }
    return listbox;
}

function pressListboxKey(fixture: ComponentFixture<FdUiSelectComponent<string>>, key: string): void {
    requireListbox().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    fixture.detectChanges();
}

describe('FdUiSelectComponent active option accessibility', () => {
    it('can abbreviate the selected value while retaining full labels in the menu and title', async () => {
        const { fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', [{ value: 'a', label: 'Apple', shortLabel: 'A' }]);
        fixture.componentRef.setInput('value', 'a');
        fixture.detectChanges();
        const trigger = requireElement('button[aria-haspopup="listbox"]');
        expect(trigger.textContent.trim()).toBe('A');
        expect(trigger.title).toBe('Apple');
        trigger.click();
        fixture.detectChanges();
        expect(requireListbox().textContent.trim()).toBe('Apple');
    });

    it('uses typeahead to move the active option before an explicit selection', async () => {
        const { component, fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        requireElement('button[aria-haspopup="listbox"]').click();
        fixture.detectChanges();

        pressListboxKey(fixture, 'c');

        expect(requireListbox().getAttribute('aria-activedescendant')).toBe(`${component.id()}-option-2`);
        expect(component.value()).toBeNull();
        pressListboxKey(fixture, 'Enter');
        expect(component.value()).toBe('cherry');
    });

    it.each(['label', 'ariaLabel'] as const)('names the focused listbox with %s and tracks its active option', async labelInput => {
        const { fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput(labelInput, 'Fruit');
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        const control = requireElement('.fd-ui-select__control');
        control.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        fixture.detectChanges();
        const listbox = document.querySelector<HTMLElement>('[role="listbox"]');
        expect(listbox).not.toBeNull();
        listbox?.focus();
        expect(document.activeElement).toBe(listbox);
        expect(listbox?.getAttribute('aria-label')).toBe('Fruit');
        expect(listbox?.getAttribute('aria-activedescendant')).toBe(`${control.id}-option-0`);
        listbox?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        fixture.detectChanges();
        expect(listbox?.getAttribute('aria-activedescendant')).toBe(`${control.id}-option-1`);
        expect(control.hasAttribute('aria-activedescendant')).toBe(false);
        listbox?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();
        expect(document.activeElement).toBe(control);
    });
});

describe('FdUiSelectComponent selection focus', () => {
    it('keeps the last remaining option active when the end of the open list is removed', async () => {
        const { fixture, component, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        requireElement('button[aria-haspopup="listbox"]').click();
        fixture.detectChanges();
        pressListboxKey(fixture, 'End');

        fixture.componentRef.setInput('options', TEST_OPTIONS.slice(0, 2));
        fixture.detectChanges();

        expect(requireListbox().getAttribute('aria-activedescendant')).toBe(`${component.id()}-option-1`);
        pressListboxKey(fixture, 'Enter');
        expect(component.value()).toBe('banana');
    });

    it('selects a remaining option after the open list shrinks and recovers from an empty list', async () => {
        const { fixture, component } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        component.openMenu();
        fixture.detectChanges();
        pressListboxKey(fixture, 'End');
        fixture.componentRef.setInput('options', [TEST_OPTIONS[0]]);
        fixture.detectChanges();
        expect(requireListbox().getAttribute('aria-activedescendant')).toBe(`${component.id()}-option-0`);
        pressListboxKey(fixture, 'Enter');
        expect(component.value()).toBe('apple');
        component.openMenu();
        fixture.componentRef.setInput('options', []);
        fixture.detectChanges();
        expect(requireListbox().getAttribute('aria-activedescendant')).toBeNull();
        pressListboxKey(fixture, 'Enter');
        expect(component.value()).toBe('apple');
        fixture.componentRef.setInput('options', [TEST_OPTIONS[2]]);
        fixture.detectChanges();
        pressListboxKey(fixture, ' ');
        expect(component.value()).toBe('cherry');
    });

    it('can dismiss an empty list with Escape', async () => {
        const { component, fixture } = await setupSelectAsync();
        component.openMenu();
        fixture.detectChanges();
        pressListboxKey(fixture, 'Escape');
        expect(component['isOpen']()).toBe(false);
    });

    it('keeps the active marker and selection aligned after options are reordered', async () => {
        const { fixture, component } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        component.openMenu();
        fixture.detectChanges();
        pressListboxKey(fixture, 'End');
        fixture.componentRef.setInput('options', [...TEST_OPTIONS].reverse());
        fixture.detectChanges();
        expect(requireListbox().getAttribute('aria-activedescendant')).toBe(`${component.id()}-option-2`);
        pressListboxKey(fixture, 'Enter');
        expect(component.value()).toBe('apple');
    });
    it.each(['Enter', ' '])('returns focus to the trigger after selection with %s', async key => {
        const { fixture, component, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        const control = requireElement('.fd-ui-select__control');
        control.focus();
        control.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        fixture.detectChanges();
        const menu = document.querySelector<HTMLElement>('[role="listbox"]');
        expect(menu).not.toBeNull();
        menu?.focus();
        menu?.dispatchEvent(new KeyboardEvent('keydown', { key }));
        fixture.detectChanges();
        expect(component.value()).toBe('apple');
        expect(document.activeElement).toBe(control);
        expect(control.getAttribute('aria-expanded')).toBe('false');
    });
});

describe('FdUiSelectComponent tab dismissal', () => {
    it.each([
        { shiftKey: false, empty: false },
        { shiftKey: true, empty: false },
        { shiftKey: false, empty: true },
        { shiftKey: true, empty: true },
    ])('dismisses without changing the value or preventing Tab ($shiftKey, $empty)', async ({ shiftKey, empty }) => {
        const { fixture, component, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', empty ? [] : TEST_OPTIONS);
        component.value.set('banana');
        fixture.detectChanges();
        const control = requireElement('.fd-ui-select__control');
        control.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        fixture.detectChanges();
        const menu = document.querySelector<HTMLElement>('[role="listbox"]');
        expect(menu).not.toBeNull();
        menu?.focus();
        const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true });
        menu?.dispatchEvent(event);
        fixture.detectChanges();
        expect(component.value()).toBe('banana');
        expect(event.defaultPrevented).toBe(false);
        expect(control.getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(control);
    });
});

describe('FdUiSelectComponent rendering', () => {
    it('supports keyboard selection in text appearance without a visible label', async () => {
        const { fixture, component, requireElement, host } = await setupSelectAsync();
        const modelChanged = vi.fn();
        const optionSelected = vi.fn();
        component.value.subscribe(modelChanged);
        component.optionSelected.subscribe(optionSelected);
        fixture.componentRef.setInput('appearance', 'text');
        fixture.componentRef.setInput('ariaLabel', 'Sort recipes');
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        expect(host().querySelector('.fd-ui-select--appearance-text')).not.toBeNull();
        const control = requireElement('.fd-ui-select__control');
        expect(control.getAttribute('aria-label')).toBe('Sort recipes');
        control.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        fixture.detectChanges();
        const menu = document.querySelector('[role="listbox"]');
        expect(menu).not.toBeNull();
        menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        fixture.detectChanges();
        expect(component.value()).toBe('apple');
        expect(modelChanged).toHaveBeenCalledExactlyOnceWith('apple');
        expect(optionSelected).toHaveBeenCalledExactlyOnceWith(TEST_OPTIONS[0]);
        expect(modelChanged).toHaveBeenCalledBefore(optionSelected);
        expect(control.getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(control);
    });
    it('should render label', async () => {
        const { fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('label', 'Fruit');
        fixture.detectChanges();

        const labelEl = requireElement('.fd-ui-select__label-text');
        expect(labelEl.textContent.trim()).toBe('Fruit');
    });

    it('should expose an accessible name without a visible label', async () => {
        const { fixture, requireElement, host } = await setupSelectAsync();
        fixture.componentRef.setInput('ariaLabel', 'Chart period');
        fixture.detectChanges();

        expect(requireElement('.fd-ui-select__control').getAttribute('aria-label')).toBe('Chart period');
        expect(host().querySelector('.fd-ui-select__label')).toBeNull();
    });

    it('should show required asterisk', async () => {
        const { fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('label', 'Fruit');
        fixture.componentRef.setInput('required', true);
        fixture.detectChanges();

        const requiredEl = requireElement('.fd-ui-select__required');
        expect(requiredEl.textContent.trim()).toBe('*');
    });

    it('should display error message', async () => {
        const { fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('error', 'This field is required');
        fixture.detectChanges();

        const errorEl = requireElement('.fd-ui-select__error');
        expect(errorEl.textContent.trim()).toBe('This field is required');
    });

    it('should render the selected label in the truncation container and preserve its full title', async () => {
        const { component, fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        component.value.set('banana');
        fixture.detectChanges();

        expect(requireElement('.fd-ui-select__value').textContent.trim()).toBe('Banana');
        expect(requireElement('.fd-ui-select__control').getAttribute('title')).toBe('Banana');
    });
});

describe('FdUiSelectComponent accepted option output', () => {
    it('keeps the actual selection when an open listbox becomes disabled', async () => {
        const { component, fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.componentRef.setInput('value', 'banana');
        fixture.detectChanges();
        requireElement('button[aria-haspopup="listbox"]').click();
        fixture.detectChanges();
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();

        requireListbox().querySelector<HTMLButtonElement>('[role="option"]')?.click();
        fixture.detectChanges();

        expect(component.value()).toBe('banana');
        expect(requireListbox().querySelector('[aria-selected="true"]')?.textContent.trim()).toBe('Banana');
    });

    it('keeps repeat and parent writes quiet while emitting an explicit blank choice from the listbox', async () => {
        const { component, fixture, requireElement } = await setupSelectAsync<string | null>();
        const blankOption = { value: null, label: 'Any fruit' };
        const optionSelected = vi.fn();
        component.optionSelected.subscribe(optionSelected);
        fixture.componentRef.setInput('options', [...TEST_OPTIONS, blankOption]);
        fixture.componentRef.setInput('value', 'banana');
        fixture.detectChanges();
        expect(optionSelected).not.toHaveBeenCalled();

        const control = requireElement('button[aria-haspopup="listbox"]');
        const choose = (label: string): void => {
            control.click();
            fixture.detectChanges();
            const options = document.querySelectorAll<HTMLButtonElement>('[role="listbox"] button[role="option"]');
            const match = Array.from(options).find(option => option.textContent.trim() === label);
            if (match === undefined) {
                throw new Error(`Expected the rendered option "${label}".`);
            }
            match.click();
            fixture.detectChanges();
        };
        choose('Banana');
        expect(optionSelected).not.toHaveBeenCalled();
        expect(component.touched()).toBe(true);
        expect(control.getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(control);

        choose(blankOption.label);
        expect(component.value()).toBeNull();
        expect(optionSelected).toHaveBeenCalledExactlyOnceWith(blankOption);
    });
});

describe('FdUiSelectComponent signal form control', () => {
    it('derives the current selection without waiting for an effect', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();

        component.value.set('banana');

        expect(component['selectedLabel']()).toBe('Banana');
    });

    it('should write value from model', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();

        component.value.set('banana');
        fixture.detectChanges();

        expect(component['internalValue']()).toBe('banana');
    });

    it('should select option and update value', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();

        component['onOptionSelect'](requiredItem(TEST_OPTIONS, 1));
        fixture.detectChanges();

        expect(component['internalValue']()).toBe('banana');
        expect(component.value()).toBe('banana');
        expect(component.touched()).toBe(true);
    });

    it('should not select when disabled', async () => {
        const { component, fixture, requireElement } = await setupSelectAsync();
        const optionSelected = vi.fn();
        component.optionSelected.subscribe(optionSelected);
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();

        requireElement('button[aria-haspopup="listbox"]').click();
        fixture.detectChanges();
        const option = document.querySelector<HTMLButtonElement>('[role="listbox"] button[role="option"]');
        if (option === null) {
            throw new Error('Expected an option in the listbox opened before disabling.');
        }
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();

        option.click();
        fixture.detectChanges();

        expect(component['internalValue']()).toBeNull();
        expect(component.value()).toBeNull();
        expect(optionSelected).not.toHaveBeenCalled();
    });

    it('should set disabled state from input', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();

        expect(component['disabled']()).toBe(true);
    });
});

describe('FdUiSelectComponent label and prefix', () => {
    it('keeps an empty prompt visible after blur with an anchored label and restores it on clear', async () => {
        const { component, fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.componentRef.setInput('label', 'Fruit');
        fixture.componentRef.setInput('floatLabel', 'always');
        fixture.componentRef.setInput('placeholder', 'Choose fruit');
        fixture.detectChanges();
        const field = requireElement('.fd-ui-select');
        const control = requireElement('.fd-ui-select__control');
        expect(field.classList).toContain('fd-ui-select--floating');
        expect(control.textContent.trim()).toBe('Choose fruit');
        expect(component.value()).toBeNull();

        control.focus();
        control.blur();
        fixture.detectChanges();
        expect(field.classList).toContain('fd-ui-select--floating');
        expect(control.textContent.trim()).toBe('Choose fruit');

        component.value.set('apple');
        fixture.detectChanges();
        expect(control.textContent.trim()).toBe('Apple');
        component.value.set(null);
        fixture.detectChanges();
        expect(control.textContent.trim()).toBe('Choose fruit');

        fixture.componentRef.setInput('floatLabel', 'auto');
        fixture.detectChanges();
        expect(field.classList).not.toContain('fd-ui-select--floating');
        expect(control.textContent.trim()).toBe('');
    });

    it('keeps a decorative prefix independent of the label, value and keyboard selection', async () => {
        const { component, fixture, host, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.componentRef.setInput('label', 'Fruit');
        fixture.componentRef.setInput('prefixIcon', 'restaurant');
        fixture.componentRef.setInput('prefixIconColor', 'var(--fd-color-teal-700)');
        fixture.detectChanges();
        const field = requireElement('.fd-ui-select');
        const wrapper = requireElement('.fd-ui-select__control-wrap');
        const prefix = requireElement('.fd-ui-select__prefix');
        expect(wrapper.classList).toContain('fd-ui-select__control-wrap--with-prefix');
        expect(prefix.getAttribute('aria-hidden')).toBe('true');
        expect(prefix.textContent.trim()).toBe('restaurant');
        expect(prefix.style.color).toBe('var(--fd-color-teal-700)');
        expect(field.classList).not.toContain('fd-ui-select--floating');

        const control = requireElement('.fd-ui-select__control');
        control.focus();
        control.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        fixture.detectChanges();
        expect(requireListbox().getAttribute('aria-label')).toBe('Fruit');
        pressListboxKey(fixture, 'Enter');
        expect(component.value()).toBe('apple');
        expect(field.classList).toContain('fd-ui-select--floating');
        expect(control.textContent.trim()).toBe('Apple');

        fixture.componentRef.setInput('prefixIconColor', null);
        fixture.detectChanges();
        expect(prefix.style.color).toBe('');
        fixture.componentRef.setInput('prefixIcon', undefined);
        fixture.detectChanges();
        expect(host().querySelector('.fd-ui-select__prefix')).toBeNull();
        expect(wrapper.classList).not.toContain('fd-ui-select__control-wrap--with-prefix');
    });
});

describe('FdUiSelectComponent computed state', () => {
    it('should show selected label', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();

        component.value.set('cherry');
        fixture.detectChanges();

        expect(component['selectedLabel']()).toBe('Cherry');
    });

    it('should float label when has selection', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('label', 'Fruit');
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();

        expect(component['shouldFloatLabel']()).toBe(false);

        component.value.set('apple');
        fixture.detectChanges();

        expect(component['shouldFloatLabel']()).toBe(true);
    });

    it('should expose active option id when menu is open', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();

        component.openMenu();
        fixture.detectChanges();

        expect(requireListbox().getAttribute('aria-activedescendant')).toBe(`${component.id()}-option-0`);
    });

    it('should show placeholder only while focused without selected value', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('placeholder', 'Choose fruit');
        fixture.detectChanges();

        expect(component['selectedLabel']()).toBe('');

        component['onFocus']();

        expect(component['selectedLabel']()).toBe('Choose fruit');
        expect(component['shouldFloatLabel']()).toBe(false);
    });
});

describe('FdUiSelectComponent classes', () => {
    it('should not reserve floating-label space when label is omitted', async () => {
        const { component, fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        component.value.set('banana');
        fixture.detectChanges();

        expect(requireElement('.fd-ui-select').classList).not.toContain('fd-ui-select--floating');
        expect(requireElement('.fd-ui-select__control').textContent.trim()).toBe('Banana');
    });

    it('should apply size class', async () => {
        const { fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('size', 'lg');
        fixture.detectChanges();

        const selectEl = requireElement('.fd-ui-select');
        expect(selectEl.classList).toContain('fd-ui-select--size-lg');
    });

    it('should not apply error class when error is omitted', async () => {
        const { requireElement } = await setupSelectAsync();

        const selectEl = requireElement('.fd-ui-select');
        expect(selectEl.classList).not.toContain('fd-ui-select--has-error');
    });

    it('should not apply error class when error is empty', async () => {
        const { fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('error', '');
        fixture.detectChanges();

        const selectEl = requireElement('.fd-ui-select');
        expect(selectEl.classList).not.toContain('fd-ui-select--has-error');
    });

    it('should apply error class when error is provided', async () => {
        const { fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('error', 'Required');
        fixture.detectChanges();

        const selectEl = requireElement('.fd-ui-select');
        expect(selectEl.classList).toContain('fd-ui-select--has-error');
    });
});

describe('FdUiSelectComponent overlay', () => {
    it('should focus listbox when overlay attaches', async () => {
        const { component, fixture } = await setupSelectAsync();
        component.openMenu();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(document.activeElement).toBe(requireListbox());
    });

    it('should open and close menu from toggle', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        const event = new Event('click');
        const preventDefaultSpy = vi.spyOn(event, 'preventDefault');

        component['toggleMenu'](event);
        fixture.detectChanges();

        expect(component['isOpen']()).toBe(true);
        expect(component['isFocused']()).toBe(true);

        component['toggleMenu'](event);

        expect(preventDefaultSpy).toHaveBeenCalled();
        expect(component['isOpen']()).toBe(false);
        expect(component['isFocused']()).toBe(false);
    });

    it('should keep focus on blur while menu is open and touch when closed', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        component.openMenu();
        component['onBlur']();

        expect(component['isFocused']()).toBe(true);
        expect(component.touched()).toBe(false);

        component['closeMenu']();
        component['onBlur']();

        expect(component['isFocused']()).toBe(false);
        expect(component.touched()).toBe(true);
    });

    it('should navigate listbox with arrow, home, end and select active option', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        component.openMenu();
        fixture.detectChanges();
        pressListboxKey(fixture, 'ArrowDown');
        expect(requireListbox().getAttribute('aria-activedescendant')).toBe(`${component.id()}-option-1`);

        pressListboxKey(fixture, 'End');
        expect(requireListbox().getAttribute('aria-activedescendant')).toBe(`${component.id()}-option-2`);

        pressListboxKey(fixture, 'Home');
        expect(requireListbox().getAttribute('aria-activedescendant')).toBe(`${component.id()}-option-0`);

        pressListboxKey(fixture, 'Enter');

        expect(component.value()).toBe('apple');
        expect(component['isOpen']()).toBe(false);
    });

    it('should ignore listbox keyboard navigation when options are empty', async () => {
        const { component, fixture } = await setupSelectAsync();
        component.openMenu();
        fixture.detectChanges();
        pressListboxKey(fixture, 'ArrowDown');
        expect(requireListbox().getAttribute('aria-activedescendant')).toBeNull();
    });
});

describe('FdUiSelectComponent keyboard and wrapper interactions', () => {
    it('should open from control keyboard shortcuts and close on escape', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        const openEvent = new KeyboardEvent('keydown', { key: 'ArrowUp' });
        const closeEvent = new KeyboardEvent('keydown', { key: 'Escape' });
        const openPreventDefaultSpy = vi.spyOn(openEvent, 'preventDefault');
        const closePreventDefaultSpy = vi.spyOn(closeEvent, 'preventDefault');

        component['onControlKeydown'](openEvent);

        expect(openPreventDefaultSpy).toHaveBeenCalledOnce();
        expect(component['isOpen']()).toBe(true);

        component['onControlKeydown'](closeEvent);

        expect(closePreventDefaultSpy).toHaveBeenCalledOnce();
        expect(component['isOpen']()).toBe(false);
    });

    it('should wrap listbox navigation and select with space', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        component.openMenu();
        fixture.detectChanges();
        pressListboxKey(fixture, 'ArrowUp');
        expect(requireListbox().getAttribute('aria-activedescendant')).toBe(`${component.id()}-option-2`);

        pressListboxKey(fixture, ' ');

        expect(component.value()).toBe('cherry');
        expect(component['isOpen']()).toBe(false);
    });

    it('should close listbox on escape and return focus to the control', async () => {
        const { fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        const control = requireElement('.fd-ui-select__control');
        control.click();
        fixture.detectChanges();
        const listbox = document.querySelector<HTMLElement>('[role="listbox"]');
        expect(listbox).not.toBeNull();
        listbox?.focus();
        listbox?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();

        expect(document.querySelector('[role="listbox"]')).toBeNull();
        expect(document.activeElement).toBe(control);
    });

    it('should ignore unknown listbox keys without preventing default', async () => {
        const { component, fixture } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        const event = new KeyboardEvent('keydown', { key: 'F2' });
        const preventDefaultSpy = vi.spyOn(event, 'preventDefault');

        component.openMenu();
        fixture.detectChanges();
        requireListbox().dispatchEvent(event);

        expect(preventDefaultSpy).not.toHaveBeenCalled();
        expect(requireListbox().getAttribute('aria-activedescendant')).toBe(`${component.id()}-option-0`);
    });
});

describe('FdUiSelectComponent control wrapper interactions', () => {
    it('should toggle menu from control wrapper clicks outside the native button', async () => {
        const { fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        const control = requireElement('.fd-ui-select__control');
        const wrapper = requireElement('.fd-ui-select__control-wrap');
        wrapper.click();
        expect(document.activeElement).toBe(control);
        fixture.detectChanges();
        expect(control.getAttribute('aria-expanded')).toBe('true');
        wrapper.click();
        fixture.detectChanges();
        expect(control.getAttribute('aria-expanded')).toBe('false');
    });

    it('lets the native button handle its click and does not open from the disabled wrapper', async () => {
        const { fixture, requireElement } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        const control = requireElement('.fd-ui-select__control');
        control.click();
        fixture.detectChanges();
        expect(control.getAttribute('aria-expanded')).toBe('true');
        control.click();
        fixture.detectChanges();
        expect(control.getAttribute('aria-expanded')).toBe('false');

        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        requireElement('.fd-ui-select__control-wrap').click();
        fixture.detectChanges();
        expect(control.getAttribute('aria-expanded')).toBe('false');
    });
});

describe('FdUiSelectComponent delayed keyboard interactions', () => {
    it('keeps repeated open keys in a single menu and lets a parent handle Escape after it is closed', async () => {
        const { fixture, requireElement, component } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS);
        fixture.detectChanges();
        const control = requireElement('.fd-ui-select__control');
        component.focus();
        expect(document.activeElement).toBe(control);
        control.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        fixture.detectChanges();
        const menu = document.querySelector('[role="listbox"]');
        expect(menu).not.toBeNull();

        control.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        fixture.detectChanges();
        expect(document.querySelectorAll('[role="listbox"]')).toHaveLength(1);
        expect(document.querySelector('[role="listbox"]')).toBe(menu);
        expect(component.value()).toBeNull();

        control.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        fixture.detectChanges();
        const closedEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        control.dispatchEvent(closedEscape);
        expect(closedEscape.defaultPrevented).toBe(false);
        expect(control.getAttribute('aria-expanded')).toBe('false');
        expect(document.querySelector('[role="listbox"]')).toBeNull();
    });

    it('ignores Enter before delayed options render and selects only after an active option appears', async () => {
        const { fixture, requireElement, component } = await setupSelectAsync();
        const control = requireElement('.fd-ui-select__control');
        const changed = vi.fn();
        component.value.subscribe(changed);
        control.click();
        fixture.detectChanges();
        const menu = document.querySelector('[role="listbox"]');
        expect(menu).not.toBeNull();
        expect(menu?.hasAttribute('aria-activedescendant')).toBe(false);

        fixture.componentRef.setInput('options', TEST_OPTIONS);
        menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        expect(changed).not.toHaveBeenCalled();

        fixture.detectChanges();
        expect(menu?.getAttribute('aria-activedescendant')).toBe(`${control.id}-option-0`);
        menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        fixture.detectChanges();
        expect(changed).toHaveBeenCalledExactlyOnceWith('apple');
        expect(document.querySelector('[role="listbox"]')).toBeNull();
        expect(document.activeElement).toBe(control);
    });

    it('keeps the listbox open when Enter follows removal of its last option', async () => {
        const { fixture, requireElement, component } = await setupSelectAsync();
        fixture.componentRef.setInput('options', TEST_OPTIONS.slice(0, 1));
        fixture.detectChanges();
        const control = requireElement('.fd-ui-select__control');
        control.click();
        fixture.detectChanges();
        const menu = document.querySelector<HTMLElement>('[role="listbox"]');
        if (menu === null) {
            throw new Error('Expected an open listbox');
        }
        expect(menu.getAttribute('aria-activedescendant')).toBe(`${control.id}-option-0`);
        const changed = vi.fn();
        component.value.subscribe(changed);

        fixture.componentRef.setInput('options', []);
        const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        TestBed.runInInjectionContext(() =>
            afterNextRender({
                write: () => menu.dispatchEvent(enter),
            }),
        );
        fixture.detectChanges();

        expect(enter.defaultPrevented).toBe(true);
        expect(menu.hasAttribute('aria-activedescendant')).toBe(false);
        expect(menu.isConnected).toBe(true);
        expect(document.activeElement).toBe(menu);
        expect(changed).not.toHaveBeenCalled();
    });
});

it.each([true, false])('owns keyboard activation by the visible option when it is still available=%s', async staysAvailable => {
    const { fixture, requireElement, component } = await setupSelectAsync();
    fixture.componentRef.setInput('options', TEST_OPTIONS);
    fixture.detectChanges();
    requireElement('.fd-ui-select__control').click();
    fixture.detectChanges();
    const menu = document.querySelector<HTMLElement>('[role="listbox"]');
    if (menu === null) {
        throw new Error('Expected an open listbox');
    }
    const activeId = menu.getAttribute('aria-activedescendant');
    expect(document.getElementById(activeId ?? '')?.textContent).toContain(requiredItem(TEST_OPTIONS, 0).label);
    const queuedOptions = staysAvailable ? [TEST_OPTIONS[1], TEST_OPTIONS[0]] : [TEST_OPTIONS[1]];
    fixture.componentRef.setInput('options', queuedOptions);

    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(component.value()).toBe(staysAvailable ? requiredItem(TEST_OPTIONS, 0).value : null);
});
