/** Require a specific test fixture, mock call or rendered element. For absence checks use the original lookup. */
export function requiredItem<T>(items: ArrayLike<T> | null | undefined, index: number): T {
    const item = items?.[index];
    if (item === undefined) {
        throw new Error(`Expected an item at index ${index}, received ${items?.length ?? 0} items.`);
    }
    return item;
}
