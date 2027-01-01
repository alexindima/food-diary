import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, form, FormField, maxLength, required } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize } from 'rxjs';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { UserDateTimePipe } from '../../../../shared/i18n/user-date-time.pipe';
import type { RecipeCommentId, RecipeId } from '../../../../shared/models/semantics/entity-id';
import { ExploreInteractionsFacade } from '../../lib/explore-interactions.facade';
import type { RecipeComment } from '../../models/comment.data';

const PAGE_SIZE = 20;
const MAX_LENGTH = 2000;

@Component({
    selector: 'fd-recipe-comments-dialog',
    imports: [
        FormField,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiTextareaComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        SkeletonComponent,
        UserDateTimePipe,
    ],
    templateUrl: './recipe-comments-dialog.html',
    styleUrl: './recipe-comments-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeCommentsDialogComponent {
    private readonly data = inject<{ recipeId: RecipeId; pinnedCommentId?: RecipeCommentId }>(FD_UI_DIALOG_DATA);
    private readonly facade = inject(ExploreInteractionsFacade);
    private readonly destroyRef = inject(DestroyRef);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly draft = signal({ text: '' });
    private nextPage = 1;

    protected readonly pinnedCommentId = this.data.pinnedCommentId;
    protected readonly missingTarget = signal(false);
    protected readonly comments = signal<RecipeComment[]>([]);
    protected readonly loading = signal(false);
    protected readonly submitting = signal(false);
    protected readonly failed = signal(false);
    protected readonly hasMore = signal(false);
    protected readonly showLoadButton = computed(() => this.failed() || this.hasMore());
    protected readonly loadLabel = computed(() => (this.failed() ? 'COMMENTS.RETRY' : 'COMMENTS.LOAD_MORE'));
    protected readonly form = form(this.draft, path => {
        disabled(path.text, { when: () => this.submitting() });
        required(path.text);
        maxLength(path.text, MAX_LENGTH);
    });

    public constructor() {
        this.loadNext();
    }

    protected loadNext(): void {
        if (this.loading() || this.submitting()) {
            return;
        }
        this.loading.set(true);
        this.failed.set(false);
        this.facade
            .getComments(this.data.recipeId, this.nextPage, PAGE_SIZE, this.pinnedCommentId)
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.loading.set(false);
                }),
            )
            .subscribe({
                next: page => {
                    if (page.page === 1 && this.pinnedCommentId !== undefined) {
                        this.missingTarget.set(!page.data.some(comment => comment.id === this.pinnedCommentId));
                    }
                    this.nextPage = page.page + 1;
                    this.hasMore.set(page.page < page.totalPages);
                    this.comments.update(current => {
                        const known = new Set(current.map(comment => comment.id));
                        return [...current, ...page.data.filter(comment => !known.has(comment.id))];
                    });
                },
                error: () => {
                    this.failed.set(true);
                },
            });
    }

    protected submit(): void {
        this.form().markAsTouched();
        const text = this.draft().text.trim();
        if (text.length === 0 || this.form().invalid() || this.submitting() || this.loading() || this.failed()) {
            return;
        }
        this.submitting.set(true);
        this.facade
            .createComment(this.data.recipeId, { text })
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.submitting.set(false);
                }),
            )
            .subscribe({
                next: comment => {
                    this.comments.update(current => {
                        const [first, ...rest] = current;
                        return first !== undefined && first.id === this.pinnedCommentId ? [first, comment, ...rest] : [comment, ...current];
                    });
                    this.form().reset({ text: '' });
                },
                error: () => {
                    this.toast.error(this.translate.instant('PUBLIC_RECIPES.ACTION_ERROR'));
                },
            });
    }
}
