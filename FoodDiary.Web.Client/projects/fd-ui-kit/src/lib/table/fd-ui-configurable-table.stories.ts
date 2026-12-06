import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiDialogService } from '../dialog/fd-ui-dialog.service';
import {
    FdUiTableColumnsDialogComponent,
    type FdUiTableColumnsDialogData,
    type FdUiTableColumnSetting,
} from './fd-ui-table-columns-dialog';
import { type FdUiTableSortDirection, FdUiTableSortHeaderComponent } from './fd-ui-table-sort-header';

type Column = 'name' | 'portions';
const defaults: ReadonlyArray<FdUiTableColumnSetting<Column>> = [
    { id: 'name', visible: true },
    { id: 'portions', visible: true },
];
const definitions = { name: { label: 'Dish', required: true }, portions: { label: 'Portions' } } as const;
const dishes = [
    { name: 'Oat porridge', portions: 2 },
    { name: 'Lentil soup', portions: 4 },
];

@Component({
    selector: 'fd-configurable-table-preview',
    imports: [FdUiButtonComponent, FdUiTableSortHeaderComponent],
    templateUrl: './fd-ui-configurable-table.stories.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class ConfigurableTablePreviewComponent {
    private readonly dialogs = inject(FdUiDialogService);
    private readonly layout = signal(defaults);
    protected readonly direction = signal<FdUiTableSortDirection>('ascending');
    protected readonly columns = computed(() => this.layout().filter(column => column.visible));
    protected readonly definitions = definitions;
    protected readonly rows = computed(() => (this.direction() === 'ascending' ? dishes : [dishes[1], dishes[0]]));

    protected toggleSort(): void {
        this.direction.update(direction => (direction === 'ascending' ? 'descending' : 'ascending'));
    }

    protected configure(): void {
        const dialog = this.dialogs.open<
            FdUiTableColumnsDialogComponent<Column>,
            FdUiTableColumnsDialogData<Column>,
            ReadonlyArray<FdUiTableColumnSetting<Column>>
        >(FdUiTableColumnsDialogComponent, {
            size: 'sm',
            data: { title: 'Table columns', definitions, columns: this.layout(), defaults },
        });
        dialog.afterClosed().subscribe(layout => {
            if (layout !== undefined) {
                this.layout.set(layout);
            }
        });
    }
}

const meta: Meta<ConfigurableTablePreviewComponent> = {
    title: 'Foundation/Configurable table',
    component: ConfigurableTablePreviewComponent,
    tags: ['autodocs'],
};
export default meta;
export const Configurable: StoryObj<ConfigurableTablePreviewComponent> = {};
