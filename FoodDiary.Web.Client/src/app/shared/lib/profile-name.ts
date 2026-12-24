export function profileFullName(firstName?: string | null, lastName?: string | null): string | null {
    const name = [firstName?.trim(), lastName?.trim()].filter(Boolean).join(' ');
    return name.length > 0 ? name : null;
}
