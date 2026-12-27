import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { CycleLogDay, CycleResponse } from '../../../../shared/models/cycle.data';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { CYCLE_CHECK_IN_ACTIONS, type CycleCheckInActions } from '../../../cycle-tracking/contracts/cycle-check-in-actions';
import { CycleQuickCheckComponent } from './cycle-quick-check';

const date = calendarDate('2026-12-31');
const cycle: CycleResponse = {
    id: entityId<'cycle-profile'>('profile'),
    userId: entityId<'user'>('current'),
    mode: 0,
    goal: 0,
    reproductiveState: 0,
    hideFromDashboard: false,
    confidence: 1,
    trackingStartDate: calendarDate('2026-05-01'),
    averageCycleLength: 28,
    averagePeriodLength: 5,
    lutealLength: 14,
    isRegular: true,
    isOnboardingComplete: true,
    showFertilityEstimates: false,
    discreetNotifications: true,
    bleedingEntries: [],
    symptoms: [],
    factors: [],
    fertilitySignals: [],
    dayNotes: [
        { date: calendarDate('2026-12-30'), notes: 'Yesterday' },
        { date: calendarDate('2026-12-31T00:00:00Z'), notes: 'Evening walk' },
    ],
};

function createEditor(): {
    fixture: ComponentFixture<CycleQuickCheckComponent>;
    host: HTMLElement;
    saved: Mock;
    dismissed: Mock;
    escape: () => void;
    confirmPeriodStart: Mock<CycleCheckInActions['confirmPeriodStart']>;
    upsertDay: Mock<CycleCheckInActions['upsertDay']>;
    note: HTMLTextAreaElement;
    typeNote: (value: string) => void;
    submit: HTMLButtonElement;
    start: HTMLButtonElement;
    chip: HTMLButtonElement;
} {
    const day: CycleLogDay = { cycleProfileId: cycle.id, date, bleedingEntries: [], symptoms: [] };
    const confirmPeriodStart = vi.fn<CycleCheckInActions['confirmPeriodStart']>().mockReturnValue(of(cycle));
    const upsertDay = vi.fn<CycleCheckInActions['upsertDay']>().mockReturnValue(of(day));
    TestBed.configureTestingModule({
        imports: [CycleQuickCheckComponent],
        providers: [provideTranslateTesting(), { provide: CYCLE_CHECK_IN_ACTIONS, useValue: { confirmPeriodStart, upsertDay } }],
    });
    const fixture = TestBed.createComponent(CycleQuickCheckComponent);
    const host = fixture.nativeElement as HTMLElement;
    const saved = vi.fn();
    const dismissed = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    fixture.componentInstance.dismissPanel.subscribe(dismissed);
    fixture.componentRef.setInput('cycle', cycle);
    fixture.componentRef.setInput('date', date);
    fixture.componentRef.setInput('dateLabel', '31 December');
    fixture.componentRef.setInput('canConfirm', true);
    fixture.detectChanges();
    const note = requiredItem(host.querySelectorAll('textarea'), 0);
    const typeNote = (value: string): void => {
        note.value = value;
        note.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
    };
    const submit = requiredItem(host.querySelectorAll<HTMLButtonElement>('button[type="submit"]'), 0);
    const start = requiredItem(host.querySelectorAll<HTMLButtonElement>('fd-ui-button button[aria-pressed]'), 0);
    const chip = requiredItem(host.querySelectorAll<HTMLButtonElement>('fd-ui-chip-select button'), 0);
    const escape = (): void => {
        host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    };
    return { fixture, host, saved, dismissed, escape, confirmPeriodStart, upsertDay, note, typeNote, submit, start, chip };
}

describe('CycleQuickCheckComponent', () => {
    it('toggles a translated preset in the editable note without writing symptoms or touching other fields', async () => {
        const { fixture, confirmPeriodStart, upsertDay, note, submit, start, chip, saved } = createEditor();
        const translations = TestBed.inject(TranslateService);
        translations.setTranslation('ru', { CYCLE_CARD: { CALM: 'Спокойно' } });
        await firstValueFrom(translations.use('ru'));
        fixture.detectChanges();
        expect(note.value).toBe('Evening walk');
        expect(submit.disabled).toBe(true);
        chip.click();
        fixture.detectChanges();
        expect(note.value).toBe('Evening walk · Спокойно');
        expect(start.disabled).toBe(true);
        chip.click();
        fixture.detectChanges();
        expect(note.value).toBe('Evening walk');
        expect(start.disabled).toBe(false);
        chip.click();
        fixture.detectChanges();
        submit.click();
        expect(upsertDay).toHaveBeenCalledExactlyOnceWith(cycle.id, { date, symptoms: [], notes: 'Evening walk · Спокойно' });
        expect(confirmPeriodStart).not.toHaveBeenCalled();
        expect(saved).toHaveBeenCalledOnce();
    });

    it('requires explicit confirmation and keeps the day write separate while a start is pending', () => {
        const { fixture, confirmPeriodStart, upsertDay, note, submit, start, saved, escape, dismissed } = createEditor();
        const request = new Subject<CycleResponse>();
        confirmPeriodStart.mockReturnValueOnce(request);
        start.click();
        fixture.detectChanges();
        expect(submit.textContent).toContain('CYCLE_CARD.CONFIRM');
        expect(note.disabled).toBe(true);
        expect(confirmPeriodStart).not.toHaveBeenCalled();
        submit.click();
        submit.click();
        escape();
        expect(confirmPeriodStart).toHaveBeenCalledExactlyOnceWith(cycle.id, date);
        expect(upsertDay).not.toHaveBeenCalled();
        expect(dismissed).not.toHaveBeenCalled();
        expect(saved).not.toHaveBeenCalled();
        request.next(cycle);
        request.complete();
        expect(saved).toHaveBeenCalledOnce();
    });

    it('clears only the day note when the text is removed and keeps a failed attempt available for retry', () => {
        const { fixture, host, typeNote, submit, upsertDay, saved } = createEditor();
        upsertDay.mockReturnValueOnce(throwError(() => new Error('Offline')));
        typeNote('');
        submit.click();
        fixture.detectChanges();
        expect(host.textContent).toContain('CYCLE_CARD.SAVE_FAILED');
        expect(upsertDay).toHaveBeenCalledExactlyOnceWith(cycle.id, { date, symptoms: [], clearNotes: true });
        expect(saved).not.toHaveBeenCalled();
        submit.click();
        expect(saved).toHaveBeenCalledOnce();
    });

    it('keeps local text on refresh and refuses a write over a newer same-day note', () => {
        const { fixture, host, typeNote, note, submit, upsertDay, start, escape, dismissed } = createEditor();
        typeNote('My draft');
        fixture.componentRef.setInput('cycle', { ...cycle });
        fixture.detectChanges();
        expect(note.value).toBe('My draft');
        expect(submit.disabled).toBe(false);
        fixture.componentRef.setInput('cycle', { ...cycle, dayNotes: [{ date, notes: 'Changed elsewhere' }] });
        fixture.detectChanges();
        expect(note.value).toBe('My draft');
        expect(host.textContent).toContain('CYCLE_CARD.NOTE_CHANGED');
        expect(submit.disabled).toBe(true);
        expect(start.disabled).toBe(true);
        submit.click();
        expect(upsertDay).not.toHaveBeenCalled();
        escape();
        expect(dismissed).toHaveBeenCalledOnce();
    });
});

describe('Cycle draft boundaries', () => {
    it('does not add another preset when the draft is full, but allows removal of an existing one', () => {
        const { fixture, chip, note, typeNote } = createEditor();
        typeNote('');
        chip.click();
        fixture.detectChanges();
        expect(note.value).toBe('CYCLE_CARD.CALM');
        const maxLength = 1024;
        const text = 'x'.repeat(maxLength - note.value.length - ' · '.length);
        typeNote(`${note.value} · ${text}`);
        fixture.componentInstance['choose'](['CYCLE_CARD.CALM', 'CYCLE_CARD.TIRED']);
        fixture.detectChanges();
        expect(note.value).toHaveLength(maxLength);
        chip.click();
        fixture.detectChanges();
        expect(note.value).toBe(text);
    });
    it('respects withdrawn confirmation access and ignores a late response after the date changes', () => {
        const { fixture, submit, confirmPeriodStart, saved } = createEditor();
        fixture.componentRef.setInput('canConfirm', false);
        fixture.detectChanges();
        fixture.componentInstance['toggleStart']();
        fixture.detectChanges();
        expect(submit.disabled).toBe(true);
        fixture.componentRef.setInput('canConfirm', true);
        fixture.detectChanges();
        const request = new Subject<CycleResponse>();
        confirmPeriodStart.mockReturnValueOnce(request);
        fixture.componentInstance['toggleStart']();
        fixture.detectChanges();
        submit.click();
        expect(confirmPeriodStart).toHaveBeenCalledOnce();
        fixture.componentRef.setInput('date', calendarDate('2027-01-01'));
        fixture.detectChanges();
        request.next(cycle);
        request.complete();
        expect(saved).not.toHaveBeenCalled();
    });
});
