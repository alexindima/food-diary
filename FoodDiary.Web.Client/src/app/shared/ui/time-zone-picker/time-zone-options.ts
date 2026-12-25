import { zoneAliases, zoneCities } from './time-zone-cities';

export type TimeZoneOption = {
    readonly id: string;
    readonly city: string;
    readonly offset: string;
};

type TimeZoneSearch = (query: string, limit: number) => { rows: TimeZoneOption[]; more: boolean };

const popularZones = ['Europe/Moscow', 'Asia/Tbilisi', 'Europe/London', 'America/New_York', 'Asia/Yekaterinburg', 'Asia/Dubai'];

function normalize(text: string): string {
    return text.trim().toLowerCase().normalize('NFD').replaceAll(/\p{M}/gu, '').replaceAll(/[_-]/gu, ' ');
}

function names(id: string): { russian: string; english: string } {
    const key = zoneAliases[id] ?? id;
    const [russian, english] = zoneCities[key] ?? [];
    const fallback = id.slice(id.lastIndexOf('/') + 1).replaceAll('_', ' ');
    return { russian: russian ?? fallback, english: english ?? fallback };
}

function offsetAt(id: string, date: Date): string | null {
    try {
        const offset = new Intl.DateTimeFormat('en', { timeZone: id, timeZoneName: 'longOffset' })
            .formatToParts(date)
            .find(part => part.type === 'timeZoneName')?.value;
        if (offset === undefined) {
            return null;
        }
        return offset === 'GMT' ? 'UTC+0' : offset.replace(/^GMT([+-])0?/u, 'UTC$1').replace(/:00$/u, '');
    } catch {
        // A newer CLDR zone may not be supported by this browser's time zone database yet.
        return null;
    }
}

export function timeZoneOption(id: string | undefined, language: string, date: Date): TimeZoneOption | null {
    if (id === undefined || (id !== 'UTC' && !id.includes('/'))) {
        return null;
    }
    const offset = offsetAt(id, date);
    if (offset === null) {
        return null;
    }
    const city = names(id);
    return { id, city: language.startsWith('ru') ? city.russian : city.english, offset };
}

function zoneIndex(selected: string | null, device: string | null): Array<{ id: string; search: string }> {
    const available = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : Object.keys(zoneCities);
    const ids = new Map<string, string>();
    for (const id of [selected, ...popularZones, device, 'UTC', ...available]) {
        if (id !== null && id !== '') {
            const key = zoneAliases[id] ?? id;
            if (!ids.has(key)) {
                ids.set(key, id);
            }
        }
    }
    const aliases = new Map(Object.entries(zoneAliases).map(([alias, key]) => [key, alias]));
    return Array.from(ids, ([key, id]) => {
        const { russian, english } = names(id);
        return { id, search: normalize([id, key, aliases.get(key), russian, english].join(' ')) };
    });
}

function offsetQuery(query: string): string | null {
    const text = query.replaceAll(/\s/gu, '').replace('−', '-').replace(/^utc/iu, '');
    if (!/^[+-]\d{1,2}$/u.test(text) && !/^[+-]\d{1,2}:?\d{2}$/u.test(text)) {
        return null;
    }
    const minuteLength = 2;
    const digits = text.slice(1).replace(':', '');
    const minutes = digits.length > minuteLength ? digits.slice(-minuteLength) : '00';
    const hours = digits.length > minuteLength ? digits.slice(0, -minuteLength) : digits;
    return `UTC${text.charAt(0)}${Number(hours)}${minutes === '00' ? '' : `:${minutes}`}`;
}

// Keep the index and current offsets only for the lifetime of the open dropdown.
// A normal city search formats just the visible results, even on the first keystroke.
export function createTimeZoneSearch(selected: string | null, device: string | null, language: string, date: Date): TimeZoneSearch {
    const index = zoneIndex(selected, device);
    const options = new Map<string, TimeZoneOption | null>();
    return (query: string, limit: number) => {
        const text = normalize(query);
        const offset = offsetQuery(query);
        const rows: TimeZoneOption[] = [];
        for (const { id, search } of index) {
            if (offset === null && !search.includes(text)) {
                continue;
            }
            if (!options.has(id)) {
                options.set(id, timeZoneOption(id, language, date));
            }
            const option = options.get(id);
            if (option === undefined || option === null || (offset !== null && option.offset !== offset)) {
                continue;
            }
            if (rows.length === limit) {
                return { rows, more: true };
            }
            rows.push(option);
        }
        return { rows, more: false };
    };
}
