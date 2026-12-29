const QUARTERS = ['', '¼', '½', '¾'] as const;

/** Keep the amount exact on small cards and in the quarter-step control. */
export function portionLabel(portions: number): string {
    const whole = Math.floor(portions);
    const fraction = QUARTERS[(portions - whole) * QUARTERS.length];
    return fraction === undefined || fraction === '' ? String(portions) : `${whole === 0 ? '' : whole}${fraction}`;
}
