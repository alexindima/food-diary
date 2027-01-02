import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { AuthService } from '../../../services/auth.service';
import { PersonalPlanFacade } from '../../meal-plans/contracts/personal-plan';
import { QuickMealService } from '../../meals/contracts/quick-meal';
import { RecipeSuggestion } from '../../recipes/contracts/recipe-suggestion';
import { ShoppingListAddFacade } from '../../shopping-lists/contracts/shopping-list-add';
import { type AssistantAction, personalRecipeDraft, validAction } from './assistant-action';
import { AssistantActionsComponent } from './assistant-actions';
import { AssistantPlanComponent, personalDraft, selectPlanRecipe } from './assistant-plan';
import { AssistantPlanReviewComponent } from './assistant-plan-review';
import { AssistantRecipePicker } from './assistant-recipe-picker';
import { AssistantShoppingComponent } from './assistant-shopping';

const lunch = { day: 1, mealType: 'Lunch', title: 'Soup', servings: 2 };
const proposal: AssistantAction = {
    kind: 'recipe',
    title: ' Soup ',
    description: '',
    servings: 2,
    ingredients: [
        { name: ' Beans ', amount: '200 г' },
        { name: 'Water', amount: '1 cup' },
    ],
    steps: [' Mix '],
    meals: [lunch],
};

type Stub = ReturnType<typeof vi.fn>;

function setup(kind: string): {
    fixture: ComponentFixture<AssistantActionsComponent>;
    component: AssistantActionsComponent;
    owner: WritableSignal<string | null>;
    picker: { pickAsync: Stub };
    quick: { hasItems: WritableSignal<boolean>; addRecipe: Stub; updateDetails: Stub };
    navigate: Router['navigate'];
} {
    const owner = signal<string | null>('owner');
    const quick = { hasItems: signal(false), addRecipe: vi.fn(), updateDetails: vi.fn() };
    const picker = { pickAsync: vi.fn().mockResolvedValue({ id: 'chosen' }) };
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            { provide: AuthService, useValue: { getUserId: owner } },
            { provide: QuickMealService, useValue: quick },
        ],
    });
    TestBed.overrideComponent(AssistantActionsComponent, { set: { providers: [{ provide: AssistantRecipePicker, useValue: picker }] } });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(AssistantActionsComponent);
    fixture.componentRef.setInput('messageId', 'message-1');
    fixture.componentRef.setInput('action', { ...proposal, kind });
    fixture.detectChanges();
    return { fixture, owner, quick, picker, navigate, component: fixture.componentInstance };
}

describe('Assistant proposal boundaries', () => {
    it('rejects blank titles and an empty week and keeps an optional amount out of the recipe', () => {
        expect(validAction({ ...proposal, title: ' ' })).toBe(false);
        expect(validAction({ ...proposal, kind: 'plan', meals: [] })).toBe(false);
        const draft = personalRecipeDraft({ ...proposal, description: ' Warm ', ingredients: [{ name: 'Salt', amount: '  ' }] });
        expect(draft.description).toBe('Warm');
        expect(draft.ingredients).toEqual([{ name: 'Salt', amount: null, stepIndex: 0 }]);
    });
});

describe('Assistant actions', () => {
    it('keeps nutrition, author links, visibility and model IDs out of a draft', () => {
        const untrusted = {
            ...proposal,
            visibility: 'Public',
            nutrition: { calories: 9 },
            sourceUrl: 'https://example.org',
            ingredients: [{ name: ' Beans ', amount: '200 г', productId: 'untrusted', stepIndex: 1 }],
        };
        expect(personalRecipeDraft(untrusted)).toEqual({
            name: 'Soup',
            description: null,
            steps: ['Mix'],
            ingredients: [{ name: 'Beans', amount: '200 г', stepIndex: 1 }],
            servings: 2,
            prepMinutes: null,
            cookMinutes: null,
            authorNutrition: null,
            nutrition: null,
            sourceUrl: null,
        });
    });

    it('rejects invalid portions, duplicate slots, unsupported actions and empty shopping lists', () => {
        expect(validAction({ ...proposal, kind: 'plan' })).toBe(true);
        expect(validAction({ ...proposal, kind: 'plan', meals: [lunch, lunch] })).toBe(false);
        expect(validAction({ ...proposal, kind: 'plan', meals: [{ ...lunch, day: 0 }] })).toBe(false);
        expect(validAction({ ...proposal, kind: 'plan', meals: [{ ...lunch, mealType: 'Other' }] })).toBe(false);
        expect(validAction({ ...proposal, kind: 'meal', servings: 1.5 })).toBe(false);
        expect(validAction({ ...proposal, kind: 'shopping', ingredients: [] })).toBe(false);
        expect(validAction({ ...proposal, kind: 'publish' })).toBe(false);
    });

    it('only passes a transient private recipe suggestion to the existing editor after review', async () => {
        const { component, fixture, navigate } = setup('recipe');
        component['toggle']();
        fixture.detectChanges();
        expect(navigate).not.toHaveBeenCalled();
        await component['openRecipeAsync']();
        expect(navigate).toHaveBeenCalledWith(['/recipes/add'], {
            info: new RecipeSuggestion('owner', 'assistant:message-1:recipe', personalRecipeDraft(proposal)),
        });
    });

    it('only stages the selected recipe and meal type in the diary', async () => {
        const { component, quick } = setup('meal');
        component['toggle']();
        expect(quick.addRecipe).not.toHaveBeenCalled();
        await component['mealDraftAsync']();
        expect(quick.addRecipe).toHaveBeenCalledWith({ id: 'chosen' }, 2);
        expect(quick.updateDetails).toHaveBeenCalledWith({ mealType: 'LUNCH' });
    });

    it('never overwrites a draft or resumes a previous owner’s picker', async () => {
        const { component, quick, picker, owner } = setup('meal');
        component['toggle']();
        const first = component['mealDraftAsync']();
        quick.hasItems.set(true);
        await first;
        await component['mealDraftAsync']();
        expect(picker.pickAsync).toHaveBeenCalledTimes(1);
        quick.hasItems.set(false);
        const second = component['mealDraftAsync']();
        owner.set('another-owner');
        await second;
        expect(quick.addRecipe).not.toHaveBeenCalled();
        expect(quick.updateDetails).not.toHaveBeenCalled();
    });
});

describe('Assistant action lifetime', () => {
    it('invalidates the previous selection on collapse even when reopened immediately', async () => {
        const { component, quick } = setup('meal');
        component['toggle']();
        const pending = component['mealDraftAsync']();
        component['toggle']();
        component['toggle']();
        await pending;
        expect(quick.addRecipe).not.toHaveBeenCalled();
        expect(component['ready']()).toBe(false);
    });

    it('drops a delayed selection when access is withdrawn and the card is destroyed', async () => {
        const { component, quick, fixture } = setup('meal');
        component['toggle']();
        const pending = component['mealDraftAsync']();
        fixture.destroy();
        await pending;
        expect(quick.addRecipe).not.toHaveBeenCalled();
    });

    it('closes a reviewed card after sign-out or a different message and blocks hidden actions', async () => {
        const { component, owner, fixture, navigate } = setup('recipe');
        component['toggle']();
        fixture.detectChanges();
        owner.set(null);
        fixture.detectChanges();
        await component['openRecipeAsync']();
        expect(component['expanded']()).toBe(false);
        owner.set('owner');
        component['toggle']();
        expect(component['expanded']()).toBe(true);
        fixture.componentRef.setInput('messageId', 'message-2');
        fixture.detectChanges();
        await component['openRecipeAsync']();
        expect(component['expanded']()).toBe(false);
        expect(navigate).not.toHaveBeenCalled();
    });
});

describe('Assistant plan review', () => {
    it('requires recipe matches for all meals and preserves separate changes to repeated suggestions', () => {
        const rows = [lunch, { ...lunch, day: 2 }].map((meal, index) => ({ ...meal, index, recipeId: '', recipeName: '' }));
        expect(personalDraft('Week', rows)).toBeNull();
        const matched = selectPlanRecipe(rows, 0, { id: 'one', name: 'First soup' });
        expect(matched.map(row => row.recipeId)).toEqual(['one', 'one']);
        const changed = selectPlanRecipe(matched, 1, { id: 'two', name: 'Second soup' });
        expect(personalDraft('Week', changed)).toEqual({
            name: 'Week',
            meals: [
                { day: 1, mealType: 'Lunch', servings: 2, recipeId: 'one' },
                { day: 2, mealType: 'Lunch', servings: 2, recipeId: 'two' },
            ],
        });
        expect(
            personalDraft(
                'Week',
                changed.map(row => ({ ...row, servings: 0 })),
            ),
        ).toBeNull();
    });

    it('executes no implicit write and invalidates a menu preview when the portions change', async () => {
        const plan = {
            busy: signal(false),
            preview: signal(null),
            saved: signal(null),
            failed: signal(false),
            review: vi.fn(),
            reset: vi.fn(),
            confirm: vi.fn(),
        };
        const picker = { pickAsync: vi.fn().mockResolvedValue({ id: 'chosen', name: 'Soup' }) };
        TestBed.configureTestingModule({ providers: [provideTranslateTesting(), provideRouter([])] });
        TestBed.overrideComponent(AssistantPlanComponent, {
            set: {
                providers: [
                    { provide: PersonalPlanFacade, useValue: plan },
                    { provide: AssistantRecipePicker, useValue: picker },
                ],
            },
        });
        const fixture = TestBed.createComponent(AssistantPlanComponent);
        fixture.componentRef.setInput('proposal', {
            ...proposal,
            kind: 'plan',
            title: 'Week',
            meals: [{ ...lunch, recipeId: 'untrusted' }],
        });
        fixture.componentRef.setInput('operation', 'plan');
        fixture.detectChanges();
        const component = fixture.componentInstance;
        component['preview']();
        expect(plan.review).not.toHaveBeenCalled();
        plan.busy.set(true);
        await component['chooseAsync'](0);
        expect(picker.pickAsync).not.toHaveBeenCalled();
        plan.busy.set(false);
        picker.pickAsync.mockResolvedValueOnce(null);
        await component['chooseAsync'](0);
        expect(component['draft']()).toBeNull();
        await component['chooseAsync'](0);
        fixture.detectChanges();
        component['preview']();
        expect(plan.review).toHaveBeenCalledWith({ name: 'Week', meals: [{ day: 1, mealType: 'Lunch', recipeId: 'chosen', servings: 2 }] });
        plan.reset.mockClear();
        component['fields'][0]?.servings().value.set(1);
        fixture.detectChanges();
        expect(plan.reset).toHaveBeenCalledOnce();
        expect(plan.confirm).not.toHaveBeenCalled();
    });
});

describe('Assistant shopping review', () => {
    it('submits only checked items and edited quantities to the reviewed shopping list', async () => {
        const shopping = {
            setScope: vi.fn(),
            confirmed: signal(false),
            busy: signal(false),
            message: signal(null),
            previewTarget: signal({ name: 'Groceries' }),
            confirmAsync: vi.fn(),
        };
        TestBed.configureTestingModule({ providers: [provideTranslateTesting(), provideRouter([])] });
        TestBed.overrideComponent(AssistantShoppingComponent, {
            set: { providers: [{ provide: ShoppingListAddFacade, useValue: shopping }] },
        });
        const fixture = TestBed.createComponent(AssistantShoppingComponent);
        fixture.componentRef.setInput('title', 'Soup');
        fixture.componentRef.setInput('operation', 'operation');
        fixture.componentRef.setInput('ingredients', proposal.ingredients);
        fixture.detectChanges();
        const component = fixture.componentInstance;
        component['fields'][0]?.amount().value.set(' ');
        expect(component['chosen']()[0]).toEqual({ name: 'Beans', amountText: null });
        component['fields'][0]?.amount().value.set('1 jar');
        component['fields'][1]?.selected().value.set(false);
        fixture.detectChanges();
        expect(shopping.setScope).toHaveBeenCalledWith('operation', 'Soup');
        expect(shopping.confirmAsync).not.toHaveBeenCalled();
        await component['confirmAsync']();
        expect(shopping.confirmAsync).toHaveBeenCalledWith([{ name: 'Beans', amountText: '1 jar' }], 'operation');
    });
});

describe('Assistant recipe selection', () => {
    it('accepts only a recipe from the picker and returns null after cancellation', async () => {
        const recipe = { id: 'chosen', name: 'Beans' };
        const afterClosed = vi
            .fn()
            .mockReturnValueOnce(of({ type: 'Recipe', recipe }))
            .mockReturnValueOnce(of({ type: 'Product' }))
            .mockReturnValueOnce(of(null));
        const open = vi.fn().mockReturnValue({ afterClosed, close: vi.fn() });
        TestBed.configureTestingModule({ providers: [AssistantRecipePicker, { provide: FdUiDialogService, useValue: { open } }] });
        const picker = TestBed.inject(AssistantRecipePicker);
        expect(await picker.pickAsync()).toEqual(recipe);
        expect(await picker.pickAsync()).toBeNull();
        expect(await picker.pickAsync()).toBeNull();
        expect(open.mock.calls[0]?.[1]).toMatchObject({ data: { initialTab: 'Recipe', lockInitialTab: true, hideAmount: true } });
    });
    it('closes an outstanding picker when its owner is destroyed', async () => {
        const closed = new Subject<unknown>();
        const close = vi.fn();
        const open = vi.fn().mockReturnValue({ afterClosed: vi.fn().mockReturnValue(closed), close });
        TestBed.configureTestingModule({ providers: [AssistantRecipePicker, { provide: FdUiDialogService, useValue: { open } }] });
        const pending = TestBed.inject(AssistantRecipePicker).pickAsync();
        TestBed.resetTestingModule();
        expect(await pending).toBeNull();
        expect(close).toHaveBeenCalledOnce();
    });
    it('previews measured ingredients and keeps free text for unmeasured groceries', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting(), { provide: PersonalPlanFacade, useValue: {} }] });
        const fixture = TestBed.createComponent(AssistantPlanReviewComponent);
        fixture.componentRef.setInput('preview', {
            ingredients: [{ name: 'Rice', amount: 200, unit: 'g' }, { name: 'Salt', amount: null, note: 'To taste' }, { name: 'Pepper' }],
        });
        expect(fixture.componentInstance['groceries']()).toEqual([
            { name: 'Rice', amount: '200 g' },
            { name: 'Salt', amount: 'To taste' },
            { name: 'Pepper', amount: '' },
        ]);
    });
});
