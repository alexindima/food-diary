import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, form, FormField, maxLength, required, validate } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormDirective, focusFirstInvalidField } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FD_VALIDATION_ERRORS, type FdValidationErrors, resolveSignalFormFieldError } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, concat, EMPTY, finalize, ignoreElements, map, type Observable } from 'rxjs';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { RecommendationsFacade } from '../../../recommendations/contracts/recommendation-thread';
import { DietologistFacade } from '../../lib/dietologist.facade';
import type { RosterRow } from './dietologist-clients-lib/roster';

const TEXT_LIMIT = 2_000;

@Component({
    selector: 'fd-roster-message',
    imports: [
        FdUiFormDirective,
        FormField,
        FdUiTextareaComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiButtonComponent,
        TranslatePipe,
    ],
    templateUrl: './roster-message.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RosterMessageComponent {
    protected readonly row = inject<RosterRow>(FD_UI_DIALOG_DATA);
    protected readonly ref = inject<FdUiDialogRef<RosterMessageComponent, boolean>>(FdUiDialogRef);
    private readonly facade = inject(DietologistFacade);
    private readonly discussions = inject(RecommendationsFacade);
    private readonly destroyRef = inject(DestroyRef);
    private readonly toast = inject(FdUiToastService);
    private readonly i18n = inject(TranslateService);
    private readonly validation = inject<FdValidationErrors>(FD_VALIDATION_ERRORS, { optional: true });
    private readonly lang = injectCurrentLanguage();
    protected readonly topic = this.row.client.latestReply?.canComment === true ? this.row.client.latestReply : null;
    private readonly model = signal({ text: '' });
    private attempt?: { text: string; request: Observable<unknown> };
    protected readonly busy = signal(false);
    protected readonly message = form(this.model, path => {
        required(path.text);
        maxLength(path.text, TEXT_LIMIT);
        disabled(path.text, { when: this.busy });
        validate(path.text, ctx => (ctx.value() !== '' && ctx.value().trim() === '' ? { kind: 'required' } : undefined));
    });
    protected readonly error = computed(() => {
        this.lang();
        return resolveSignalFormFieldError(this.message.text, this.validation, this.i18n);
    });
    protected send(): void {
        if (this.busy()) {
            return;
        }
        if (this.message().invalid()) {
            this.message().markAsTouched();
            focusFirstInvalidField(this.message);
            return;
        }
        const text = this.model().text.trim();
        if (text === '' || !this.row.canWrite) {
            return;
        }
        if (this.attempt?.text !== text) {
            this.attempt = { text, request: this.prepare(text) };
        }
        this.busy.set(true);
        this.attempt.request
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.busy.set(false);
                }),
            )
            .subscribe({
                next: () => {
                    this.busy.set(false);
                    this.toast.success(this.i18n.instant('DIETOLOGIST.ROSTER.SENT'));
                    this.ref.close(true);
                },
                error: () => this.toast.error(this.i18n.instant('DIETOLOGIST.ROSTER.SEND_ERROR')),
            });
    }
    private prepare(text: string): Observable<unknown> {
        const topic = this.topic;
        if (topic === null) {
            const { userId, invitationId } = this.row.client;
            const key = crypto.randomUUID();
            return this.facade.bulkCreateRecommendations([userId], text, key, [invitationId]).pipe(
                map(result => {
                    const [recipient] = result.recipients;
                    if (
                        result.idempotencyKey !== key ||
                        result.recipients.length !== 1 ||
                        recipient?.clientUserId !== userId ||
                        !recipient.succeeded
                    ) {
                        throw new Error('Recommendation delivery was not confirmed');
                    }
                    return recipient;
                }),
            );
        }
        const last = topic.lastCommentId;
        // The server checks that the visible comment is still last before marking it read.
        const acknowledge =
            last !== null && last !== undefined && topic.hasUnreadReplies === true
                ? this.discussions.markAsRead(topic.id, last).pipe(
                      ignoreElements(),
                      catchError(() => EMPTY),
                  )
                : EMPTY;
        return concat(acknowledge, this.discussions.createComment(topic.id, { text }));
    }
}
