import { formatDate } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, form, FormField, FormRoot, maxLength, required } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiInputComponent, FdUiTextareaComponent } from 'fd-ui-kit';
import { firstValueFrom, type Observable } from 'rxjs';

import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import { type AdminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { AdminUsersFacade } from '../lib/admin-users.facade';
import type { AdminUserPremiumGrant } from '../models/admin-user.models';

const UTC_DATE_TIME_FORMAT = "yyyy-MM-dd'T'HH:mm";
const REASON_MAX_LENGTH = 500;

@Component({
    selector: 'fd-admin-user-premium-grant',
    imports: [
        AdminLoadErrorComponent,
        AdminUtcDateTimePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiInputComponent,
        FdUiTextareaComponent,
        FormField,
        FormRoot,
        TranslatePipe,
    ],
    templateUrl: './admin-user-premium-grant.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUserPremiumGrantComponent {
    public readonly userId = input.required<AdminId<'user'>>();
    public readonly grantChanged = output();

    private readonly users = inject(AdminUsersFacade);
    private readonly destroyRef = inject(DestroyRef);
    private readonly grantOwner = computed(() => ({ userId: this.userId() }));
    private readonly grantResource = rxResource({
        params: this.grantOwner,
        stream: ({ params }) => {
            this.closeEditor();
            return this.users.getPremiumGrant(params.userId);
        },
    });
    private readonly formModel = signal({ endsAt: '', reason: '' });
    protected readonly grant = computed(() => (this.grantResource.hasValue() ? this.grantResource.value() : undefined));
    protected readonly loadFailed = computed(() => this.grantResource.error() !== undefined);
    protected readonly errorKey = signal<string | null>(null);
    protected readonly editing = signal(false);
    protected readonly confirmingRevoke = signal(false);
    protected readonly saving = signal(false);
    private readonly submitFormAsync = async (): Promise<void> => {
        await this.saveAsync();
    };
    protected readonly form = form(
        this.formModel,
        path => {
            disabled(path, { when: () => this.saving() });
            required(path.endsAt);
            required(path.reason);
            maxLength(path.reason, REASON_MAX_LENGTH);
        },
        { submission: { action: this.submitFormAsync } },
    );

    protected reload(): void {
        this.grantResource.reload();
    }

    protected edit(): void {
        const grant = this.grant();
        this.formModel.set({
            endsAt: grant === null || grant === undefined ? '' : formatDate(grant.endsAtUtc, UTC_DATE_TIME_FORMAT, 'en-US', 'UTC'),
            reason: grant?.reason ?? '',
        });
        this.form().reset();
        this.errorKey.set(null);
        this.editing.set(true);
    }

    protected closeEditor(): void {
        this.editing.set(false);
        this.confirmingRevoke.set(false);
        this.errorKey.set(null);
    }

    protected confirmRevoke(): void {
        this.errorKey.set(null);
        this.confirmingRevoke.set(true);
    }

    protected async revokeAsync(): Promise<void> {
        await this.submitAsync(this.users.revokePremiumGrant(this.userId()));
    }

    private async saveAsync(): Promise<void> {
        const { endsAt, reason } = this.formModel();
        const current = this.grant();
        const original =
            current !== null && current !== undefined && formatDate(current.endsAtUtc, UTC_DATE_TIME_FORMAT, 'en-US', 'UTC') === endsAt;
        const date = new Date(original ? current.endsAtUtc : `${endsAt}Z`);
        if (
            !Number.isFinite(date.getTime()) ||
            date.getTime() <= Date.now() ||
            formatDate(date, UTC_DATE_TIME_FORMAT, 'en-US', 'UTC') !== endsAt
        ) {
            this.errorKey.set('ADMIN_USER_PREMIUM.DATE_INVALID');
            return;
        }
        const note = reason.trim();
        if (note.length === 0) {
            this.errorKey.set('ADMIN_USER_PREMIUM.REASON_INVALID');
            return;
        }
        await this.submitAsync(this.users.setPremiumGrant(this.userId(), { endsAtUtc: adminUtcInstant(date.toISOString()), reason: note }));
    }

    private async submitAsync(request: Observable<AdminUserPremiumGrant | null>): Promise<void> {
        if (this.saving()) {
            return;
        }
        const owner = this.grantOwner();
        this.saving.set(true);
        this.errorKey.set(null);
        try {
            const grant = await firstValueFrom(request.pipe(takeUntilDestroyed(this.destroyRef)));
            if (!this.destroyRef.destroyed && this.grantOwner() === owner) {
                this.grantResource.set(grant);
                this.closeEditor();
                this.grantChanged.emit();
            }
        } catch {
            if (!this.destroyRef.destroyed && this.grantOwner() === owner) {
                this.errorKey.set('ADMIN_USER_PREMIUM.SAVE_ERROR');
            }
        } finally {
            this.saving.set(false);
        }
    }
}
