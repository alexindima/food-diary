import { booleanAttribute, Directive, input } from '@angular/core';

export type FdUiCardFooterLayout = '' | 'start' | 'end' | 'between' | 'status' | 'equal' | 'stack';

@Directive({
    selector: '[fdUiCardFooter]',
    host: {
        class: 'fd-ui-card-footer',
        '[class.fd-ui-card-footer--end]': "fdUiCardFooter() === 'end'",
        '[class.fd-ui-card-footer--between]': "fdUiCardFooter() === 'between'",
        '[class.fd-ui-card-footer--status]': "fdUiCardFooter() === 'status'",
        '[class.fd-ui-card-footer--equal]': "fdUiCardFooter() === 'equal'",
        '[class.fd-ui-card-footer--stack]': "fdUiCardFooter() === 'stack'",
        '[class.fd-ui-card-footer--divided]': 'fdUiCardDivider()',
    },
})
export class FdUiCardFooterDirective {
    public readonly fdUiCardFooter = input<FdUiCardFooterLayout>('');
    public readonly fdUiCardDivider = input(false, { transform: booleanAttribute });
}
