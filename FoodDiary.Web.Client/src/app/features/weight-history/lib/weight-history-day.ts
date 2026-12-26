import { isPlatformBrowser } from '@angular/common';
import { computed, DOCUMENT, effect, inject, PLATFORM_ID, type Signal, signal } from '@angular/core';

import { MS_PER_DAY, MS_PER_HOUR, MS_PER_SECOND } from '../../../shared/lib/time.constants';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';

const DAY_BOUNDARY_MARGIN = 2 * MS_PER_HOUR;

function formatterFor(timeZone: string | null | undefined): Intl.DateTimeFormat | null {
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
export function untilNextWeightDay(format: Intl.DateTimeFormat, now: number): number {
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

export function injectWeightHistoryDay(timeZone: Signal<string | null | undefined>): Signal<Date> {
    const local = inject(CurrentLocalDayService);
    const view = inject(DOCUMENT).defaultView;
    const formatter = computed(() => formatterFor(timeZone()));
    const instant = signal(new Date());

    if (view !== null && isPlatformBrowser(inject(PLATFORM_ID))) {
        effect(onCleanup => {
            const format = formatter();
            if (format === null) {
                return;
            }
            const delay = untilNextWeightDay(format, instant().getTime());
            const timer = view.setTimeout(() => {
                instant.set(new Date());
            }, delay);
            onCleanup(() => {
                view.clearTimeout(timer);
            });
        });
    }

    return computed(() => {
        const format = formatter();
        if (format === null) {
            return local.today();
        }
        const parts = format.formatToParts(instant());
        const part = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find(item => item.type === type)?.value);
        return new Date(part('year'), part('month') - 1, part('day'));
    });
}
