import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, linkedSignal, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { disabled, form, FormField, maxLength, required, validate } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCheckboxComponent, FdUiInputComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormDirective, focusFirstInvalidField } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FD_VALIDATION_ERRORS, type FdValidationErrors, resolveSignalFormFieldError } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize } from 'rxjs';

import type { ClientSummary } from '../../../../shared/models/dietologist.data';
import { getClientTitle } from '../../lib/client-title';
import { DietologistFacade } from '../../lib/dietologist.facade';
import {
    type BulkRecipient,
    BulkRecommendationReviewComponent,
    type BulkRecommendationReviewData,
} from '../bulk-recommendation-review/bulk-recommendation-review';
import { type BulkRecommendationDraft, MAX_BULK_RECIPIENTS } from './bulk-recommendation-draft';

export { BulkRecommendationDraft } from './bulk-recommendation-draft';

export type BulkRecommendationDialogData = { clients: readonly ClientSummary[]; draft: BulkRecommendationDraft };
const MAX_TEXT_LENGTH = 2000;
const SEARCH_THRESHOLD = 6;
const RECIPIENT_PAGE_SIZE = 10;

@Component({
    selector: 'fd-bulk-recommendation-dialog',
    imports: [
        TranslatePipe,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiButtonComponent,
        FdUiCheckboxComponent,
        FdUiInputComponent,
        FdUiPaginationComponent,
        FdUiTextareaComponent,
        FdUiFormDirective,
        FormField,
        BulkRecommendationReviewComponent,
    ],
    templateUrl: './bulk-recommendation-dialog.html',
    styleUrl: './bulk-recommendation-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BulkRecommendationDialogComponent {
    private readonly data = inject<BulkRecommendationDialogData>(FD_UI_DIALOG_DATA);
    private readonly ref = inject<FdUiDialogRef<BulkRecommendationDialogComponent, boolean>>(FdUiDialogRef);
    private readonly facade = inject(DietologistFacade);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly validationErrors = inject<FdValidationErrors>(FD_VALIDATION_ERRORS, { optional: true });
    private readonly destroyRef = inject(DestroyRef);
    private readonly language = toSignal(this.translate.onLangChange);

    protected readonly draft = this.data.draft;
    protected readonly limit = MAX_BULK_RECIPIENTS;
    protected readonly selectedCount = computed(() => this.draft.selected().size);
    protected readonly atLimit = computed(() => this.selectedCount() >= this.limit);
    protected readonly sending = signal(false);
    protected readonly review = signal<BulkRecommendationReviewData | null>(null);
    protected readonly searchEnabled = this.data.clients.length > SEARCH_THRESHOLD;
    protected readonly search = signal<string | number | null>('');
    protected readonly pageSize = RECIPIENT_PAGE_SIZE;
    protected readonly pageIndex = linkedSignal({ source: this.search, computation: () => 0 });
    protected readonly messageForm = form(this.draft.message, path => {
        required(path.text);
        validate(path.text, context => {
            const text = context.value();
            return text.length > 0 && text.trim().length === 0 ? { kind: 'required' } : undefined;
        });
        maxLength(path.text, MAX_TEXT_LENGTH);
        disabled(path.text, { when: this.sending });
    });
    protected readonly textError = computed(() => {
        this.language();
        return resolveSignalFormFieldError(this.messageForm.text, this.validationErrors, this.translate);
    });
    private readonly recipients = computed(() => {
        this.language();
        return this.data.clients.map(client => ({
            id: client.userId,
            invitationId: client.invitationId,
            label: getClientTitle(client) ?? this.translate.instant('ATTENTION.UNNAMED_CLIENT'),
            email: client.email,
            eligible: Object.values(client.permissions).some(Boolean),
        }));
    });
    protected readonly matches = computed(() => {
        const query = String(this.search() ?? '')
            .trim()
            .toLocaleLowerCase();
        return this.recipients().filter(item => `${item.label} ${item.email ?? ''}`.toLocaleLowerCase().includes(query));
    });
    protected readonly visible = computed(() => {
        const selected = this.draft.selected();
        const start = this.pageIndex() * this.pageSize;
        return this.matches()
            .slice(start, start + this.pageSize)
            .map(item => {
                const checked = selected.get(item.id) === item.invitationId;
                return { ...item, checked, disabled: this.sending() || !item.eligible || (this.atLimit() && !checked) };
            });
    });

    public constructor() {
        this.draft.reconcile(this.data.clients);
    }

    protected select(recipient: BulkRecipient & { disabled: boolean }, value: boolean): void {
        if (!this.sending() && !recipient.disabled && this.review() === null) {
            this.draft.toggle(recipient, value);
        }
    }

    protected back(): void {
        if (this.sending()) {
            return;
        }
        if (this.review() !== null) {
            this.review.set(null);
        } else {
            this.ref.close();
        }
    }

    protected submit(): void {
        if (this.sending()) {
            return;
        }
        const snapshot = this.review();
        if (snapshot !== null) {
            this.send(snapshot);
            return;
        }
        if (this.messageForm().invalid()) {
            this.messageForm().markAsTouched();
            focusFirstInvalidField(this.messageForm);
            return;
        }
        const selected = this.draft.selected();
        const recipients = this.recipients().filter(item => item.eligible && selected.get(item.id) === item.invitationId);
        if (recipients.length > 0 && recipients.length <= this.limit) {
            this.review.set({ recipients, text: this.draft.message().text.trim() });
        }
    }

    private send(snapshot: BulkRecommendationReviewData): void {
        const clients = snapshot.recipients.map(recipient => recipient.id);
        const invitations = snapshot.recipients.map(recipient => recipient.invitationId);
        const key = this.draft.begin(snapshot);
        this.sending.set(true);
        this.facade
            .bulkCreateRecommendations(clients, snapshot.text, key, invitations)
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.sending.set(false);
                }),
            )
            .subscribe({
                next: result => {
                    const failed = this.draft.complete(snapshot, result);
                    if (failed === null) {
                        this.unknownResult();
                    } else if (failed > 0) {
                        this.review.set(null);
                        this.search.set('');
                        this.pageIndex.set(0);
                        this.toast.error(this.translate.instant('BULK_RECOMMENDATIONS.PARTIAL_ERROR', { failed, total: clients.length }));
                    } else {
                        this.messageForm().reset({ text: '' });
                        this.toast.success(this.translate.instant('BULK_RECOMMENDATIONS.SUCCESS', { count: clients.length }));
                        this.ref.close(true);
                    }
                },
                error: () => {
                    this.unknownResult();
                },
            });
    }

    private unknownResult(): void {
        this.review.set(null);
        this.toast.error(this.translate.instant('BULK_RECOMMENDATIONS.ERROR'));
    }
}
