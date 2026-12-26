import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    type ElementRef,
    input,
    output,
    viewChild,
    viewChildren,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { LessonArticle } from '../../../../lib/lesson-article';

export const TAKEAWAY_INDEX = -1;

@Component({
    selector: 'fd-lesson-reader-contents',
    imports: [TranslatePipe, FdUiIconComponent],
    templateUrl: './lesson-reader-contents.html',
    styleUrl: './lesson-reader-contents.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LessonReaderContentsComponent {
    public readonly article = input.required<LessonArticle>();
    public readonly active = input.required<number>();
    public readonly navigate = output<number>();
    public readonly autoFocus = input(false);
    protected readonly takeawayIndex = TAKEAWAY_INDEX;
    private readonly links = viewChild.required<ElementRef<HTMLElement>>('links');
    private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('link');

    public constructor() {
        afterNextRender(() => {
            if (this.autoFocus()) {
                this.currentLink()?.focus({ preventScroll: true });
            }
        });
        afterRenderEffect(() => {
            const links = this.links().nativeElement;
            const current = this.currentLink();
            if (current === undefined) {
                return;
            }
            const box = links.getBoundingClientRect();
            const item = current.getBoundingClientRect();
            if (item.top < box.top) {
                links.scrollTop += item.top - box.top;
            } else if (item.bottom > box.bottom) {
                links.scrollTop += item.bottom - box.bottom;
            }
        });
    }

    private currentLink(): HTMLButtonElement | undefined {
        const index = this.active() + (this.article().takeaway === null ? 0 : 1);
        return this.buttons()[index]?.nativeElement;
    }
}
