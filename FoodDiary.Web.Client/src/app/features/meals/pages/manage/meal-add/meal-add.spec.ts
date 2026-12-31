import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { describe, expect, it } from 'vitest';

import { formatDateInputValue } from '../../../../../shared/lib/local-date.utils';
import type { MealTypeOption } from '../../../../../shared/lib/meal-type.util';
import { UserFacade } from '../../../../../shared/lib/user.facade';
import type { CalendarDate } from '../../../../../shared/models/semantics/date-value';
import { MealManageFormComponent } from '../../../components/manage/meal-manage-form';
import { MealAddComponent } from './meal-add';

const ADD_URL = '/meals/add';

@Component({ selector: 'fd-meal-manage-form', template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class MealManageFormStubComponent {
    public readonly diaryTask = input(null);
    public readonly openManualItem = input(false);
    public readonly initialMealType = input<MealTypeOption | null>(null);
    public readonly initialDate = input<CalendarDate | null>(null);
    public readonly initialInstant = input<Date | null>(null);
}

describe('MealAddComponent', () => {
    it('checks the supplied minute against the profile date across midnight', async () => {
        const harness = await setupHarnessAsync('Asia/Kathmandu');
        const instant = new Date('2026-12-31T18:30:00Z');
        await harness.navigateByUrl(`${ADD_URL}?dateFrom=2027-01-01&dateTo=2027-01-01&mealAt=${instant.toISOString()}`, MealAddComponent);
        expect(renderedEditor(harness).initialInstant()).toEqual(instant);
    });

    it('accepts the exact minute only for the corresponding local diary day', async () => {
        const harness = await setupHarnessAsync();
        const instant = new Date('2026-10-25T01:30:00Z');
        const day = formatDateInputValue(instant);
        const url = `${ADD_URL}?dateFrom=${day}&dateTo=${day}&mealAt=`;
        await harness.navigateByUrl(url + instant.toISOString(), MealAddComponent);
        const editor = renderedEditor(harness);
        expect(editor.initialInstant()).toEqual(instant);
        for (const invalid of ['bad', '2026-10-25T25:30:00.000Z', '2026-10-25T01:30:55.000Z', '2026-10-21T01:30:00.000Z']) {
            await harness.navigateByUrl(url + invalid, MealAddComponent);
            expect(editor.initialInstant()).toBeNull();
        }
    });

    it('creates the add page wrapper', async () => {
        const harness = await setupHarnessAsync();

        expect(await harness.navigateByUrl(ADD_URL, MealAddComponent)).toBeTruthy();
    });

    it('binds one local diary day independently of manual entry and clears it for a range', async () => {
        const harness = await setupHarnessAsync();
        const page = await harness.navigateByUrl(
            `${ADD_URL}?dateFrom=2026-12-22&dateTo=2026-12-22&manual=1&mealType=BREAKFAST`,
            MealAddComponent,
        );
        const editor = renderedEditor(harness);
        expect(editor.initialDate()).toBe('2026-12-22');
        expect(editor.openManualItem()).toBe(true);
        expect(editor.initialMealType()).toBe('BREAKFAST');

        expect(await harness.navigateByUrl(`${ADD_URL}?dateFrom=2024-02-29&dateTo=2024-02-29`, MealAddComponent)).toBe(page);
        expect(editor.initialDate()).toBe('2024-02-29');
        expect(await harness.navigateByUrl(`${ADD_URL}?dateFrom=2024-02-29&dateTo=2024-03-01`, MealAddComponent)).toBe(page);
        expect(editor.initialDate()).toBeNull();
    });

    it.each(['', 'dateFrom=2024-02-29', 'dateTo=2024-02-29', 'dateFrom=2026-02-29&dateTo=2026-02-29'])(
        'leaves the default date untouched for an open or invalid diary filter "%s"',
        async query => {
            const harness = await setupHarnessAsync();
            await harness.navigateByUrl(`${ADD_URL}?${query}`, MealAddComponent);
            expect(renderedEditor(harness).initialDate()).toBeNull();
        },
    );

    it('binds the first query values and clears inputs when query parameters are removed', async () => {
        const harness = await setupHarnessAsync();
        const page = await harness.navigateByUrl(`${ADD_URL}?manual=1&manual=0&mealType=%20dinner%20&mealType=BREAKFAST`, MealAddComponent);
        const editor = renderedEditor(harness);
        expect(editor.openManualItem()).toBe(true);
        expect(editor.initialMealType()).toBe('DINNER');

        expect(await harness.navigateByUrl(`${ADD_URL}?manual=0&manual=1&mealType=BREAKFAST`, MealAddComponent)).toBe(page);
        expect(editor.openManualItem()).toBe(false);
        expect(editor.initialMealType()).toBe('BREAKFAST');

        expect(await harness.navigateByUrl(ADD_URL, MealAddComponent)).toBe(page);
        expect(editor.openManualItem()).toBe(false);
        expect(editor.initialMealType()).toBeNull();
    });

    it.each([
        { stateMealType: ' lunch ', expectedMealType: 'LUNCH' },
        { stateMealType: 'unknown', expectedMealType: null },
        { stateMealType: 123, expectedMealType: 'DINNER' },
    ])('resolves navigation state meal type $stateMealType over the query when it is a string', async testCase => {
        const harness = await setupHarnessAsync();

        await TestBed.inject(Router).navigateByUrl(`${ADD_URL}?mealType=DINNER`, { state: { mealType: testCase.stateMealType } });
        harness.detectChanges();

        expect(renderedEditor(harness).initialMealType()).toBe(testCase.expectedMealType);
    });
});

async function setupHarnessAsync(timeZoneId?: string): Promise<RouterTestingHarness> {
    TestBed.configureTestingModule({
        providers: [
            { provide: UserFacade, useValue: { user: signal({ timeZoneId }) } },
            provideRouter([{ path: 'meals/add', component: MealAddComponent }], withComponentInputBinding()),
        ],
    });
    TestBed.overrideComponent(MealAddComponent, {
        remove: { imports: [MealManageFormComponent] },
        add: { imports: [MealManageFormStubComponent] },
    });

    return RouterTestingHarness.create();
}

function renderedEditor(harness: RouterTestingHarness): MealManageFormStubComponent {
    const editor = harness.routeDebugElement?.queryAll(By.directive(MealManageFormStubComponent)).at(0);
    if (editor === undefined) {
        throw new Error('Expected the meal form in the add page');
    }
    return editor.injector.get(MealManageFormStubComponent);
}
