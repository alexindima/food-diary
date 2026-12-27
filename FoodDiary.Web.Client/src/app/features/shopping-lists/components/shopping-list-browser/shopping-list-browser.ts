import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, fdUiCoerceInputTextValue, FdUiFocusWhenDirective, FdUiIconComponent, FdUiInputComponent } from 'fd-ui-kit';

import type { ShoppingListId } from '../../../../shared/models/semantics/entity-id';
import type { ShoppingListPage, ShoppingListSummary } from '../../../../shared/models/shopping-list.data';
import { ShoppingListBrowserFacade } from '../../lib/shopping-list-browser.facade';
import { SHOPPING_LIST_NAME_LIMIT } from '../../lib/shopping-list-input.constants';

@Component({
    selector: 'fd-shopping-list-browser',
    imports: [FdUiFocusWhenDirective, TranslatePipe, FdUiButtonComponent, FdUiIconComponent, FdUiInputComponent],
    templateUrl: './shopping-list-browser.html',
    styleUrl: './shopping-list-browser.scss',
    providers: [ShoppingListBrowserFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShoppingListBrowserComponent {
    protected readonly browser = inject(ShoppingListBrowserFacade);
    public readonly initialPage = input<ShoppingListPage | null>(null);
    public readonly lists = input.required<readonly ShoppingListSummary[]>();
    public readonly selectedId = input<ShoppingListId | null>(null);
    public readonly focusSearch = input(true);
    public readonly createRequested = output<string | void>();
    protected readonly maxNameLength = SHOPPING_LIST_NAME_LIMIT;
    protected readonly search = signal<string | number | null>('');
    private readonly searchText = computed(() => fdUiCoerceInputTextValue(this.search()).trim());
    protected readonly createName = computed(() =>
        !this.browser.loading() && !this.browser.failed() && this.matches().length === 0 ? this.searchText() : '',
    );
    public readonly listSelected = output<ShoppingListId>();
    protected readonly completedOpen = signal(false);
    protected readonly query = computed(() => this.searchText().toLocaleLowerCase());
    protected readonly matches = computed(() => {
        const current = new Map(this.lists().map(list => [list.id, list]));
        return this.browser.lists().map(list => {
            const latest = current.get(list.id) ?? list;
            const completed = latest.itemsCount > 0 && latest.remainingCount === 0;
            return { ...latest, completed, statusKey: this.statusKey(completed, latest.itemsCount) };
        });
    });
    protected readonly completed = computed(() => this.matches().filter(list => list.completed));
    protected readonly visible = computed(() => this.matches().filter(list => this.query().length > 0 || !list.completed));
    private statusKey(completed: boolean, itemsCount: number): string | null {
        if (completed) {
            return 'SHOPPING_LIST.DONE_STATUS';
        }
        return itemsCount === 0 ? 'SHOPPING_LIST.EMPTY_LIST' : null;
    }
    protected onScroll(element: HTMLElement): void {
        const threshold = 80;
        if (element.scrollHeight - element.scrollTop - element.clientHeight < threshold && !this.browser.failed()) {
            this.browser.loadMore();
        }
    }
    public constructor() {
        effect(onCleanup => {
            const query = this.query();
            const page = this.initialPage();
            if (page !== null && query.length === 0) {
                this.browser.seed(page);
                return;
            }
            this.browser.cancelSearch();
            const delay = 300;
            const timer = setTimeout(() => {
                this.browser.reset(query);
            }, delay);
            onCleanup(() => {
                clearTimeout(timer);
            });
        });
    }
}
