import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { BrowserPerformanceService } from '../../../../shared/platform/browser-performance.service';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { MealService } from '../../api/meal.service';
import { MealRepeatDayUndoService } from './meal-repeat-day-undo.service';

const receipt = { count: 2, undoToken: 'earlier', undoDeadlineMs: 29_000 };
describe('MealRepeatDayUndoService', () => {
    const undoRepeatedDay = vi.fn<MealService['undoRepeatedDay']>();
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-04T12:00:00Z'));
        undoRepeatedDay.mockReset().mockReturnValue(of(receipt.count));
        TestBed.configureTestingModule({ providers: [provideTranslateTesting(), { provide: MealService, useValue: { undoRepeatedDay } }] });
    });
    afterEach(() => {
        vi.useRealTimers();
    });
    it('binds identical toast messages to their own receipts and invalidates nutrition on undo', () => {
        const service = TestBed.inject(MealRepeatDayUndoService);
        const toasts = TestBed.inject(FdUiToastService);
        const invalidation = TestBed.inject(NutritionDataInvalidationService);
        service.offer(receipt);
        const first = toasts.toasts()[0];
        if (first === undefined) {
            throw new Error('Missing repeat confirmation');
        }
        service.offer({ ...receipt, undoToken: 'later' });
        expect(toasts.toasts()).toHaveLength(2);
        toasts.triggerAction(first.id);
        expect(undoRepeatedDay).toHaveBeenCalledExactlyOnceWith('earlier');
        const twoSavesAndOneUndo = 3;
        expect(invalidation.mealsVersion()).toBe(twoSavesAndOneUndo);
    });
    it.each(['2026-12-04T11:59:00Z', '2026-12-04T12:01:00Z'])('dismisses a paused toast on time with a skewed wall clock at %s', time => {
        vi.setSystemTime(new Date(time));
        const dismiss = vi.fn();
        const paused = new FdUiToastRef(dismiss);
        vi.spyOn(TestBed.inject(FdUiToastService), 'success').mockReturnValueOnce(paused);
        TestBed.inject(MealRepeatDayUndoService).offer(receipt);
        const transitMs = 1000;
        vi.advanceTimersByTime(receipt.undoDeadlineMs - transitMs - 1);
        expect(dismiss).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(dismiss).toHaveBeenCalledOnce();
        expect(undoRepeatedDay).not.toHaveBeenCalled();
    });
    it.each([
        { status: 409, message: 'UNDO_CHANGED' },
        { status: 503, message: 'UNDO_FAILED' },
    ])('reports $message without claiming success on HTTP $status', ({ status, message }) => {
        const service = TestBed.inject(MealRepeatDayUndoService);
        const toasts = TestBed.inject(FdUiToastService);
        undoRepeatedDay.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status })));
        service.offer(receipt);
        const first = toasts.toasts()[0];
        if (first === undefined) {
            throw new Error('Missing repeat confirmation');
        }
        toasts.triggerAction(first.id);
        expect(toasts.toasts().some(toast => toast.message.includes(message))).toBe(true);
        expect(toasts.toasts().some(toast => toast.message.includes('UNDONE'))).toBe(false);
    });
    it('never presents an undo action for already expired responses', () => {
        vi.advanceTimersByTime(receipt.undoDeadlineMs);
        TestBed.inject(MealRepeatDayUndoService).offer(receipt);
        const toasts = TestBed.inject(FdUiToastService).toasts();
        expect(toasts).toHaveLength(1);
        expect(toasts[0]?.action).toBeUndefined();
    });
    it('does not send a stale undo when a tab resumes before delayed timers run', () => {
        const ref = new FdUiToastRef(vi.fn());
        vi.spyOn(TestBed.inject(FdUiToastService), 'success').mockReturnValueOnce(ref);
        TestBed.inject(MealRepeatDayUndoService).offer(receipt);
        vi.spyOn(TestBed.inject(BrowserPerformanceService), 'now').mockReturnValueOnce(receipt.undoDeadlineMs);
        ref.notifyAction();
        expect(undoRepeatedDay).not.toHaveBeenCalled();
    });
});
