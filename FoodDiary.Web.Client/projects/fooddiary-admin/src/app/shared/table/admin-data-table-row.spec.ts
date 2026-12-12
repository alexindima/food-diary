import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { AdminDataTableRowComponent } from './admin-data-table-row';

const NAME = { id: 'name', label: 'Name', sort: undefined };
const STATUS = { id: 'status', label: 'Status', sort: undefined };

@Component({
    imports: [AdminDataTableRowComponent],
    template: `
        <table>
            <tbody>
                <tr [fdAdminTableRow]="columns()" [cells]="{ name: nameCell, status: statusCell }">
                    <ng-template #nameCell><td>Alex</td></ng-template>
                    <ng-template #statusCell><td>Active</td></ng-template>
                </tr>
            </tbody>
        </table>
    `,
})
class RowHost {
    public readonly columns = signal([STATUS, NAME]);
}

describe('AdminDataTableRowComponent', () => {
    it('renders only the configured cells in column order as the layout changes', () => {
        const fixture = TestBed.createComponent(RowHost);
        const host = fixture.nativeElement as HTMLElement;
        const cells = (): string[] => Array.from(host.querySelectorAll('tbody tr td'), cell => cell.textContent.trim());
        fixture.detectChanges();
        expect(cells()).toEqual(['Active', 'Alex']);

        fixture.componentInstance.columns.set([NAME]);
        fixture.detectChanges();
        expect(cells()).toEqual(['Alex']);
    });
});
