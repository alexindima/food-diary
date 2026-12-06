import { formatDate } from '@angular/common';
import { inject, Pipe, type PipeTransform } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import type { UtcInstant } from '../models/semantics/date-value';
import { resolveTranslateLanguage } from './translate-language.utils';

@Pipe({
    name: 'userDateTime',
})
export class UserDateTimePipe implements PipeTransform {
    private readonly translate = inject(TranslateService);

    public transform(value: Date | UtcInstant | null | undefined, pattern = 'mediumDate', locale?: string): string | undefined {
        if (value === null || value === undefined) {
            return undefined;
        }

        try {
            return formatDate(value, pattern, locale ?? resolveTranslateLanguage(this.translate));
        } catch {
            return undefined;
        }
    }
}
