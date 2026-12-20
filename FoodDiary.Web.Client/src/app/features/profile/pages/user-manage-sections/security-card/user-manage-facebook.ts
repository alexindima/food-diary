import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { FacebookAuthorizationService } from '../../../../../shared/auth/facebook-authorization.service';

@Component({
    selector: 'fd-user-manage-facebook',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './user-manage-facebook.html',
    styleUrl: '../../user-manage/user-manage.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[hidden]': 'linked() === null' },
})
export class UserManageFacebookComponent {
    private readonly facebook = inject(FacebookAuthorizationService);
    private readonly destroyRef = inject(DestroyRef);
    public readonly unsavedChanges = input.required<boolean>();
    protected readonly linked = toSignal(this.facebook.status(), { initialValue: null });
    protected readonly busy = signal(false);
    protected readonly failed = signal(false);

    protected link(): void {
        if (this.linked() !== false || this.busy() || this.unsavedChanges()) {
            return;
        }
        this.failed.set(false);
        this.busy.set(true);
        this.facebook
            .start('link')
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: () => {
                    this.busy.set(false);
                },
                error: () => {
                    this.busy.set(false);
                    this.failed.set(true);
                },
            });
    }
}
