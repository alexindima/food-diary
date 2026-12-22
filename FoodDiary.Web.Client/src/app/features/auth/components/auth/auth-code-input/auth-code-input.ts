import { ChangeDetectionStrategy, Component, computed, type ElementRef, input, model, output, signal, viewChild } from '@angular/core';
import type { FormValueControl, ValidationError } from '@angular/forms/signals';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { injectFdUiFieldError } from 'fd-ui-kit/form-error/fd-ui-signal-field-error';

const CODE_LENGTH = 6;

// The kit's text input has no segmented presentation. One native field keeps autofill, keyboard editing and paste together.
@Component({
    selector: 'fd-auth-code-input',
    imports: [FdUiFormErrorComponent],
    templateUrl: './auth-code-input.html',
    styleUrl: './auth-code-input.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthCodeInputComponent implements FormValueControl<string> {
    public readonly label = input.required<string>();
    public readonly value = model('');
    public readonly touched = model(false);
    public readonly disabled = input(false);
    public readonly errors = input<readonly ValidationError.WithOptionalFieldTree[]>([]);
    public readonly error = input<string | null>(null);
    public readonly edited = output();

    private readonly control = viewChild.required<ElementRef<HTMLInputElement>>('control');
    private readonly selection = signal({ start: 0, end: 0 });
    protected readonly resolvedError = injectFdUiFieldError(this.error, this.errors, this.touched);
    protected readonly length = CODE_LENGTH;
    protected readonly cells = computed(() => {
        const value = this.value();
        const { start, end } = this.selection();
        return Array.from({ length: this.length }, (_, index) => ({
            index,
            digit: value[index] ?? '',
            active: start === end && index === Math.min(start, this.length - 1),
            selected: index >= start && index < end,
        }));
    });

    // eslint-disable-next-line local/prefer-protected-template-members -- The parent moves focus here when it displays a new code challenge.
    public focus(): void {
        this.control().nativeElement.focus();
    }

    protected trackSelection(control: HTMLInputElement): void {
        this.selection.set({ start: control.selectionStart ?? 0, end: control.selectionEnd ?? 0 });
    }

    protected selectDigit(control: HTMLInputElement, event: MouseEvent): void {
        if (event.detail !== 1) {
            return;
        }
        const { left, width } = control.getBoundingClientRect();
        const index = Math.floor(((event.clientX - left) / width) * this.length);
        const start = Math.max(0, Math.min(index, control.value.length));
        control.setSelectionRange(start, start + 1);
        this.trackSelection(control);
    }

    protected onInput(control: HTMLInputElement): void {
        const clean = control.value.replaceAll(/\D/gu, '').slice(0, this.length);
        if (clean !== control.value) {
            const beforeCaret = control.value.slice(0, control.selectionStart ?? control.value.length);
            const caret = beforeCaret.replaceAll(/\D/gu, '').length;
            control.value = clean;
            control.setSelectionRange(caret, caret);
        }
        this.trackSelection(control);
        if (clean === this.value() || this.disabled()) {
            return;
        }
        this.value.set(clean);
        this.edited.emit();
    }

    protected onPaste(control: HTMLInputElement, event: ClipboardEvent): void {
        const text = event.clipboardData?.getData('text/plain');
        if (text === undefined || this.disabled()) {
            return;
        }
        event.preventDefault();
        const digits = text.replaceAll(/[\s-]/gu, '');
        if (!/^\d+$/u.test(digits) || digits.length > this.length) {
            return;
        }
        // A complete code replaces even a partially filled field, regardless of the current caret.
        if (digits.length === this.length) {
            control.value = digits;
            control.setSelectionRange(this.length, this.length);
        } else {
            const start = control.selectionStart ?? 0;
            const end = control.selectionEnd ?? 0;
            if (control.value.length - (end - start) + digits.length > this.length) {
                return;
            }
            control.setRangeText(digits, start, end, 'end');
        }
        this.onInput(control);
    }
}
