// Focus moves into a detached overlay while the field is still being edited.
export function hasLeftPicker(event: FocusEvent, host: HTMLElement, open: boolean): boolean {
    const next = event.relatedTarget;
    return !open && !(next instanceof Node && host.contains(next));
}

// A picker inside a dialog consumes Escape before the outer dialog sees it.
export function consumePickerEscape(event: KeyboardEvent, open: boolean): boolean {
    if (!open || event.key !== 'Escape') {
        return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
}
