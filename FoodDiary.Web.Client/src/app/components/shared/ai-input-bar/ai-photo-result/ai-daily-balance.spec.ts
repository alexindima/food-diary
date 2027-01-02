import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { DAILY_NUTRITION, type DailyNutritionResult } from '../../../../shared/lib/daily-nutrition';
import { AiDailyBalanceComponent } from './ai-daily-balance';

const originalCalories = 534;
const changedCalories = 1200;
async function renderBalanceAsync(
    value: DailyNutritionResult | Error,
): Promise<{ fixture: ComponentFixture<AiDailyBalanceComponent>; read: ReturnType<typeof vi.fn>; host: HTMLElement }> {
    const read = vi.fn(() => (value instanceof Error ? throwError(() => value) : of(value)));
    TestBed.configureTestingModule({
        imports: [AiDailyBalanceComponent],
        providers: [provideTranslateTesting(), { provide: DAILY_NUTRITION, useValue: read }],
    });
    const fixture = TestBed.createComponent(AiDailyBalanceComponent);
    fixture.componentRef.setInput('date', '2026-05-21');
    fixture.componentRef.setInput('zone', 'Asia/Tokyo');
    fixture.componentRef.setInput('calories', originalCalories);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, read, host: fixture.nativeElement as HTMLElement };
}
describe('recognized meal daily balance', () => {
    it('uses the browser zone when omitted and never draws a percentage for a zero target', async () => {
        const pending = new Subject<DailyNutritionResult>();
        const read = vi.fn(() => pending);
        TestBed.configureTestingModule({
            imports: [AiDailyBalanceComponent],
            providers: [provideTranslateTesting(), { provide: DAILY_NUTRITION, useValue: read }],
        });
        const fixture = TestBed.createComponent(AiDailyBalanceComponent);
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('date', '2026-05-21');
        fixture.componentRef.setInput('calories', originalCalories);
        fixture.detectChanges();
        expect(host.textContent).toContain('AI_REVIEW.BALANCE_LOADING');
        expect(read).toHaveBeenCalledExactlyOnceWith(expect.any(Date), new Intl.DateTimeFormat().resolvedOptions().timeZone);
        pending.next({ calorieGoal: 0, calories: 0, protein: 0, carbs: 0, fat: 0 });
        pending.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector('.track')).toBeNull();
        expect(host.querySelector('strong.over')?.textContent).toContain(String(originalCalories));
    });
    it('shows the signed after-meal budget without fetching again when servings change', async () => {
        const { fixture, host, read } = await renderBalanceAsync({ calorieGoal: 2200, calories: 1160, protein: 40, carbs: 50, fat: 25 });
        expect(host.querySelector('strong')?.textContent).toContain('626');
        fixture.componentRef.setInput('calories', changedCalories);
        fixture.detectChanges();
        expect(host.querySelector('strong.over')?.textContent).toContain('40');
        expect(read).toHaveBeenCalledExactlyOnceWith(expect.any(Date), 'Asia/Tokyo');
        fixture.componentRef.setInput('date', '2026-05-22');
        fixture.detectChanges();
        await fixture.whenStable();
        expect(read).toHaveBeenCalledTimes(2);
    });
    it.each([
        [null, 'NO_GOAL'],
        ['incomplete', 'INCOMPLETE'],
        [new Error('offline'), 'BALANCE_ERROR'],
    ] as const)('does not show a zero for %s', async (value, key) => {
        const { host } = await renderBalanceAsync(value);
        expect(host.textContent).toContain(`AI_REVIEW.${key}`);
        expect(host.querySelector('.track')).toBeNull();
    });
});
