import { formatDate } from '@angular/common';
import { inject, Pipe, type PipeTransform } from '@angular/core';

import type { AdminCalendarDate } from '../models/semantics/admin-meaning';
import { AdminLocalizationService } from './admin-localization.service';

@Pipe({ name: 'adminCalendarDate' })
export class AdminCalendarDatePipe implements PipeTransform {
    private readonly localization = inject(AdminLocalizationService);

    public transform(value: AdminCalendarDate | null | undefined, pattern = 'mediumDate'): string | null {
        const day = /^\d{4}-\d{2}-\d{2}(?=T|$)/.exec(value ?? '')?.[0];
        if (day === undefined) {
            return null;
        }

        const midnight = new Date(`${day}T00:00:00.000Z`);
        return Number.isFinite(midnight.getTime()) && midnight.toISOString().startsWith(day)
            ? formatDate(midnight, pattern, this.localization.getLanguage(), 'UTC')
            : null;
    }
}
