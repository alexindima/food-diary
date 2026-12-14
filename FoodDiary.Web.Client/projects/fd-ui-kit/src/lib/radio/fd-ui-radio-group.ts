import { ChangeDetectionStrategy, Component, ElementRef, inject, input, model, output } from '@angular/core';
import type { FormValueControl, ValidationError } from '@angular/forms/signals';

import { injectFdUiControlFocus } from '../form/fd-ui-control-focus';
import { injectFdUiFieldError } from '../form-error/fd-ui-signal-field-error';
import type { FdUiRadioOption } from './fd-ui-radio.types';
import { FdUiRadioOptionsComponent } from './fd-ui-radio-options';

export type { FdUiRadioOption } from './fd-ui-radio.types';

let nextId = 0;

@Component({
    selector: 'fd-ui-radio-group',
    imports: [FdUiRadioOptionsComponent],
    templateUrl: './fd-ui-radio-group.html',
    styleUrl: './fd-ui-radio-group.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiRadioGroupComponent<T = unknown> implements FormValueControl<T | null> {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    // eslint-disable-next-line local/prefer-protected-template-members -- Public Signal Forms focus contract.
    public readonly focus = injectFdUiControlFocus();
    protected readonly isEqual = Object.is;

    public readonly id = input(`fd-radio-${nextId++}`);
    public readonly label = input<string>();
    public readonly hint = input<string>();
    public readonly error = input<string | null>();
    public readonly errors = input<readonly ValidationError.WithOptionalFieldTree[]>([]);
    public readonly required = input(false);
    public readonly orientation = input<'vertical' | 'horizontal'>('vertical');
    public readonly options = input<Array<FdUiRadioOption<T>>>([]);
    public readonly disabled = input(false);
    public readonly value = model<T | null>(null);
    public readonly touched = model(false);
    protected readonly resolvedError = injectFdUiFieldError(this.error, this.errors, this.touched);
    public readonly touch = output();

    protected selectOption(option: FdUiRadioOption<T>): void {
        if (this.disabled()) {
            return;
        }

        this.value.set(option.value);
    }

    protected touchControl(): void {
        this.touched.set(true);
        this.touch.emit();
    }

    protected selectOptionByKeyboard(index: number, event: KeyboardEvent): void {
        const options = this.options();
        const nextIndex = this.navigationIndex(event.key, index, options.length);
        const next = options[nextIndex];
        if (next === undefined) {
            return;
        }
        event.preventDefault();
        this.selectOption(next);
        this.host.nativeElement.querySelectorAll<HTMLInputElement>('input[type="radio"]')[nextIndex]?.focus();
    }

    private navigationIndex(key: string, index: number, count: number): number {
        if (count === 0) {
            return -1;
        }
        switch (key) {
            case 'ArrowRight':
            case 'ArrowDown': {
                return (index + 1) % count;
            }
            case 'ArrowLeft':
            case 'ArrowUp': {
                return (index - 1 + count) % count;
            }
            case 'Home': {
                return 0;
            }
            case 'End': {
                return count - 1;
            }
            default: {
                return -1;
            }
        }
    }
}
