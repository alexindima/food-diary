import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { type FdUiTableSortDirection, FdUiTableSortHeaderComponent } from './fd-ui-table-sort-header';

@Component({
    imports: [FdUiTableSortHeaderComponent],
    template: `<table aria-label="Dishes">
        <thead>
            <tr>
                <th [fdUiTableSort]="direction()" label="Portions" (fdUiSortSelected)="selected()"></th>
            </tr>
        </thead>
    </table>`,
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class TestTable {
    public readonly direction = signal<FdUiTableSortDirection | null | undefined>(undefined);
    public readonly selected = vi.fn();
}

describe('Table sort header', () => {
    it('keeps native column semantics and emits only from a sortable heading', () => {
        const fixture = TestBed.createComponent(TestTable);
        fixture.detectChanges();
        const element = (fixture.nativeElement as HTMLElement).querySelector<HTMLTableCellElement>('th');
        if (element === null) {
            throw new Error('Expected the native table header');
        }
        expect(element.getAttribute('scope')).toBe('col');
        expect(element.getAttribute('aria-sort')).toBeNull();
        expect(element.querySelector('button')).toBeNull();
        expect(element.textContent.trim()).toBe('Portions');

        fixture.componentInstance.direction.set(null);
        fixture.detectChanges();
        expect(element.getAttribute('aria-sort')).toBeNull();
        const button = element.querySelector('button');
        expect(button?.textContent).toContain('unfold_more');
        button?.click();
        expect(fixture.componentInstance.selected).toHaveBeenCalledOnce();

        for (const [direction, icon] of [
            ['ascending', 'arrow_upward'],
            ['descending', 'arrow_downward'],
        ] as const) {
            fixture.componentInstance.direction.set(direction);
            fixture.detectChanges();
            expect(element.getAttribute('aria-sort')).toBe(direction);
            expect(element.querySelector('button')?.textContent).toContain(icon);
        }
    });
});
