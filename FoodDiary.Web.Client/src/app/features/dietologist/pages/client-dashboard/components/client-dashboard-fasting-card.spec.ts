import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { clientClock } from '../client-dashboard-lib/client-clock';
import { ClientDashboardFastingCardComponent } from './client-dashboard-fasting-card';

describe('Client calendar', () => {
    it('displays the active fast and both ends of history in the client zone, then labels UTC when access changes', () => {
        TestBed.configureTestingModule({ providers: provideTranslateTesting() });
        TestBed.inject(TranslateService).use('en');
        const fixture = TestBed.createComponent(ClientDashboardFastingCardComponent);
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        ref.setInput('visible', true);
        ref.setInput('timeZoneId', 'America/New_York');
        ref.setInput('fasting', { startedAtUtc: utcInstant('2026-03-09T03:15:00Z') });
        ref.setInput('history', [{ startedAtUtc: utcInstant('2026-03-08T06:30:00Z'), endedAtUtc: utcInstant('2026-03-08T07:30:00Z') }]);
        fixture.detectChanges();
        expect(root.textContent).toContain('Mar 8, 2026, 23:15');
        expect(root.textContent).toContain('01:30');
        expect(root.textContent).toContain('03:30');

        ref.setInput('timeZoneId', null);
        fixture.detectChanges();
        expect(root.textContent).toContain('Mar 9, 2026, 03:15 UTC');
        expect(root.textContent).toContain('06:30 UTC');
        expect(root.textContent).toContain('07:30 UTC');

        ref.setInput('fasting', null);
        fixture.detectChanges();
        expect(ref.instance['formattedStartLabel']()).toBeNull();
        expect(root.textContent).not.toContain('03:15 UTC');
        expect(root.textContent).toContain('07:30 UTC');
    });

    it('labels the UTC day for unavailable zones, without silently using the browser clock', () => {
        const meal = '2026-03-09T03:15:00Z';
        expect(clientClock('en', 'America/New_York', 'meal')(meal)).toBe('23:15');
        expect(clientClock('en', 'Invalid/Zone', 'meal')(meal)).toBe('Mar 9, 2026, 03:15 UTC');
        expect(clientClock('en', null, 'meal')(meal)).toBe('Mar 9, 2026, 03:15 UTC');
        expect(clientClock('en', 'UTC', 'fast')('invalid')).toBeNull();
    });
});
