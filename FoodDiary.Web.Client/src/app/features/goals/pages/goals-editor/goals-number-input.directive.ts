import { afterRenderEffect, Directive, ElementRef, inject, input, output } from '@angular/core';

@Directive({
    selector: 'input[fdGoalsNumber]',
    host: {
        '[attr.value]': 'fdGoalsNumber()',
        '(input)': 'updateNumber()',
        '(focus)': 'beginEdit()',
        '(blur)': 'finishEdit()',
        '(keydown.enter)': 'finishWithKeyboard($event)',
    },
})
export class GoalsNumberInputDirective {
    private readonly field = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
    public readonly fdGoalsNumber = input.required<number>();
    public readonly fdGoalsNumberIncomplete = input.required<boolean>();
    public readonly fdGoalsWholeCalories = input(false);
    public readonly fdGoalsNumberChange = output<number | null>();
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
        this.focused = true;
        this.field.select();
    }

    protected finishWithKeyboard(event: Event): void {
        event.preventDefault();
        this.field.blur();
    }

    protected finishEdit(): void {
        this.focused = false;
        if (this.field.value === '' && !this.field.validity.badInput) {
            this.field.value = '0';
        }
    }

    protected updateNumber(): void {
        if (this.field.validity.badInput) {
            this.fdGoalsNumberChange.emit(null);
            return;
        }
        const value = Number(this.field.value);
        const next = this.fdGoalsWholeCalories() ? Math.max(0, Math.round(value)) : value;
        // A corrected value can equal the original target, so the signal may not trigger a DOM write.
        if (next !== value) {
            this.field.value = String(next);
        }
        this.fdGoalsNumberChange.emit(next);
    }
}
