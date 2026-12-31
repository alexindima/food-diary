import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form, required } from '@angular/forms/signals';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { createMealManageFormValue } from '../meal-manage-lib/meal-manage-form.mapper';
import { type MealGeneralFieldErrors, MealGeneralInfoComponent } from './meal-general-info';

describe('MealGeneralInfoComponent', () => {
    it('reveals the photo panel and brings its summary into focus when a task requires a photo', async () => {
        const { fixture } = await setupComponentAsync();
        const root = fixture.nativeElement as HTMLElement;
        const panel = root.querySelector('details');
        if (!(panel instanceof HTMLDetailsElement)) {
            throw new Error('Missing photo panel');
        }
        const scroll = vi.fn();
        panel.scrollIntoView = scroll;
        fixture.componentInstance.revealPhoto();
        fixture.detectChanges();
        expect(panel.open).toBe(true);
        expect(document.activeElement).toBe(panel.querySelector('summary'));
        expect(scroll).toHaveBeenCalledWith({ block: 'center' });
    });
    it('keeps optional fields collapsed in a new meal', async () => {
        const { fixture } = await setupComponentAsync();
        const element = fixture.nativeElement as HTMLElement;

        expect(element.textContent).toContain('MEAL_MANAGE.EXTRA_TITLE');
        expect(element.querySelector('details')?.open).toBe(false);
    });
});

type MealGeneralInfoSetup = {
    fixture: ComponentFixture<MealGeneralInfoComponent>;
};

async function setupComponentAsync(): Promise<MealGeneralInfoSetup> {
    await TestBed.configureTestingModule({
        imports: [MealGeneralInfoComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(MealGeneralInfoComponent);
    fixture.componentRef.setInput('mealForm', createMealForm());
    fixture.componentRef.setInput('generalErrors', createEmptyGeneralErrors());
    fixture.detectChanges();

    return { fixture };
}

function createMealForm(): ReturnType<typeof form> {
    return TestBed.runInInjectionContext(() =>
        form(signal({ ...createMealManageFormValue(), date: '2026-04-05', time: '10:30', mealType: 'BREAKFAST' }), path => {
            required(path.date);
            required(path.time);
        }),
    );
}

function createEmptyGeneralErrors(): MealGeneralFieldErrors {
    return {
        date: null,
        time: null,
        mealType: null,
        comment: null,
    };
}
