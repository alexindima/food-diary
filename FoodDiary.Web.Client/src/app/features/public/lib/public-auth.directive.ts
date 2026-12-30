import { DestroyRef, Directive, inject, input } from '@angular/core';

import type { PublicAuthMode } from './public-auth-dialog.service';
import { PublicAuthNavigationService } from './public-auth-navigation.service';

@Directive({
    selector: 'fd-ui-button[fdPublicAuth]',
    host: { '(click)': 'open()' },
})
export class PublicAuthDirective {
    private readonly auth = inject(PublicAuthNavigationService);
    private readonly destroyRef = inject(DestroyRef);
    public readonly fdPublicAuth = input.required<PublicAuthMode>();

    protected open(): void {
        void this.auth.navigateAsync(this.fdPublicAuth(), this.destroyRef);
    }
}
