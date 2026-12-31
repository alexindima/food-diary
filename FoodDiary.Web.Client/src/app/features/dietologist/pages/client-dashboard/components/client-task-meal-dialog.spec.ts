import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiDialogRef } from 'fd-ui-kit';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { nutritionMealFixture, nutritionSnapshotFixture } from '../../../../../../testing/nutrition-details.fixtures';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { DietologistFacade } from '../../../lib/dietologist.facade';
import type { DietologistDashboardSnapshot } from '../../../lib/dietologist-dashboard.data';
import { type ClientTaskMealData, ClientTaskMealDialogComponent } from './client-task-meal-dialog';

const data: ClientTaskMealData = {
    clientId: entityId<'user'>('client'),
    mealId: entityId<'meal'>('lunch'),
    day: new Date('2026-10-28T00:00:00Z'),
};
const lunch = nutritionMealFixture({ id: data.mealId, mealType: 'LUNCH', imageUrl: 'https://example.com/lunch.png' });
const other = nutritionMealFixture({ id: 'breakfast', mealType: 'BREAKFAST' });
const read = vi.fn<DietologistFacade['getClientDashboard']>();
const close = vi.fn();
const pageSize = 50;

function render(): { fixture: ComponentFixture<ClientTaskMealDialogComponent>; root: HTMLElement } {
    const fixture = TestBed.createComponent(ClientTaskMealDialogComponent);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
}

beforeEach(() => {
    read.mockReset();
    close.mockClear();
    TestBed.configureTestingModule({
        providers: [
            ...provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: data },
            { provide: FdUiDialogRef, useValue: { close } },
            { provide: DietologistFacade, useValue: { getClientDashboard: read } },
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { MEAL_TYPES: { LUNCH: 'Lunch', BREAKFAST: 'Breakfast' }, GENERAL: { UNITS: { KCAL: 'kcal' } } });
    translate.use('en');
});

describe('Meal linked to a client task', () => {
    it('searches only the requested day, stops at the linked meal and hides a failed image', async () => {
        const pending = new Subject<DietologistDashboardSnapshot>();
        const total = pageSize * 2 + 1;
        read.mockReturnValueOnce(of(nutritionSnapshotFixture([], { meals: { items: [other], total } }))).mockReturnValueOnce(pending);
        const { fixture, root } = render();
        expect(root.querySelector('fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(read.mock.calls).toEqual([1, 2].map(page => [data.clientId, { dateFrom: data.day, dateTo: data.day, page, pageSize }]));
        pending.next(nutritionSnapshotFixture([], { meals: { items: [other, lunch], total } }));
        pending.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(read).toHaveBeenCalledTimes(2);
        expect(root.textContent).toContain('Lunch');
        expect(root.textContent).not.toContain('Breakfast');
        expect(root.textContent).toContain('200 kcal');
        const image = root.querySelector('img');
        expect(image).toBeInstanceOf(HTMLImageElement);
        expect(image?.alt).toBe('Lunch');
        image?.dispatchEvent(new Event('error'));
        fixture.detectChanges();
        expect(root.querySelector('img')).toBeNull();
        expect(root.textContent).toContain('Lunch');
        const dismiss = root.querySelector('button');
        expect(dismiss).toBeInstanceOf(HTMLButtonElement);
        dismiss?.click();
        expect(close).toHaveBeenCalledOnce();
    });

    it.each([true, false])('stops on an unavailable meal without offering retry, empty page = %s', async empty => {
        const meals = empty ? { items: [], total: pageSize + 1 } : { items: [other], total: 1 };
        read.mockReturnValueOnce(of(nutritionSnapshotFixture([], { meals })));
        const { fixture, root } = render();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(read).toHaveBeenCalledOnce();
        expect(root.textContent).toContain('CLIENT_TASKS.UNAVAILABLE');
        expect(root.textContent).not.toContain('Breakfast');
        expect(root.querySelector('p + fd-ui-button')?.hasAttribute('hidden')).toBe(true);
    });

    it('restarts at the first page after a failed request and drops a withdrawn meal on relocalization', async () => {
        const snapshot = nutritionSnapshotFixture([lunch]);
        read.mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of(snapshot));
        const { fixture, root } = render();
        await fixture.whenStable();
        fixture.detectChanges();
        const retry = root.querySelector('p + fd-ui-button:not([hidden]) button');
        if (!(retry instanceof HTMLButtonElement)) {
            throw new Error('Missing retry button');
        }
        retry.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(read.mock.calls[1]).toEqual(read.mock.calls[0]);
        expect(root.textContent).toContain('Lunch');
        snapshot.meals.items.splice(0);
        TestBed.inject(TranslateService).use('ru');
        fixture.detectChanges();
        expect(root.textContent).toContain('CLIENT_TASKS.UNAVAILABLE');
        expect(root.querySelector('img')).toBeNull();
    });

    it('cancels an unfinished lookup when the dialog closes', () => {
        const pending = new Subject<DietologistDashboardSnapshot>();
        read.mockReturnValueOnce(pending);
        const { fixture } = render();
        expect(pending.observed).toBe(true);
        fixture.destroy();
        expect(pending.observed).toBe(false);
    });
});
