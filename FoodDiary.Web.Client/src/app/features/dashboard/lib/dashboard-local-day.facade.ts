import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent, Subject } from 'rxjs';

import { BrowserWindowService } from '../../../shared/platform/browser-window.service';
import { dateInProfileZone, profileDayFormatter, untilNextProfileDay } from '../../../shared/platform/profile-calendar-day';
import { normalizeDate } from './dashboard-date.utils';

@Injectable()
export class DashboardLocalDayFacade {
    private readonly browserWindow = inject(BrowserWindowService);
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly dayChanges = new Subject<Date>();
    private readonly zone = signal(new Intl.DateTimeFormat().resolvedOptions().timeZone);
    private formatter: Intl.DateTimeFormat | null = null;
    private readonly currentDay = signal(normalizeDate(new Date()));
    private midnightTimer: number | null = null;
    public readonly today = this.currentDay.asReadonly();
    public readonly timeZoneId = this.zone.asReadonly();
    public readonly changes = this.dayChanges.asObservable();

    public constructor() {
        const view = this.document.defaultView;
        if (view === null || !this.browserWindow.isAvailable()) {
            return;
        }
        fromEvent(this.document, 'visibilitychange')
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                if (this.document.visibilityState === 'visible') {
                    this.refresh();
                }
            });
        fromEvent(view, 'focus')
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.refresh());
        this.scheduleMidnight();
        this.destroyRef.onDestroy(() => {
            this.browserWindow.clearTimeout(this.midnightTimer);
            this.dayChanges.complete();
        });
    }

    public setTimeZone(id: string | null | undefined): void {
        const formatter = profileDayFormatter(id);
        const zone = formatter === null || id === undefined || id === null ? new Intl.DateTimeFormat().resolvedOptions().timeZone : id;
        if (zone !== this.zone()) {
            this.formatter = formatter;
            this.zone.set(zone);
            this.updateDay(true);
        }
    }

    public calendarDay(instant: Date): Date {
        return this.formatter === null ? normalizeDate(instant) : dateInProfileZone(this.formatter, instant.getTime());
    }

    public refresh(): Date {
        return this.updateDay(false);
    }

    private updateDay(zoneChanged: boolean): Date {
        const now = new Date();
        const today = this.calendarDay(now);
        const dayChanged = today.getTime() !== this.currentDay().getTime();
        if (dayChanged) {
            this.currentDay.set(today);
        }
        this.scheduleMidnight(now);
        // A different zone can change the snapshot boundaries without changing its date label.
        if (dayChanged || zoneChanged) {
            this.dayChanges.next(today);
        }
        return today;
    }

    private scheduleMidnight(now = new Date()): void {
        if (!this.browserWindow.isAvailable()) {
            return;
        }
        this.browserWindow.clearTimeout(this.midnightTimer);
        const nextMidnight = normalizeDate(now);
        nextMidnight.setDate(nextMidnight.getDate() + 1);
        const delay = this.formatter === null ? nextMidnight.getTime() - now.getTime() : untilNextProfileDay(this.formatter, now.getTime());
        this.midnightTimer = this.browserWindow.setTimeout(() => this.refresh(), delay);
    }
}
