import { Directive, input } from '@angular/core';

export type FdUiCardHeaderLayout = '' | 'start' | 'actions' | 'inline' | 'stacked';

@Directive({
    selector: '[fdUiCardHeader]',
    host: {
        class: 'fd-row',
        '[class.fd-justify-between]': "fdUiCardHeader() === '' || fdUiCardHeader() === 'actions'",
        '[class.fd-card-action-heading]': "fdUiCardHeader() === 'actions' || fdUiCardHeader() === 'inline'",
        '[class.fd-card-stacked-heading]': "fdUiCardHeader() === 'stacked'",
    },
})
export class FdUiCardHeaderDirective {
    public readonly fdUiCardHeader = input<FdUiCardHeaderLayout>('');
}
