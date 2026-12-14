/** Use a segment's nearest endpoint for out-of-range control points, or the first item for a non-empty series. */
export function chartValueAt<T>(values: readonly [T, ...T[]], index: number, fallback: T = values[0]): T {
    return values[index] ?? fallback;
}
