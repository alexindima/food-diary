import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    Injector,
    input,
    model,
    signal,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { form, FormField, FormRoot, maxLength, readonly, required } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';
import { firstValueFrom } from 'rxjs';

import { AdminMailInboxFacade } from '../lib/admin-mail-inbox.facade';
import type { AdminMailInboxMessageDetails, AdminMailReplyDraft } from '../models/admin-mail-inbox.data';

const MAX_REPLY_LENGTH = 10000;

@Component({
    selector: 'fd-admin-mail-reply',
    imports: [FdUiCardSurfaceDirective, FormField, FormRoot, RouterLink, TranslatePipe, FdUiButtonComponent, FdUiTextareaComponent],
    templateUrl: './admin-mail-reply.html',
    styleUrl: './admin-mail-reply.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminMailReplyComponent {
    private readonly mailInbox = inject(AdminMailInboxFacade);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);

    public readonly message = input.required<AdminMailInboxMessageDetails>();
    public readonly isSending = model(false);
    private readonly replyTextarea = viewChild(FdUiTextareaComponent);
    private readonly replyButton = viewChild<FdUiButtonComponent>('replyButton');
    private readonly replyModel = signal({ textBody: '' });
    private lastSubmission: AdminMailReplyDraft | null = null;
    protected readonly replyOpen = signal(false);
    protected readonly replyStatus = signal<'idle' | 'queued' | 'failed'>('idle');
    private readonly sendReplyAsync = async (): Promise<void> => {
        const textBody = this.replyModel().textBody.trim();
        const { id, replyAddress } = this.message();
        if (replyAddress === null || replyAddress === undefined || textBody.length === 0 || this.isSending()) {
            return;
        }
        this.lastSubmission =
            this.lastSubmission?.textBody === textBody ? this.lastSubmission : { submissionId: crypto.randomUUID(), textBody };
        this.isSending.set(true);
        this.replyStatus.set('idle');
        try {
            await firstValueFrom(this.mailInbox.sendReply(id, this.lastSubmission).pipe(takeUntilDestroyed(this.destroyRef)));
            this.lastSubmission = null;
            this.replyModel.set({ textBody: '' });
            this.closeReply();
            this.replyStatus.set('queued');
        } catch {
            this.replyStatus.set('failed');
        } finally {
            this.isSending.set(false);
        }
    };
    protected readonly replyForm = form(
        this.replyModel,
        path => {
            readonly(path.textBody, { when: () => this.isSending() });
            required(path.textBody);
            maxLength(path.textBody, MAX_REPLY_LENGTH);
        },
        { submission: { action: this.sendReplyAsync } },
    );
    protected readonly replyEmpty = computed(() => this.replyModel().textBody.trim().length === 0);

    protected openReply(): void {
        this.replyStatus.set('idle');
        this.replyOpen.set(true);
        afterNextRender(() => this.replyTextarea()?.focus(), { injector: this.injector });
    }

    protected closeReply(): void {
        this.replyOpen.set(false);
        this.replyStatus.set('idle');
        afterNextRender(() => this.replyButton()?.focus(), { injector: this.injector });
    }
}
