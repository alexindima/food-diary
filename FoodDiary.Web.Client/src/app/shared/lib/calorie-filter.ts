/** null means no bound. An invalid submitted value needs a validation message. */
export function parseCalorieBound(value: number | string | null): number | null | undefined {
    if (value === null || (typeof value === 'string' && value.trim() === '')) {
        return null;
    }

    const numericValue = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(numericValue) && numericValue >= 0 ? numericValue : undefined;
}
export function readCalories(value: string | null): number | null {
    return parseCalorieBound(value) ?? null;
}
