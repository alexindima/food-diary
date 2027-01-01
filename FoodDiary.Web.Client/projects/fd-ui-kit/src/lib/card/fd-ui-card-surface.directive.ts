import { Directive, input } from '@angular/core';

export type FdUiCardSurface = 'default' | 'widget';

/** Share the card finish without changing the element's semantics, padding or layout. */
@Directive({
    selector: '[fdUiCardSurface]',
    host: {
        class: 'fd-ui-card-surface',
        '[class.fd-ui-card-surface--widget]': "fdUiCardSurface() === 'widget'",
    },
})
export class FdUiCardSurfaceDirective {
    public readonly fdUiCardSurface = input<FdUiCardSurface | ''>('default');
}
