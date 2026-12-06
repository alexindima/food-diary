import { formatDate } from '@angular/common';
import { inject, Pipe, type PipeTransform } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import { parseCalendarDateUtc } from '../lib/local-date.utils';
import type { CalendarDate } from '../models/semantics/date-value';
import { resolveTranslateLanguage } from './translate-language.utils';

@Pipe({ name: 'calendarDate' })
export class CalendarDatePipe implements PipeTransform {
    private readonly translate = inject(TranslateService);

    public transform(value: CalendarDate | null | undefined, pattern = 'mediumDate', locale?: string): string | undefined {
        const day = parseCalendarDateUtc(value);
        return day === null ? undefined : formatDate(day, pattern, locale ?? resolveTranslateLanguage(this.translate), 'UTC');
    }
}
