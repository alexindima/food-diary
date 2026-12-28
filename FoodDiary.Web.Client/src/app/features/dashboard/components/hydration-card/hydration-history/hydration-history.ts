import { afterNextRender, ChangeDetectionStrategy, Component, computed, input, linkedSignal, output, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import type { HydrationEntryId } from '../../../../../shared/models/semantics/entity-id';
import type { HydrationHistoryAction, HydrationHistoryView } from '../../../lib/hydration-history';

const PAGE_SIZE = 3;

@Component({
    selector: 'fd-hydration-history',
    imports: [FdUiButtonComponent, TranslatePipe, LocalizedNumberPipe, UserDateTimePipe],
    templateUrl: './hydration-history.html',
    styleUrl: './hydration-history.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'close($event)' },
})
export class HydrationHistoryComponent {
    public readonly total = input.required<number>();
    public readonly goal = input.required<number | null>();
    public readonly history = input.required<HydrationHistoryView | null>();
    public readonly canDelete = input.required<boolean>();
    public readonly isLoading = input.required<boolean>();
    public readonly dismiss = output();
    public readonly historyAction = output<HydrationHistoryAction>();
    public readonly goalAction = output();

    private readonly back = viewChild.required<FdUiButtonComponent>('back');
    private readonly entries = computed(() => this.history()?.entries ?? []);

    protected readonly language = injectCurrentLanguage();
    protected readonly title = computed(() => (this.canDelete() ? 'HYDRATION_CARD.HISTORY_TODAY' : 'HYDRATION_CARD.DETAILS_TITLE'));
    protected readonly recentCount = computed(() => this.entries().filter(entry => entry.removed !== true).length);
    protected readonly pages = computed(() => Math.max(1, Math.ceil(this.entries().length / PAGE_SIZE)));
    // Keep the same offset from the newest entries until that page disappears.
    private readonly offset = linkedSignal<number, number>({
        source: this.pages,
        computation: (pages, previous) => Math.min(previous?.value ?? 0, pages - 1),
    });
    protected readonly page = computed(() => this.pages() - this.offset());
    protected readonly rows = computed(() => {
        const start = this.offset() * PAGE_SIZE;
        return this.entries().slice(start, start + PAGE_SIZE);
    });

    public constructor() {
        afterNextRender(() => {
            this.back().focus();
        });
    }

    protected close(event?: Event): void {
        event?.stopPropagation();
        this.dismiss.emit();
    }

    protected changePage(step: -1 | 1): void {
        this.offset.update(offset => Math.max(0, Math.min(this.pages() - 1, offset + step)));
    }

    protected toggleRemoval(id: HydrationEntryId): void {
        const entry = this.rows().find(row => row.id === id);
        if (entry === undefined || !this.canDelete() || this.isLoading()) {
            return;
        }
        this.historyAction.emit({ type: entry.removed === true ? 'restore' : 'delete', id });
    }
}
