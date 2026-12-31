import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiIconComponent,
    FdUiInputComponent,
    FdUiMenuComponent,
    FdUiMenuItemComponent,
    FdUiMenuTriggerDirective,
} from 'fd-ui-kit';

import type { ClientSummary } from '../../../../../shared/models/dietologist.data';
import type { UserId } from '../../../../../shared/models/semantics/entity-id';
import { type RosterFilter, type RosterOrder, rosterOrders, type RosterRow } from '../dietologist-clients-lib/roster';
import { RosterItemComponent } from './roster-item';

@Component({
    selector: 'fd-dietologist-clients-list',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiInputComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        RosterItemComponent,
    ],
    templateUrl: './dietologist-clients-list.html',
    styleUrl: './dietologist-clients-list.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DietologistClientsListComponent {
    public readonly items = input.required<RosterRow[]>();
    public readonly selected = input<UserId | null>(null);
    public readonly search = model('');
    public readonly order = model<RosterOrder>('priority');
    public readonly filter = input<RosterFilter>('all');
    public readonly empty = input(false);
    public readonly waiting = input(false);
    public readonly clientOpen = output<ClientSummary>();
    public readonly quickReply = output<RosterRow>();
    public readonly resetList = output();
    protected readonly orders = rosterOrders;
    protected readonly groups = computed(() => {
        const rows = this.items();
        if (rows.length === 0) {
            return [];
        }
        if (this.filter() !== 'all' || this.order() !== 'priority' || this.search().trim() !== '' || rows[0]?.priority === 0) {
            return [{ title: 'DIETOLOGIST.ROSTER.RESULTS', rows }];
        }
        return [
            { title: 'DIETOLOGIST.ROSTER.NEEDS', rows: rows.filter(row => row.priority > 0) },
            { title: 'DIETOLOGIST.ROSTER.REST', rows: rows.filter(row => row.priority === 0) },
        ].filter(group => group.rows.length > 0);
    });
    protected readonly noResults = computed(() => this.items().length === 0 && !this.waiting());
    protected searchChanged(value: string | number | null): void {
        this.search.set(String(value ?? ''));
    }
}
