import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { SkeletonComponent } from '../../../components/shared/skeleton/skeleton';
import { ItemPickerRowComponent } from './item-picker-row';
import { ItemPickerSearchService } from './item-select-dialog-lib/item-picker-search.service';
import { ItemPickerSelection } from './item-select-dialog-lib/item-picker-selection';

@Component({
    selector: 'fd-item-picker-results',
    imports: [ItemPickerRowComponent, TranslatePipe, FdUiButtonComponent, SkeletonComponent],
    templateUrl: './item-picker-results.html',
    styleUrl: './item-picker-results.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemPickerResultsComponent {
    protected readonly catalog = inject(ItemPickerSearchService);
    private readonly selection = inject(ItemPickerSelection);
    public readonly reviewing = input(false);
    protected readonly rows = computed(() => (this.reviewing() ? this.selection.portions().map(p => p.entry) : this.catalog.entries()));
    protected readonly boundary = computed(() => (this.reviewing() || this.catalog.recentCount() === 0 ? -1 : this.catalog.recentCount()));
    protected readonly failed = computed(() => !this.reviewing() && this.catalog.error());
    protected readonly loading = computed(() => !this.reviewing() && this.catalog.loading());
    protected readonly pending = computed(() => this.loading() && this.rows().length === 0);
    protected readonly empty = computed(() => !this.loading() && !this.failed() && this.rows().length === 0);
    protected readonly more = computed(() => !this.reviewing() && !this.failed() && this.catalog.hasMore());
}
