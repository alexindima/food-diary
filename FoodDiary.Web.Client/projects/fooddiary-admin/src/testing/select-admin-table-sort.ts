import { assert } from 'vitest';

export function selectAdminTableSort(table: Element | null, column: string): void {
    assert(table !== null, 'Expected a table');
    const button = table.querySelector<HTMLButtonElement>(`th[data-column="${column}"] button`);
    assert(button !== null, `Expected a sort control for ${column}`);
    button.click();
}
