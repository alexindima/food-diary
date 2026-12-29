import { isPlatformBrowser } from '@angular/common';
import { computed, DOCUMENT, effect, inject, linkedSignal, PLATFORM_ID, type Signal } from '@angular/core';

import { MS_PER_DAY, MS_PER_HOUR, MS_PER_SECOND } from '../lib/time.constants';
import { CurrentLocalDayService } from './current-local-day.service';

const DAY_BOUNDARY_MARGIN = 2 * MS_PER_HOUR;

export function profileDayFormatter(timeZone: string | null | undefined): Intl.DateTimeFormat | null {
    if (
        timeZone === undefined ||
        timeZone === null ||
        timeZone === '' ||
        timeZone === new Intl.DateTimeFormat().resolvedOptions().timeZone
    ) {
        return null;
    }
    try {
        return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    } catch {
        // Older browsers may not recognize a recently introduced IANA identifier.
        return null;
    }
}

// The next calendar day can start 23 or 25 hours after the last midnight.
// Find the transition once per day, avoiding a polling timer or fixed UTC offset.
export function untilNextProfileDay(format: Intl.DateTimeFormat, now: number): number {
    const current = format.format(now);
    let low = now;
    let high = now + MS_PER_DAY + DAY_BOUNDARY_MARGIN;
    while (high - low > MS_PER_SECOND) {
        const middle = Math.floor((low + high) / 2);
        if (format.format(middle) === current) {
            low = middle;
        } else {
            high = middle;
        }
    }
    return high - now;
}

export function injectProfileCalendarDay(timeZone: Signal<string | null | undefined>): Signal<Date> {
    const local = inject(CurrentLocalDayService);
    const browserDocument = inject(DOCUMENT);
    const view = browserDocument.defaultView;
    const formatter = computed(() => profileDayFormatter(timeZone()));
    // Re-evaluate the instant when the profile zone changes, even after a long-lived tab resumes.
    const currentInstant = linkedSignal({ source: formatter, computation: () => Date.now() });

    if (view !== null && isPlatformBrowser(inject(PLATFORM_ID))) {
        effect(onCleanup => {
            const format = formatter();
            if (format === null) {
                return;
            }
            const delay = untilNextProfileDay(format, currentInstant());
            const refresh = (): void => {
                currentInstant.set(Date.now());
            };
            const resume = (): void => {
                if (!browserDocument.hidden && format.format(currentInstant()) !== format.format(Date.now())) {
                    refresh();
                }
            };
            const timer = view.setTimeout(refresh, delay);
            browserDocument.addEventListener('visibilitychange', resume);
            onCleanup(() => {
                view.clearTimeout(timer);
                browserDocument.removeEventListener('visibilitychange', resume);
            });
        });
    }

    return computed(() => {
        const format = formatter();
        if (format === null) {
            return local.today();
        }
        return dateInProfileZone(format, currentInstant());
    });
}

export function dateInProfileZone(format: Intl.DateTimeFormat, instant: number): Date {
    const parts = format.formatToParts(instant);
    const part = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find(item => item.type === type)?.value);
    return new Date(part('year'), part('month') - 1, part('day'));
}
