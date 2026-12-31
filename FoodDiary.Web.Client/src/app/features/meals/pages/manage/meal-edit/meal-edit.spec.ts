import { Component, input } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it, vi } from 'vitest';

import type { Meal } from '../../../../../shared/models/meal.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { MealManageFormComponent } from '../../../components/manage/meal-manage-form';
import { MealEditComponent } from './meal-edit';

@Component({
    selector: 'fd-meal-manage-form',
    template: '',
    providers: [{ provide: MealManageFormComponent, useExisting: MealEditorStub }],
})
class MealEditorStub {
    public readonly diaryTask = input(null);
    public readonly meal = input<Meal | null>(null);
    public readonly canLeaveAsync = vi.fn().mockResolvedValue(false);
}

describe('MealEditComponent', () => {
    it('passes the resolved meal to the already mounted form', () => {
        const { fixture, editor } = setupComponent();
        expect(editor.meal()).toBeNull();

        const meal = createMeal();
        fixture.componentRef.setInput('meal', meal);
        fixture.detectChanges();

        expect(editor.meal()).toBe(meal);
    });

    it('respects a blocked departure from the meal editor', async () => {
        const { fixture, editor } = setupComponent();
        await expect(fixture.componentInstance.canLeaveAsync()).resolves.toBe(false);
        expect(editor.canLeaveAsync).toHaveBeenCalledOnce();
    });
});

function setupComponent(): {
    editor: MealEditorStub;
    fixture: ComponentFixture<MealEditComponent>;
} {
    TestBed.overrideComponent(MealEditComponent, {
        remove: { imports: [MealManageFormComponent] },
        add: { imports: [MealEditorStub] },
    });
    const fixture = TestBed.createComponent(MealEditComponent);
    fixture.detectChanges();

    return {
        editor: fixture.debugElement.query(By.directive(MealEditorStub)).injector.get(MealEditorStub),
        fixture,
    };
}

function createMeal(overrides: Partial<Meal> = {}): Meal {
    return {
        id: entityId<'meal'>('meal-1'),
        date: utcInstant('2026-05-14T12:00:00Z'),
        mealType: 'LUNCH',
        comment: null,
        imageUrl: null,
        imageAssetId: null,
        totalCalories: 500,
        totalProteins: 30,
        totalFats: 20,
        totalCarbs: 50,
        totalFiber: 5,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        preMealSatietyLevel: null,
        postMealSatietyLevel: null,
        items: [],
        aiSessions: [],
        ...overrides,
    };
}
