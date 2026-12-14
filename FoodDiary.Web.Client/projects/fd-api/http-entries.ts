import type { HttpHeaders, HttpParams } from '@angular/common/http';

export function* httpEntries(source: HttpHeaders | HttpParams | null): Iterable<readonly [key: string, values: string[]]> {
    if (source === null) {
        return;
    }

    for (const key of source.keys()) {
        const values = source.getAll(key);
        yield [key, values !== null && values.length > 0 ? values : []];
    }
}
