export function withoutSetItem<T>(values: ReadonlySet<T>, item: T): ReadonlySet<T> {
    const next = new Set(values);
    next.delete(item);
    return next;
}
