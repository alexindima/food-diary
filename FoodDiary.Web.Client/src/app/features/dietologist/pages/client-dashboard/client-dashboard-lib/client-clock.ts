/** A UTC fallback must show its date too, since it can differ from the client's diary day. */
export function clientClock(
    language: string,
    timeZoneId: string | null | undefined,
    mode: 'meal' | 'fast',
): (utc: string) => string | null {
    const time: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
    const date: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
    const zone = timeZoneId?.trim();
    let formatter: Intl.DateTimeFormat | undefined;
    if (zone !== undefined && zone !== '') {
        try {
            formatter = new Intl.DateTimeFormat(language, { ...time, ...(mode === 'fast' ? date : {}), timeZone: zone });
        } catch {
            // Unknown zone on this browser. Never silently use the dietitian's local clock.
        }
    }
    const clock = formatter ?? new Intl.DateTimeFormat(language, { ...date, ...time, timeZone: 'UTC', timeZoneName: 'short' });
    return utc => {
        const instant = Date.parse(utc);
        return Number.isFinite(instant) ? clock.format(instant) : null;
    };
}
