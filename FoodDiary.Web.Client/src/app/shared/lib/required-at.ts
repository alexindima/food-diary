/** Use only for indices guaranteed by an algorithm, never for unvalidated user or API input. */
export function requiredAt<T>(values: readonly T[], index: number): T {
    const value = values[index];
    if (value === undefined) {
        throw new RangeError(`Missing element at index ${index} in a collection of length ${values.length}.`);
    }
    return value;
}
