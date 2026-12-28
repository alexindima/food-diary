const MAX_SEGMENTS = 36;
type FastingScale = { step: number; segments: Array<{ offset: number; hours: number }> };

export function buildFastingScale(hours: number): FastingScale {
    const step = Math.max(1, Math.ceil(hours / MAX_SEGMENTS));
    return {
        step,
        segments: Array.from({ length: Math.ceil(hours / step) }, (_, index) => ({
            offset: index * step,
            hours: Math.min(step, hours - index * step),
        })),
    };
}

export function fastingStampFormatter(locale: string, timeZone?: string): (value: Date | null) => { day: string; time: string } {
    const day = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, { timeZone, day: 'numeric', month: 'short' });
    const clock = new Intl.DateTimeFormat(locale, { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    return value => (value === null ? { day: '', time: '' } : { day: day.format(value), time: clock.format(value) });
}
