import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiButtonComponent, FdUiDialogComponent, FdUiDialogFooterDirective, FdUiDialogRef } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';

import type { AdminId } from '../../../shared/models/semantics/admin-meaning';
import { AdminUsersFacade } from '../lib/admin-users.facade';

const HTTP_CONFLICT = 409;
const PREVIEW_MESSAGES = {
    ready: null,
    queued: 'ADMIN_DIARY_FEEDBACK.QUEUED',
    recipient_unavailable: 'ADMIN_DIARY_FEEDBACK.RECIPIENT_UNAVAILABLE',
    template_unavailable: 'ADMIN_DIARY_FEEDBACK.TEMPLATE_UNAVAILABLE',
} as const;
const FAILURE_MESSAGES = {
    changed: 'ADMIN_DIARY_FEEDBACK.CHANGED',
    queue: 'ADMIN_DIARY_FEEDBACK.QUEUE_FAILED',
} as const;

@Component({
    selector: 'fd-admin-diary-feedback-dialog',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiDialogComponent, FdUiDialogFooterDirective],
    templateUrl: './admin-diary-feedback-dialog.html',
    styleUrl: './admin-diary-feedback-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminDiaryFeedbackDialogComponent {
    private readonly dialogRef = inject<FdUiDialogRef<AdminDiaryFeedbackDialogComponent, boolean>>(FdUiDialogRef);
    private readonly userId = inject<AdminId<'user'>>(FD_UI_DIALOG_DATA);
    private readonly users = inject(AdminUsersFacade);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly preview = rxResource({ stream: () => this.users.getDiaryFeedbackPreview(this.userId) });
    protected readonly submitting = signal(false);
    protected readonly queued = signal(false);
    protected readonly failure = signal<'changed' | 'queue' | null>(null);
    private readonly loadedPreview = computed(() =>
        !this.queued() && !this.preview.isLoading() && this.preview.hasValue() ? this.preview.value() : null,
    );
    protected readonly draft = computed(() => {
        const preview = this.loadedPreview();
        return preview?.status === 'ready' ? { ...preview, languageLabel: `ADMIN_DIARY_FEEDBACK.LANGUAGES.${preview.language}` } : null;
    });
    protected readonly notice = computed(() => {
        if (this.queued()) {
            return 'ADMIN_DIARY_FEEDBACK.QUEUED';
        }
        if (this.preview.isLoading()) {
            return 'ADMIN_COMMON.LOADING';
        }
        const preview = this.loadedPreview();
        return preview === null ? 'ADMIN_DIARY_FEEDBACK.PREVIEW_FAILED' : PREVIEW_MESSAGES[preview.status];
    });
    protected readonly failureMessage = computed(() => {
        const failure = this.failure();
        if (failure === null || (failure === 'changed' && this.preview.isLoading())) {
            return null;
        }
        return FAILURE_MESSAGES[failure];
    });

    protected close(): void {
        if (!this.submitting()) {
            this.dialogRef.close(this.queued() || (this.preview.hasValue() && this.preview.value().status === 'queued'));
        }
    }

    protected async confirmAsync(): Promise<void> {
        const preview = this.draft();
        if (preview === null || this.submitting()) {
            return;
        }
        this.failure.set(null);
        this.submitting.set(true);
        try {
            await firstValueFrom(
                this.users.queueDiaryFeedback(this.userId, preview.confirmationToken).pipe(takeUntilDestroyed(this.destroyRef)),
            );
            this.queued.set(true);
        } catch (error) {
            if (error instanceof HttpErrorResponse && error.status === HTTP_CONFLICT) {
                this.failure.set('changed');
                this.preview.reload();
            } else {
                this.failure.set('queue');
            }
        } finally {
            this.submitting.set(false);
        }
    }
}
