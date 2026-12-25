import { afterRenderEffect, Directive, ElementRef, inject, input, output } from '@angular/core';

@Directive({
    selector: 'input[fdGoalsNumber]',
    host: {
        '[attr.value]': 'fdGoalsNumber()',
        '(input)': 'updateNumber()',
        '(focus)': 'beginEdit()',
        '(blur)': 'finishEdit()',
        '(keydown.enter)': 'finishWithKeyboard($event, false)',
        '(keydown.escape)': 'finishWithKeyboard($event, true)',
    },
})
export class GoalsNumberInputDirective {
    private readonly field = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
    public readonly fdGoalsNumber = input.required<number>();
    public readonly fdGoalsNumberIncomplete = input.required<boolean>();
    public readonly fdGoalsNumberChange = output<number | null>();
    private initialValue = 0;
    private focused = false;

    public constructor() {
        afterRenderEffect({
            write: () => {
                const value = this.fdGoalsNumber();
                // Writing a value replaces the browser's incomplete number edit.
                const emptyEdit = this.focused && this.field.value === '' && value === 0;
                if (!emptyEdit && !this.fdGoalsNumberIncomplete() && this.field.valueAsNumber !== value) {
                    this.field.value = String(value);
                }
            },
        });
    }

    protected beginEdit(): void {
        this.initialValue = this.fdGoalsNumber();
        this.focused = true;
        this.field.select();
    }

    protected finishWithKeyboard(event: Event, cancel: boolean): void {
        event.preventDefault();
        if (cancel && (this.fdGoalsNumberIncomplete() || this.fdGoalsNumber() !== this.initialValue)) {
            this.field.value = String(this.initialValue);
            this.fdGoalsNumberChange.emit(this.initialValue);
        }
        this.field.blur();
    }

    protected finishEdit(): void {
        this.focused = false;
        if (this.field.value === '' && !this.field.validity.badInput) {
            this.field.value = '0';
        }
    }

    protected updateNumber(): void {
        this.fdGoalsNumberChange.emit(this.field.validity.badInput ? null : Number(this.field.value));
    }
}
