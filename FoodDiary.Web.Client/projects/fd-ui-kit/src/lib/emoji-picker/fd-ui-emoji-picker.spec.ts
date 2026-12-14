import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FdUiEmojiPickerComponent, type FdUiEmojiPickerOption, type FdUiEmojiPickerValue } from './fd-ui-emoji-picker';

const OPTIONS: FdUiEmojiPickerOption[] = [
    { value: 'low', emoji: '😫', label: 'Low', ariaLabel: 'Low energy' },
    { value: 'unavailable', emoji: '😟', label: 'Unavailable', disabled: true },
    { value: 'steady', emoji: '😐', label: 'Steady' },
    { value: 'high', emoji: '🙂', ariaLabel: 'High energy' },
];
const EDGE_DISABLED_OPTIONS: FdUiEmojiPickerOption[] = [
    { value: 'disabled-first', emoji: '😴', label: 'First unavailable', disabled: true },
    ...OPTIONS,
    { value: 'disabled-last', emoji: '😴', label: 'Last unavailable', disabled: true },
];

type EmojiPickerHarness = {
    fixture: ComponentFixture<FdUiEmojiPickerComponent>;
    component: FdUiEmojiPickerComponent;
    root: HTMLElement;
    changed: ReturnType<typeof vi.fn<(value: FdUiEmojiPickerValue | null) => void>>;
    selected: ReturnType<typeof vi.fn<(option: FdUiEmojiPickerOption) => void>>;
};

let current: EmojiPickerHarness | undefined;

afterEach(() => {
    current?.fixture.destroy();
    current?.root.remove();
    current = undefined;
});

function createHarness(selected: FdUiEmojiPickerValue | null = null, options = OPTIONS): EmojiPickerHarness {
    TestBed.configureTestingModule({ imports: [FdUiEmojiPickerComponent] });
    const fixture = TestBed.createComponent(FdUiEmojiPickerComponent);
    fixture.componentRef.setInput('options', options);
    fixture.componentRef.setInput('selectedValue', selected);
    fixture.componentRef.setInput('ariaLabel', 'Energy level');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    const changed = vi.fn<(value: FdUiEmojiPickerValue | null) => void>();
    const selectedOption = vi.fn<(option: FdUiEmojiPickerOption) => void>();
    fixture.componentInstance.selectedValue.subscribe(changed);
    fixture.componentInstance.optionSelected.subscribe(selectedOption);
    current = { fixture, component: fixture.componentInstance, root, changed, selected: selectedOption };
    return current;
}

function radios(harness: EmojiPickerHarness): HTMLButtonElement[] {
    return [...harness.root.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
}

function radio(harness: EmojiPickerHarness, label: string): HTMLButtonElement {
    const result = radios(harness).find(button => button.getAttribute('aria-label') === label);
    if (result === undefined) {
        throw new Error(`Expected the rendered emoji option "${label}".`);
    }
    return result;
}

function pressKey(harness: EmojiPickerHarness, button: HTMLButtonElement, key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    button.dispatchEvent(event);
    harness.fixture.detectChanges();
    return event;
}

function expectSelection(harness: EmojiPickerHarness, selected: HTMLButtonElement): void {
    for (const button of radios(harness)) {
        expect(button.getAttribute('aria-checked')).toBe(String(button === selected));
        expect(button.tabIndex).toBe(button === selected ? 0 : -1);
        expect(button.classList.contains('is-selected')).toBe(button === selected);
    }
}

describe('FdUiEmojiPickerComponent rendered selection', () => {
    it('names the radio group and offers the first enabled option as its only tab stop without selecting it', () => {
        const harness = createHarness(null, EDGE_DISABLED_OPTIONS);
        expect(harness.root.querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe('Energy level');
        expect(radios(harness).filter(button => !button.disabled && button.tabIndex === 0)).toEqual([radio(harness, 'Low energy')]);
        expect(radios(harness).every(button => button.getAttribute('aria-checked') === 'false')).toBe(true);
        expect(harness.component.selectedValue()).toBeNull();
        expect(harness.changed).not.toHaveBeenCalled();
    });

    it('selects a clicked option once and ignores repeated activation of the same value', () => {
        const harness = createHarness('low');
        const target = radio(harness, 'Steady');
        target.click();
        target.click();
        harness.fixture.detectChanges();
        expect(harness.component.selectedValue()).toBe('steady');
        expect(harness.changed).toHaveBeenCalledExactlyOnceWith('steady');
        expect(harness.selected).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ value: 'steady', label: 'Steady' }));
        expect(harness.changed).toHaveBeenCalledBefore(harness.selected);
        expectSelection(harness, target);
    });

    it('preserves numeric and string option identities and exposes an accessible fallback name for zero', () => {
        const harness = createHarness(1, [
            { value: 0, emoji: '😴' },
            { value: 1, emoji: '🙂', ariaLabel: 'Numeric one' },
            { value: '1', emoji: '😐', ariaLabel: 'Text one' },
        ]);
        expectSelection(harness, radio(harness, 'Numeric one'));
        expect(radio(harness, '0').getAttribute('aria-label')).toBe('0');
        radio(harness, 'Text one').click();
        harness.fixture.detectChanges();
        expect(harness.changed).toHaveBeenCalledExactlyOnceWith('1');
        expect(harness.component.selectedValue()).toBe('1');
        expectSelection(harness, radio(harness, 'Text one'));
    });

    it('reflects an externally changed model without emitting a user selection', () => {
        const harness = createHarness('low');
        harness.fixture.componentRef.setInput('selectedValue', 'high');
        harness.fixture.detectChanges();
        expectSelection(harness, radio(harness, 'High energy'));
        expect(harness.changed).not.toHaveBeenCalled();
        expect(harness.selected).not.toHaveBeenCalled();
    });
});

describe('FdUiEmojiPickerComponent arrow navigation', () => {
    it.each([
        { key: 'ArrowRight', from: 'Low energy', initial: 'low', to: 'Steady', value: 'steady' },
        { key: 'ArrowDown', from: 'Low energy', initial: 'low', to: 'Steady', value: 'steady' },
        { key: 'ArrowLeft', from: 'Steady', initial: 'steady', to: 'Low energy', value: 'low' },
        { key: 'ArrowUp', from: 'Steady', initial: 'steady', to: 'Low energy', value: 'low' },
    ])('moves focus and selection with $key while skipping disabled options', ({ key, from, initial, to, value }) => {
        const harness = createHarness(initial);
        const start = radio(harness, from);
        start.focus();
        const event = pressKey(harness, start, key);
        const selected = radio(harness, to);
        expect(event.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(selected);
        expect(harness.component.selectedValue()).toBe(value);
        expect(harness.changed).toHaveBeenCalledExactlyOnceWith(value);
        expect(harness.selected).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ value }));
        expectSelection(harness, selected);
    });

    it.each([
        { key: 'ArrowLeft', from: 'Low energy', initial: 'low', to: 'High energy', value: 'high' },
        { key: 'ArrowUp', from: 'Low energy', initial: 'low', to: 'High energy', value: 'high' },
        { key: 'ArrowRight', from: 'High energy', initial: 'high', to: 'Low energy', value: 'low' },
        { key: 'ArrowDown', from: 'High energy', initial: 'high', to: 'Low energy', value: 'low' },
    ])('wraps focus and selection at the boundary for $key, skipping disabled edge options', ({ key, from, initial, to, value }) => {
        const harness = createHarness(initial, EDGE_DISABLED_OPTIONS);
        const start = radio(harness, from);
        start.focus();
        expect(pressKey(harness, start, key).defaultPrevented).toBe(true);
        const selected = radio(harness, to);
        expect(document.activeElement).toBe(selected);
        expect(harness.component.selectedValue()).toBe(value);
        expect(harness.changed).toHaveBeenCalledExactlyOnceWith(value);
        expect(harness.selected).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ value }));
        expect(harness.changed).toHaveBeenCalledBefore(harness.selected);
        expectSelection(harness, selected);
    });

    it('keeps the only enabled option focused and emits nothing when an arrow wraps to it', () => {
        const harness = createHarness(
            'steady',
            EDGE_DISABLED_OPTIONS.map(option => ({ ...option, disabled: option.value !== 'steady' })),
        );
        const selected = radio(harness, 'Steady');
        selected.focus();
        expect(pressKey(harness, selected, 'ArrowRight').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(selected);
        expect(harness.changed).not.toHaveBeenCalled();
        expect(harness.selected).not.toHaveBeenCalled();
        expectSelection(harness, selected);
    });
});

describe('FdUiEmojiPickerComponent keyboard activation', () => {
    it.each([
        { key: 'Home', label: 'Low energy', value: 'low' },
        { key: 'End', label: 'High energy', value: 'high' },
    ])('selects and focuses the enabled edge for $key', ({ key, label, value }) => {
        const harness = createHarness('steady', EDGE_DISABLED_OPTIONS);
        const start = radio(harness, 'Steady');
        start.focus();
        expect(pressKey(harness, start, key).defaultPrevented).toBe(true);
        const selected = radio(harness, label);
        expect(document.activeElement).toBe(selected);
        expect(harness.changed).toHaveBeenCalledExactlyOnceWith(value);
        expectSelection(harness, selected);
    });

    it.each(['Enter', ' '])('handles %j activation once even if the same button also receives a click', key => {
        const harness = createHarness();
        const selected = radio(harness, 'Steady');
        selected.focus();
        expect(pressKey(harness, selected, key).defaultPrevented).toBe(true);
        selected.click();
        harness.fixture.detectChanges();
        expect(harness.component.selectedValue()).toBe('steady');
        expect(harness.changed).toHaveBeenCalledExactlyOnceWith('steady');
        expect(document.activeElement).toBe(selected);
        expectSelection(harness, selected);
    });

    it.each(['Tab', 'Escape', 'a'])('leaves unrelated %s behavior to the browser', key => {
        const harness = createHarness('low');
        const selected = radio(harness, 'Low energy');
        selected.focus();
        expect(pressKey(harness, selected, key).defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(selected);
        expect(harness.changed).not.toHaveBeenCalled();
        expectSelection(harness, selected);
    });
});

describe('FdUiEmojiPickerComponent disabled and empty options', () => {
    it('uses native disabled buttons and rejects disabled activation without altering selection', () => {
        const harness = createHarness('low');
        const disabled = radio(harness, 'Unavailable');
        expect(disabled.disabled).toBe(true);
        expect(disabled.tabIndex).toBe(-1);
        disabled.click();
        pressKey(harness, disabled, 'Enter');
        expect(harness.component.selectedValue()).toBe('low');
        expect(harness.changed).not.toHaveBeenCalled();
        expect(harness.selected).not.toHaveBeenCalled();
        expectSelection(harness, radio(harness, 'Low energy'));
    });

    it('renders no selectable controls for an empty list and becomes usable when options arrive', () => {
        const harness = createHarness(null, []);
        expect(radios(harness)).toEqual([]);
        expect(harness.root.querySelector('[role="radiogroup"]')).not.toBeNull();
        harness.fixture.componentRef.setInput('options', OPTIONS);
        harness.fixture.detectChanges();
        expect(radios(harness).filter(button => button.tabIndex === 0)).toEqual([radio(harness, 'Low energy')]);
        expect(harness.component.selectedValue()).toBeNull();
        expect(harness.changed).not.toHaveBeenCalled();
    });

    it('has no tab stop or user emissions when every option is disabled', () => {
        const harness = createHarness(
            null,
            OPTIONS.map(option => ({ ...option, disabled: true })),
        );
        for (const button of radios(harness)) {
            expect(button.disabled).toBe(true);
            expect(button.tabIndex).toBe(-1);
            button.click();
            pressKey(harness, button, 'Home');
            pressKey(harness, button, 'End');
        }
        expect(harness.component.selectedValue()).toBeNull();
        expect(harness.changed).not.toHaveBeenCalled();
    });
});

describe('FdUiEmojiPickerComponent dynamic tab stops', () => {
    it('ignores an arrow from a removed option while its old button is still focused', () => {
        const harness = createHarness('high');
        const removed = radio(harness, 'High energy');
        removed.focus();
        harness.fixture.componentRef.setInput('options', OPTIONS.slice(0, -1));
        expect(document.activeElement).toBe(removed);

        pressKey(harness, removed, 'ArrowRight');

        expect(removed.isConnected).toBe(false);
        expect(radio(harness, 'Low energy').tabIndex).toBe(0);
        expect(harness.component.selectedValue()).toBe('high');
        expect(harness.changed).not.toHaveBeenCalled();
        expect(harness.selected).not.toHaveBeenCalled();
    });

    it('restores an enabled tab stop after the selected option is removed without silently selecting a replacement', () => {
        const harness = createHarness('steady');
        harness.fixture.componentRef.setInput(
            'options',
            OPTIONS.filter(option => option.value !== 'steady'),
        );
        harness.fixture.detectChanges();
        const fallback = radio(harness, 'Low energy');
        expect(radios(harness).filter(button => !button.disabled && button.tabIndex === 0)).toEqual([fallback]);
        expect(radios(harness).every(button => button.getAttribute('aria-checked') === 'false')).toBe(true);
        expect(harness.component.selectedValue()).toBe('steady');
        expect(harness.changed).not.toHaveBeenCalled();
        fallback.focus();
        pressKey(harness, fallback, ' ');
        expect(harness.changed).toHaveBeenCalledExactlyOnceWith('low');
        expectSelection(harness, fallback);
    });

    it('restores an enabled tab stop after the selected option becomes disabled without emitting a replacement', () => {
        const harness = createHarness('steady');
        harness.fixture.componentRef.setInput(
            'options',
            OPTIONS.map(option => ({ ...option, disabled: option.value === 'steady' || option.disabled === true })),
        );
        harness.fixture.detectChanges();
        const fallback = radio(harness, 'Low energy');
        expect(radios(harness).filter(button => !button.disabled && button.tabIndex === 0)).toEqual([fallback]);
        expect(radio(harness, 'Steady').disabled).toBe(true);
        expect(radio(harness, 'Steady').tabIndex).toBe(-1);
        expect(radio(harness, 'Steady').getAttribute('aria-checked')).toBe('true');
        expect(harness.component.selectedValue()).toBe('steady');
        expect(harness.changed).not.toHaveBeenCalled();
        fallback.focus();
        pressKey(harness, fallback, 'Enter');
        expect(harness.changed).toHaveBeenCalledExactlyOnceWith('low');
        expectSelection(harness, fallback);
    });

    it('removes every tab stop while disabled and restores an entry point when another option is enabled', () => {
        const harness = createHarness('steady');
        harness.fixture.componentRef.setInput(
            'options',
            OPTIONS.map(option => ({ ...option, disabled: true })),
        );
        harness.fixture.detectChanges();
        const disabledOptions = radios(harness);
        expect(disabledOptions).toHaveLength(OPTIONS.length);
        expect(disabledOptions.every(button => button.disabled && button.tabIndex === -1)).toBe(true);
        harness.fixture.componentRef.setInput(
            'options',
            OPTIONS.map(option => ({ ...option, disabled: option.value !== 'low' })),
        );
        harness.fixture.detectChanges();
        expect(radios(harness).filter(button => !button.disabled && button.tabIndex === 0)).toEqual([radio(harness, 'Low energy')]);
        expect(harness.component.selectedValue()).toBe('steady');
        expect(harness.changed).not.toHaveBeenCalled();
    });
});

describe('FdUiEmojiPickerComponent rich options', () => {
    it('renders optional visible labels and descriptions while preserving the option accessible name', () => {
        const harness = createHarness(null, [
            { value: 'steady', emoji: '😐', ariaLabel: 'Moderate energy', label: 'Steady', description: 'Enough to finish the day' },
        ]);
        const group = harness.root.querySelector('[role="radiogroup"]');
        const option = radio(harness, 'Moderate energy');
        expect(option.textContent).not.toContain('Steady');
        expect(group?.classList.contains('fd-ui-emoji-picker--full-width')).toBe(false);

        harness.fixture.componentRef.setInput('fullWidth', true);
        harness.fixture.componentRef.setInput('showLabels', true);
        harness.fixture.componentRef.setInput('showDescriptions', true);
        harness.fixture.detectChanges();

        expect(group?.classList).toContain('fd-ui-emoji-picker--full-width');
        expect(group?.classList).toContain('fd-ui-emoji-picker--with-labels');
        expect(group?.classList).toContain('fd-ui-emoji-picker--with-descriptions');
        expect(option.textContent).toContain('Steady');
        expect(option.textContent).toContain('Enough to finish the day');
        expect(option.getAttribute('aria-label')).toBe('Moderate energy');
        expect(harness.changed).not.toHaveBeenCalled();
    });

    it('does not activate or move to vanished options while a parent update is pending render', () => {
        const harness = createHarness();
        const previous = radio(harness, 'Steady');
        previous.focus();
        harness.fixture.componentRef.setInput('options', []);

        previous.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        previous.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
        harness.fixture.detectChanges();

        expect(harness.changed).not.toHaveBeenCalled();
        expect(harness.component.selectedValue()).toBeNull();
        expect(radios(harness)).toEqual([]);
    });
});
