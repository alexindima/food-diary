import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { DAYS_IN_WEEK, shiftDay } from '../../lib/plan-calendar';
import { MAX_SERVINGS, RecipePlanFacade } from '../../lib/recipe-plan.facade';
import type { RecipePlanDay } from '../../lib/recipe-plan-preview';
import { RecipePlanDialogComponent } from './recipe-plan-dialog';

const FIRST_DATE = '2027-01-04';
const KCAL = 320;
const GOAL = 2000;
const OCCUPIED = { name: 'Oats', calories: KCAL, sameRecipe: false, blocked: false };

function day(number: number, values: Partial<RecipePlanDay> = {}): RecipePlanDay {
    return {
        number,
        date: shiftDay(FIRST_DATE, number - 1),
        selected: true,
        occupied: null,
        replace: false,
        before: 0,
        total: KCAL,
        goal: GOAL,
        ...values,
    };
}

class RecipePlanHarness {
    public readonly vm = {
        loading: signal(false),
        saving: signal(false),
        canSave: signal(true),
        error: signal<string | null>(null),
        recipe: signal({
            name: 'Pancakes',
            imageUrl: 'https://example.com/photo.jpg',
            illustration: 'url(/assets/images/recipes/plate-pancakes.svg)',
        }),
        nutrition: signal({ calories: KCAL, proteins: 1, fats: 2, carbs: null }),
        plans: signal([
            { id: 'p1', name: 'Spring' },
            { id: 'p2', name: 'Summer' },
        ]),
        planId: signal<string | null>('p2'),
        readOnlyPlan: signal(false),
        name: signal('New plan'),
        mealType: signal('Breakfast'),
        servings: signal(1),
        days: signal<RecipePlanDay[]>([]),
        selectPlan: vi.fn(),
        selectMeal: vi.fn(),
        toggleDay: vi.fn(),
        toggleDays: vi.fn(),
        setServings: vi.fn(),
        setReplace: vi.fn(),
        retry: vi.fn(),
        close: vi.fn(),
        save: vi.fn(),
    };
    public readonly fixture: ComponentFixture<RecipePlanDialogComponent>;
    public readonly host: HTMLElement;
    public constructor(days: RecipePlanDay[] = [day(1)]) {
        this.vm.days.set(days);
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
        TestBed.overrideComponent(RecipePlanDialogComponent, { set: { providers: [{ provide: RecipePlanFacade, useValue: this.vm }] } });
        this.fixture = TestBed.createComponent(RecipePlanDialogComponent);
        this.host = this.fixture.nativeElement as HTMLElement;
        this.render();
    }
    public readonly render = (): void => {
        this.fixture.detectChanges();
    };
    public readonly button = (selector: string): HTMLButtonElement => {
        const node = this.host.querySelector(selector);
        if (!(node instanceof HTMLButtonElement)) {
            throw new Error(`Expected button ${selector}`);
        }
        return node;
    };
}

describe('RecipePlanDialogComponent selection', () => {
    it('keeps the selected week in view, toggles just its days, and previews selections across weeks', () => {
        const count = DAYS_IN_WEEK + 2;
        const days = Array.from({ length: count }, (_, index) => day(index + 1, { selected: index === DAYS_IN_WEEK }));
        const { vm, host, button, render } = new RecipePlanHarness(days);
        expect(host.querySelectorAll('.date')).toHaveLength(2);
        expect(button('.date').getAttribute('aria-pressed')).toBe('true');
        button('.calendar > div:first-child button').click();
        expect(vm.toggleDays).toHaveBeenCalledWith([DAYS_IN_WEEK + 1, count]);
        button('.pager button').click();
        render();
        expect(host.querySelectorAll('.date')).toHaveLength(DAYS_IN_WEEK);
        button('.date').click();
        expect(vm.toggleDay).toHaveBeenCalledWith(1);
        vm.days.set([day(1), ...days.slice(1)]);
        render();
        expect(host.querySelectorAll('.row')).toHaveLength(2);
        expect(button('.save button').textContent).toContain('MEAL_PLANS.RECIPE.ADD_DAYS');
        button('.meals fd-ui-button:last-child button').click();
        expect(vm.selectMeal).toHaveBeenCalledWith('Snack');
    });

    it('offers independent conflict choices, leaves blocked slots unchanged and marks excess calories', () => {
        const selected = [
            day(1, { occupied: OCCUPIED }),
            day(2, { occupied: { ...OCCUPIED, sameRecipe: true } }),
            day(DAYS_IN_WEEK, { occupied: { ...OCCUPIED, blocked: true } }),
        ];
        const { vm, host, render, button } = new RecipePlanHarness(selected);
        expect(host.querySelectorAll('.conflict')).toHaveLength(selected.length);
        expect(host.querySelectorAll('input:checked')).toHaveLength(2);
        expect(host.querySelectorAll('.choices')).toHaveLength(2);
        expect(host.textContent).toContain('MEAL_PLANS.RECIPE.CHANGE_SERVINGS');
        const change = host.querySelector('#recipe-conflict-2-replace');
        if (!(change instanceof HTMLInputElement)) {
            throw new Error('Expected a replacement choice');
        }
        change.click();
        expect(vm.setReplace).toHaveBeenCalledWith(2, true);
        expect(host.querySelector('#recipe-conflict-1-skip:checked')).toBeInstanceOf(HTMLInputElement);
        vm.days.set([day(2, { occupied: OCCUPIED, replace: true, before: GOAL, total: GOAL + KCAL })]);
        render();
        expect(host.querySelector('.over .meter:not([hidden])')).toBeInstanceOf(HTMLElement);
        expect(button('.save button').textContent).toContain('MEAL_PLANS.RECIPE.REPLACE_MEAL');
    });

    it('restores the chosen plan after editing the name, updates the signal and translates open controls', async () => {
        const { vm, fixture, host, render, button } = new RecipePlanHarness();
        fixture.debugElement.query(By.css('fd-ui-select')).triggerEventHandler('valueChange', null);
        expect(vm.selectPlan).toHaveBeenCalledWith(null);
        vm.planId.set(null);
        vm.days.set([day(1, { date: '' })]);
        render();
        const name = host.querySelector('fd-ui-input input');
        if (!(name instanceof HTMLInputElement)) {
            throw new Error('Expected a plan name field');
        }
        name.value = ' ';
        name.dispatchEvent(new Event('input'));
        render();
        expect(vm.name()).toBe(' ');
        expect(host.textContent).toContain('MEAL_PLANS.RECIPE.NAME_REQUIRED');
        expect(host.textContent).toContain('MEAL_PLANS.RECIPE.START_LATER');
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('ru', { MEAL_PLANS: { RECIPE: { CREATE_TITLE: 'Создать план питания' }, UI: { DAY: 'День' } } });
        await firstValueFrom(translate.use('ru'));
        render();
        expect(host.textContent).toContain('Создать план питания');
        expect(button('.date').textContent).toContain('День');
        button('.plan-name button').click();
        expect(vm.selectPlan).toHaveBeenLastCalledWith('p2');
    });
});

describe('RecipePlanDialogComponent preview', () => {
    it('distinguishes a portion change from replacing one slot while adding another', () => {
        const replacement = day(1, { occupied: { ...OCCUPIED, sameRecipe: true }, replace: true });
        const { vm, render, button } = new RecipePlanHarness([replacement]);
        expect(button('.save button').textContent).toContain('MEAL_PLANS.RECIPE.CHANGE_SERVINGS');
        vm.days.set([replacement, day(2)]);
        render();
        expect(button('.save button').textContent).toContain('MEAL_PLANS.RECIPE.ADD_REPLACE');
    });

    it('hides the meter for incomplete nutrition and scales a known meal without a daily goal', () => {
        const { host } = new RecipePlanHarness([day(1, { goal: null, total: null, before: null }), day(2, { goal: null })]);
        expect(host.querySelector('.row .note:not([hidden])')?.textContent).toContain('MEAL_PLANS.RECIPE.INCOMPLETE');
        expect(host.querySelectorAll('.meter:not([hidden])')).toHaveLength(1);
        expect(host.querySelector<HTMLElement>('.meter:not([hidden]) span:last-child')?.style.width).toBe('100%');
    });

    it('handles an empty week and a disappearing plan while returning from creation', () => {
        const { vm, host, render, button } = new RecipePlanHarness([]);
        vm.planId.set(null);
        vm.canSave.set(false);
        render();
        expect(host.textContent).toContain('MEAL_PLANS.RECIPE.NO_DAYS');
        expect(button('.save button').disabled).toBe(true);
        const back = button('.plan-name button');
        back.click();
        expect(vm.selectPlan).toHaveBeenCalledWith('p1');
        vm.plans.set([]);
        back.click();
        render();
        expect(vm.selectPlan).toHaveBeenCalledOnce();
        expect(back.closest('fd-ui-button[hidden]')).toBeInstanceOf(HTMLElement);
    });
});

describe('RecipePlanDialogComponent states', () => {
    it('falls back to the plate on a failed photo and forwards bounded portion changes', () => {
        const { vm, host, render, button } = new RecipePlanHarness();
        const photo = host.querySelector('.dish img');
        if (!(photo instanceof HTMLImageElement)) {
            throw new Error('Expected recipe cover');
        }
        expect(photo.src).toContain('photo.jpg');
        photo.dispatchEvent(new Event('error'));
        render();
        expect(host.querySelector<HTMLElement>('.dish .illustration')?.style.backgroundImage).toContain('plate-pancakes.svg');
        const preview = 'data:image/webp;base64,UklGRg==';
        vm.recipe.set({ ...vm.recipe(), imageUrl: preview });
        render();
        expect(host.querySelector('.dish img')?.getAttribute('src')).toBe(preview);
        expect(button('.counter button').disabled).toBe(true);
        button('.counter fd-ui-button:last-child button').click();
        expect(vm.setServings).toHaveBeenCalledWith(2);
        vm.servings.set(MAX_SERVINGS);
        render();
        expect(button('.counter fd-ui-button:last-child button').disabled).toBe(true);
    });

    it('displays pending, retry and incomplete states, preserving the plan selector in a read-only plan', () => {
        const { vm, host, render, button } = new RecipePlanHarness();
        vm.canSave.set(false);
        vm.loading.set(true);
        render();
        expect(host.querySelector('fd-ui-loader')).toBeInstanceOf(HTMLElement);
        vm.loading.set(false);
        vm.error.set('MEAL_PLANS.RECIPE_STATUS.LOAD_FAILED');
        render();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('LOAD_FAILED');
        button('footer fd-ui-button:last-child button').click();
        expect(vm.retry).toHaveBeenCalledOnce();
        vm.error.set(null);
        vm.readOnlyPlan.set(true);
        render();
        expect(host.querySelector('fd-ui-select')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('[role="status"]:not([hidden])')?.textContent).toContain('INCOMPLETE_PLAN');
        expect(button('.save button').disabled).toBe(true);
        vm.readOnlyPlan.set(false);
        vm.canSave.set(true);
        render();
        button('.save button').click();
        expect(vm.save).toHaveBeenCalledOnce();
        vm.saving.set(true);
        vm.canSave.set(false);
        render();
        expect(host.querySelector('.editor[inert]')).toBeInstanceOf(HTMLElement);
        expect(button('footer button').disabled).toBe(true);
        expect(button('.save button').disabled).toBe(true);
    });
});
