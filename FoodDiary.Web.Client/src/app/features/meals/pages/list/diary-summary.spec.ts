import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { UserFacade } from '../../../../shared/lib/user.facade';
import type { MealDaySummary } from '../../../../shared/models/meal.data';
import type { User } from '../../../../shared/models/user.data';
import { DiarySummaryComponent } from './diary-summary';

const nutrientCount = 4;

function renderSummary(): {
    fixture: ComponentFixture<DiarySummaryComponent>;
    profile: WritableSignal<Partial<User> | null>;
    host: HTMLElement;
} {
    const profile = signal<Partial<User> | null>(null);
    TestBed.configureTestingModule({
        providers: [provideTranslateTesting(), { provide: UserFacade, useValue: { user: profile } }],
    });
    const fixture = TestBed.createComponent(DiarySummaryComponent);
    fixture.componentRef.setInput('loading', 'initial');
    fixture.componentRef.setInput('today', true);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return { fixture, profile, host };
}

describe('Diary summary loading', () => {
    it('uses known targets only for today and keeps the loading controls inert', () => {
        const { fixture, profile, host } = renderSummary();
        const tracks = (): boolean[] => Array.from(host.querySelectorAll('.track'), track => !track.hasAttribute('hidden'));
        expect(host.querySelector('.fd-ui-card')?.getAttribute('aria-busy')).toBe('true');
        expect(host.querySelector('button')).toBeNull();
        expect(tracks()).toEqual([true, true, true, true]);

        profile.set({ goalsRevision: 'v1' });
        fixture.detectChanges();
        expect(host.querySelector<HTMLElement>('.ring')?.hidden).toBe(true);
        expect(tracks()).toEqual([false, false, false, false]);

        profile.set({ goalsRevision: 'v2', dailyCalorieTarget: 2000, proteinTarget: 100, carbTarget: 200, fiberTarget: 0 });
        fixture.detectChanges();
        expect(host.querySelector<HTMLElement>('.ring')?.hidden).toBe(false);
        expect(tracks()).toEqual([true, false, true, false]);

        fixture.componentRef.setInput('today', false);
        fixture.detectChanges();
        expect(tracks()).toEqual([true, true, true, true]);
    });

    it('keeps the actual summary during refresh, including an empty day without targets', () => {
        const { fixture, host } = renderSummary();
        const emptyDay: MealDaySummary = {
            date: '2026-05-07',
            totalCalories: 0,
            mealCount: 0,
            totalProteins: 0,
            totalFats: 0,
            totalCarbs: 0,
            totalFiber: 0,
        };
        fixture.componentRef.setInput('summary', emptyDay);
        fixture.componentRef.setInput('loading', 'idle');
        fixture.detectChanges();
        expect(host.querySelector('.fd-ui-card')?.getAttribute('aria-busy')).toBeNull();
        expect(host.querySelector('fd-skeleton, fd-ui-progress-ring, .track')).toBeNull();
        expect(host.querySelectorAll('.nutrient')).toHaveLength(nutrientCount);
        expect(host.querySelector('.numbers strong')?.textContent).toBe('0');
        const value = host.querySelector('.numbers strong');
        fixture.componentRef.setInput('loading', 'refreshing');
        fixture.detectChanges();
        expect(host.querySelector('.numbers strong')).toBe(value);
        expect(host.querySelector('.fd-ui-card')?.getAttribute('aria-busy')).toBe('true');
        expect(host.querySelector('fd-ui-loader')).toBeNull();
    });
});
