import { afterNextRender, ChangeDetectionStrategy, Component, computed, input, linkedSignal, output, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import type { DashboardHydrationHistory } from '../../../../../shared/models/dashboard.data';
import type { HydrationEntryId } from '../../../../../shared/models/semantics/entity-id';

const PAGE_SIZE = 3;

type HistoryDraft = {
    page: number;
    removed: readonly HydrationEntryId[];
    submitted: boolean;
};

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
    public readonly history = input.required<DashboardHydrationHistory | null>();
    public readonly canDelete = input.required<boolean>();
    public readonly isLoading = input.required<boolean>();
    public readonly dismiss = output();
    public readonly confirm = output<readonly HydrationEntryId[]>();
    public readonly goalAction = output();

    private readonly back = viewChild.required<FdUiButtonComponent>('back');
    // A refreshed snapshot must never inherit unconfirmed deletions from an older one.
    private readonly draft = linkedSignal({
        source: () => ({ history: this.history(), total: this.total(), editable: this.canDelete() }),
        computation: (): HistoryDraft => ({ page: 0, removed: [], submitted: false }),
    });
    private readonly entries = computed(() => this.history()?.entries ?? []);

    protected readonly language = injectCurrentLanguage();
    protected readonly title = computed(() => (this.canDelete() ? 'HYDRATION_CARD.HISTORY_TODAY' : 'HYDRATION_CARD.DETAILS_TITLE'));
    protected readonly busy = computed(() => this.isLoading() || this.draft().submitted);
    protected readonly hasChanges = computed(() => this.draft().removed.length > 0);
    protected readonly closeLabel = computed(() => (this.hasChanges() ? 'HYDRATION_CARD.HISTORY_DISCARD' : 'HYDRATION_CARD.HISTORY_BACK'));
    protected readonly pages = computed(() => Math.max(1, Math.ceil(this.entries().length / PAGE_SIZE)));
    // Entries arrive newest first, so the initial offset represents the last page.
    protected readonly page = computed(() => this.pages() - this.draft().page);
    protected readonly rows = computed(() => {
        const { page, removed } = this.draft();
        const start = page * PAGE_SIZE;
        return this.entries()
            .slice(start, start + PAGE_SIZE)
            .map(entry => ({ ...entry, removed: removed.includes(entry.id) }));
    });
    protected readonly previewTotal = computed(() => {
        const { removed } = this.draft();
        const deduction = this.entries().reduce((sum, entry) => sum + (removed.includes(entry.id) ? entry.amountMl : 0), 0);
        return Math.max(0, this.total() - deduction);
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

    protected saveChanges(): void {
        if (this.busy() || !this.hasChanges() || !this.canDelete()) {
            return;
        }
        this.draft.update(draft => ({ ...draft, submitted: true }));
        this.confirm.emit(this.draft().removed);
    }

    protected changePage(step: -1 | 1): void {
        this.draft.update(draft => ({ ...draft, page: Math.max(0, Math.min(this.pages() - 1, draft.page + step)) }));
    }

    protected toggleRemoval(id: HydrationEntryId): void {
        if (!this.canDelete() || this.busy() || !this.rows().some(row => row.id === id)) {
            return;
        }
        this.draft.update(draft => ({
            ...draft,
            removed: draft.removed.includes(id) ? draft.removed.filter(current => current !== id) : [...draft.removed, id],
        }));
    }
}
