import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { RecipePortionFacade } from '../../../lib/detail/recipe-portion.facade';
import { RecipePortionBalanceComponent } from './recipe-portion-balance';

type Balance = { calories: number; proteins: number; fats: number; carbs: number };
type Draft = {
    day: WritableSignal<string>;
    today: WritableSignal<boolean>;
    hasItems: WritableSignal<boolean>;
    remaining: WritableSignal<Balance | null>;
    goals: WritableSignal<Balance | null>;
    before: WritableSignal<Balance | null>;
    loading: WritableSignal<boolean>;
    failed: WritableSignal<boolean>;
    incomplete: WritableSignal<boolean>;
    draftNutrition: WritableSignal<null>;
    refresh: () => void;
};
function makeDraft(): Draft {
    return {
        day: signal('2026-01-10'),
        today: signal(false),
        hasItems: signal(true),
        remaining: signal<Balance | null>(null),
        goals: signal<Balance | null>(null),
        before: signal<Balance | null>(null),
        loading: signal(false),
        failed: signal(false),
        incomplete: signal(false),
        draftNutrition: signal(null),
        refresh: vi.fn(),
    };
}
function render(): {
    fixture: ComponentFixture<RecipePortionBalanceComponent>;
    draft: Draft;
    error: WritableSignal<string | null>;
    host: HTMLElement;
} {
    const draft = makeDraft();
    const error = signal<string | null>(null);
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            {
                provide: RecipePortionFacade,
                useValue: { draft, error, language: signal('en') },
            },
        ],
    });
    const fixture = TestBed.createComponent(RecipePortionBalanceComponent);
    return { fixture, draft, error, host: fixture.nativeElement as HTMLElement };
}

it('distinguishes existing intake from this portion and caps the filled bar at the goal', () => {
    const { fixture, draft, host } = render();
    draft.before.set({ calories: 500, proteins: 60, fats: 50, carbs: 100 });
    draft.goals.set({ calories: 2000, proteins: 80, fats: 50, carbs: 200 });
    draft.remaining.set({ calories: -50, proteins: 20, fats: 0, carbs: 100 });
    fixture.detectChanges();
    expect(host.querySelector('.energy.over')?.textContent).toContain('PRODUCT_PORTION.OVER');
    expect(fixture.componentInstance['day']()).toBe('2026-01-10');
    const balance = fixture.componentInstance['balance']();
    expect(balance?.energy).toEqual({ value: 50, over: true, total: 2050, max: 2000, base: 75, extra: 25 });
    expect(balance?.macros[0]).toMatchObject({ key: 'proteins', base: 25, extra: 50 });
    expect(host.querySelector<HTMLElement>('.proteins b')?.style.width).toBe('50%');
    draft.goals.set(null);
    draft.before.set(null);
    fixture.detectChanges();
    expect(fixture.componentInstance['balance']()?.energy).toMatchObject({ value: 50, max: 0, base: 0, extra: 0 });
    expect(host.querySelector<HTMLElement>('.proteins .fd-ui-progress-track')?.hidden).toBe(true);
});

it('offers retry on failure and does not replace an invalid portion with a missing goal prompt', () => {
    const { fixture, draft, error, host } = render();
    draft.loading.set(true);
    fixture.detectChanges();
    expect(host.textContent).toContain('COMMON.LOADING');
    draft.loading.set(false);
    draft.failed.set(true);
    fixture.detectChanges();
    const retry = host.querySelector<HTMLButtonElement>('button');
    expect(retry?.textContent).toContain('QUICK_MEAL.BALANCE_RETRY');
    retry?.click();
    expect(draft.refresh).toHaveBeenCalledOnce();
    draft.failed.set(false);
    error.set('RECIPE_PORTION.INVALID');
    fixture.detectChanges();
    expect(host.querySelector('.status')).toBeNull();
    error.set(null);
    fixture.detectChanges();
    expect(host.textContent).toContain('RECIPE_PORTION.NO_GOAL');
    draft.incomplete.set(true);
    fixture.detectChanges();
    expect(host.textContent).toContain('PRODUCT_PORTION.PARTIAL');
});
