import type { ShoppingListSummary } from '../../../shared/models/shopping-list.data';
import { SHOPPING_LIST_NAME_LIMIT } from './shopping-list-input.constants';

export function repeatedListName(name: string, lists: readonly ShoppingListSummary[]): string {
    const match = / \((\d{1,6})\)$/u.exec(name);
    const base = name.slice(0, match?.index);
    const taken = new Set(lists.map(list => list.name));
    let number = match === null ? 2 : Number(match[1]) + 1;
    let candidate: string;
    do {
        const suffix = ` (${number})`;
        // The API limits UTF-16 length. Do not split an emoji at the boundary.
        const prefix = base.slice(0, SHOPPING_LIST_NAME_LIMIT - suffix.length).replace(/[\uD800-\uDBFF]$/u, '');
        candidate = prefix.trimEnd() + suffix;
        number++;
    } while (taken.has(candidate));
    return candidate;
}
