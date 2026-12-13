import { afterNextRender, Directive, inject, Injector } from '@angular/core';
import { type FieldTree, FormRoot } from '@angular/forms/signals';

export function focusFirstInvalidField<T>(field: FieldTree<T>): void {
    const error = field()
        .errorSummary()
        .find(item => !item.fieldTree().disabled() && !item.fieldTree().hidden());
    error?.fieldTree().focusBoundControl();
}

/** Keeps native submit semantics and adds visible validation plus a keyboard destination. */
@Directive({
    // eslint-disable-next-line @angular-eslint/directive-selector -- Enhance Angular's formRoot on native forms without a second attribute.
    selector: 'form[formRoot]',
    host: { '(submit)': 'onSubmit()' },
    hostDirectives: [{ directive: FormRoot, inputs: ['formRoot'] }],
})
export class FdUiFormDirective {
    private readonly root = inject(FormRoot);
    private readonly injector = inject(Injector);

    protected onSubmit(): void {
        const field = this.root.fieldTree();
        field().markAsTouched();
        afterNextRender(
            () => {
                focusFirstInvalidField(field);
            },
            { injector: this.injector },
        );
    }
}
