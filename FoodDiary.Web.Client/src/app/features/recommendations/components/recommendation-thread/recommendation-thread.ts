import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    DOCUMENT,
    effect,
    type ElementRef,
    inject,
    input,
    linkedSignal,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { disabled, form, FormField, maxLength } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../shared/i18n/user-date-time.pipe';
import type { DietologistRecommendation, RecommendationComment } from '../../../../shared/models/dietologist.data';
import { entityId, type RecommendationCommentId, type RecommendationId } from '../../../../shared/models/semantics/entity-id';
import { RecommendationDraftsFacade } from '../../lib/recommendation-drafts.facade';
import { RecommendationMessages } from '../../lib/recommendation-messages';
import { RecommendationReplies } from '../../lib/recommendation-replies';

const COMMENT_MAX_LENGTH = 2000;

@Component({
    selector: 'fd-recommendation-thread',
    imports: [UserDateTimePipe, TranslatePipe, FdUiButtonComponent, FdUiTextareaComponent, FormField, SkeletonComponent],
    templateUrl: './recommendation-thread.html',
    styleUrl: './recommendation-thread.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.client]': 'client()',
        '[class.dietitian]': 'dietitian()',
        '(document:visibilitychange)': 'onVisibilityChange()',
    },
})
export class RecommendationThreadComponent {
    private readonly replies = inject(RecommendationDraftsFacade, { optional: true }) ?? new RecommendationReplies();
    private readonly destroy = inject(DestroyRef);
    private readonly document = inject(DOCUMENT);
    private readonly visible = signal(!this.document.hidden);
    private readonly timeline = viewChild.required<ElementRef<HTMLElement>>('timeline');

    public readonly recommendationId = input<string>();
    public readonly recommendation = input<DietologistRecommendation>();
    public readonly titleText = input<string>();
    public readonly dietitian = input(false);
    public readonly canComment = input(true);
    public readonly opened = output<{ recommendationId: RecommendationId; lastCommentId: RecommendationCommentId | null }>();
    public readonly replied = output<RecommendationComment>();

    protected readonly locale = injectCurrentLanguage();
    protected readonly client = computed(() => this.recommendation() !== undefined);
    private readonly id = computed(() => this.recommendation()?.id ?? entityId<'recommendation'>(this.recommendationId() ?? ''));
    protected readonly messages = new RecommendationMessages(
        this.id,
        computed(() => this.client() || this.dietitian()),
        this.replies,
    );
    protected readonly comments = this.messages.comments;
    protected readonly loading = this.messages.loading;
    protected readonly loadFailed = this.messages.failed;
    protected readonly earlier = this.messages.earlier;
    private readonly reply = computed(() => this.replies.get(this.id()));
    protected readonly saving = computed(() => this.reply().sending);
    protected readonly draft = linkedSignal({
        source: () => ({ id: this.id(), account: this.replies.owner(), text: this.reply().text }),
        computation: current => current.text,
    });
    protected readonly limit = COMMENT_MAX_LENGTH;
    protected readonly errorKey = computed(() => {
        if (this.loadFailed()) {
            return 'RECOMMENDATIONS.DISCUSSION.LOAD_ERROR';
        }
        return this.reply().failed ? 'RECOMMENDATIONS.DISCUSSION.SAVE_ERROR' : null;
    });
    private readonly locked = computed(() => !this.canComment() || this.loading() || this.loadFailed() || this.saving());
    protected readonly canSend = computed(() => !this.locked() && this.draft().trim().length > 0 && this.draft().length <= this.limit);
    protected readonly messageField = form(this.draft, path => {
        disabled(path, { when: () => this.locked() });
        maxLength(path, COMMENT_MAX_LENGTH);
    });
    protected readonly introduction = computed(() => {
        const body = this.recommendation()?.text.trim() ?? '';
        const heading = this.titleText()?.trim() ?? '';
        if (heading.length > 0 && body.startsWith(heading) && body.length > heading.length) {
            return { heading, body: body.slice(heading.length).trimStart() };
        }
        return { heading: '', body };
    });
    protected readonly author = computed(() => {
        const item = this.recommendation();
        const names = [item?.dietologistFirstName?.trim(), item?.dietologistLastName?.trim()];
        return {
            name: names.filter(Boolean).join(' '),
            initials: names
                .map(part => part?.[0])
                .join('')
                .toUpperCase(),
        };
    });
    protected readonly rows = computed(() => {
        const item = this.recommendation();
        let previousDay: string | undefined;
        return this.comments().map(comment => {
            const localDay = new Date(comment.createdAtUtc).toDateString();
            const dayStart = item !== undefined && previousDay !== localDay ? comment.createdAtUtc : null;
            previousDay = localDay;
            const name = [comment.authorFirstName, comment.authorLastName].filter(Boolean).join(' ').trim();
            const fallback = item !== undefined ? (this.dietitian() ? null : this.author().name) : comment.authorEmail;
            return {
                ...comment,
                dayStart,
                own:
                    item !== undefined &&
                    (this.dietitian() ? comment.authorUserId === item.dietologistUserId : comment.authorUserId !== item.dietologistUserId),
                name: name.length > 0 ? name : fallback,
            };
        });
    });

    public constructor() {
        effect(() => {
            const id = this.id();
            const text = this.draft();
            untracked(() => {
                this.replies.update(id, text);
            });
        });

        let opened: ReturnType<typeof this.messages.opened> = null;
        afterRenderEffect(() => {
            const current = this.messages.opened();
            const visible = this.visible();
            if (current !== null && current !== opened && visible) {
                opened = current;
                untracked(() => {
                    this.opened.emit(current);
                });
            }
        });

        // Keep the latest reply in view on arrival, without moving the reader while loading older replies.
        const lastId = computed(() => this.comments().at(-1)?.id);
        afterRenderEffect(() => {
            const timeline = this.timeline().nativeElement;
            if (lastId() !== undefined) {
                timeline.scrollTop = timeline.scrollHeight;
            } else {
                timeline.scrollTop = 0;
            }
        });
    }

    protected onVisibilityChange(): void {
        this.visible.set(!this.document.hidden);
    }

    protected submit(): void {
        if (!this.canSend()) {
            return;
        }
        this.replies.send(this.id(), this.draft(), this.destroy, comment => {
            this.replied.emit(comment);
        });
    }

    protected retryLoad(): void {
        this.messages.retry();
    }
}
