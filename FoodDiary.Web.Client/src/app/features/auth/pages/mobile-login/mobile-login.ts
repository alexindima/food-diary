import { afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject } from '@angular/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';

import { AuthComponent } from '../../components/auth/auth';

@Component({
    selector: 'fd-mobile-login',
    imports: [FdUiCardSurfaceDirective, AuthComponent],
    templateUrl: './mobile-login.html',
    styleUrl: './mobile-login.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MobileLoginComponent {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    protected readonly dashboardReturnUrl = '/dashboard';

    public constructor() {
        afterNextRender(() => {
            this.host.nativeElement.querySelector('.mobile-login__content')?.scrollIntoView({ block: 'start' });
        });
    }
}
