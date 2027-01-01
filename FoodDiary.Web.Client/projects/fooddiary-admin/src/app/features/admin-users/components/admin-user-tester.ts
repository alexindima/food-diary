import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective, FdUiSwitchComponent } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';

import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import type { AdminId } from '../../../shared/models/semantics/admin-meaning';
import { AdminUsersFacade } from '../lib/admin-users.facade';

@Component({
    selector: 'fd-admin-user-tester',
    imports: [
        AdminLoadErrorComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiSwitchComponent,
        RouterLink,
        TranslatePipe,
    ],
    templateUrl: './admin-user-tester.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUserTesterComponent {
    private readonly users = inject(AdminUsersFacade);
    private readonly destroyRef = inject(DestroyRef);

    public readonly userId = input.required<AdminId<'user'>>();
    private readonly account = computed(() => ({ id: this.userId() }));
    protected readonly membership = rxResource({
        params: this.account,
        stream: ({ params }) => this.users.getTester(params.id),
    });
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.membership.isLoading(), this.membership.hasValue()));
    protected readonly state = linkedSignal({
        source: this.account,
        computation: (): 'idle' | 'saving' | 'error' => 'idle',
    });

    protected async setTesterAsync(isTester: boolean): Promise<void> {
        if (this.state() === 'saving' || !this.membership.hasValue()) {
            return;
        }
        const owner = this.account();
        this.state.set('saving');
        try {
            const saved = await firstValueFrom(this.users.setTester(owner.id, isTester).pipe(takeUntilDestroyed(this.destroyRef)));
            if (!this.destroyRef.destroyed && this.account() === owner) {
                this.membership.set(saved);
                this.state.set('idle');
            }
        } catch {
            if (!this.destroyRef.destroyed && this.account() === owner) {
                this.state.set('error');
            }
        }
    }
}
