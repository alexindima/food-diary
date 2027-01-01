import { Directive, input } from '@angular/core';

@Directive({
    selector: '[fdUiCardTitle]',
    host: {
        class: 'fd-ui-card-title',
        '[class.fd-row]': "fdUiCardTitle() === 'icon'",
        '[class.fd-gap-card-item]': "fdUiCardTitle() === 'icon'",
    },
})
export class FdUiCardTitleDirective {
    public readonly fdUiCardTitle = input<'' | 'icon'>('');
}
