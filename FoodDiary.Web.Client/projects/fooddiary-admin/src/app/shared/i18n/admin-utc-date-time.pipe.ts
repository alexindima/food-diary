import { formatDate } from '@angular/common';
import { inject, Pipe, type PipeTransform } from '@angular/core';

import type { AdminUtcInstant } from '../models/semantics/admin-meaning';
import { AdminLocalizationService } from './admin-localization.service';

@Pipe({ name: 'adminUtcDateTime' })
export class AdminUtcDateTimePipe implements PipeTransform {
    private readonly localization = inject(AdminLocalizationService);

    public transform(value: AdminUtcInstant | null | undefined, pattern = 'mediumDate'): string | null {
        return value === null || value === undefined ? null : formatDate(value, pattern, this.localization.getLanguage(), 'UTC');
    }
}
