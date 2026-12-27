import { HttpErrorResponse } from '@angular/common/http';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { HOURS_PER_DAY } from '../../../../../shared/lib/time.constants';
import type { FastingSession } from '../../../../../shared/models/fasting.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { FASTING_CHECK_IN_ACTIONS, type FastingCheckInActions } from '../../../../fasting/contracts/fasting-check-in-actions';
import { FastingQuickCheckComponent } from './fasting-quick-check';

const session: FastingSession = {
    id: entityId<'fasting-session'>('original'),
    startedAtUtc: utcInstant('2026-04-12T00:00:00Z'),
    endedAtUtc: null,
    initialPlannedDurationHours: HOURS_PER_DAY,
    addedDurationHours: 0,
    durationRevision: 0,
    plannedDurationHours: HOURS_PER_DAY,
    protocol: 'Fast24',
    planType: 'Extended',
    occurrenceKind: 'FastingWindow',
    cyclicFastDays: null,
    cyclicEatDays: null,
    cyclicEatDayFastHours: null,
    cyclicEatDayEatingWindowHours: null,
    cyclicPhaseDayNumber: null,
    cyclicPhaseDayTotal: null,
    isCompleted: false,
    status: 'Active',
    notes: null,
    checkInAtUtc: utcInstant('2026-04-12T01:00:00Z'),
    hungerLevel: 3,
    energyLevel: 4,
    moodLevel: 5,
    symptoms: ['good'],
    checkInNotes: 'Earlier check-in',
    checkIns: [
        {
            id: 'earlier',
            checkedInAtUtc: '2026-04-12T01:00:00Z',
            hungerLevel: 3,
            energyLevel: 4,
            moodLevel: 5,
            symptoms: ['good'],
            notes: 'Earlier check-in',
        },
    ],
};

const METRIC_COUNT = 3;
const ratings = { hungerLevel: 5, energyLevel: 2, moodLevel: 4 };

function createPanel(): {
    fixture: ComponentFixture<FastingQuickCheckComponent>;
    host: HTMLElement;
    save: Mock<FastingCheckInActions['save']>;
    toast: { success: Mock; error: Mock };
    close: Mock;
    refresh: Mock;
    button: (index: number) => HTMLButtonElement;
    rate: (row: number, level: number) => void;
    completeDraft: () => void;
} {
    const save = vi.fn<FastingCheckInActions['save']>().mockReturnValue(of(session));
    const toast = { success: vi.fn(), error: vi.fn() };
    const close = vi.fn();
    const refresh = vi.fn();
    TestBed.configureTestingModule({
        imports: [FastingQuickCheckComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FdUiToastService, useValue: toast },
            { provide: FASTING_CHECK_IN_ACTIONS, useValue: { save } },
        ],
    });
    const fixture = TestBed.createComponent(FastingQuickCheckComponent);
    const host = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('session', session);
    fixture.componentInstance.closePanel.subscribe(close);
    fixture.componentInstance.refresh.subscribe(refresh);
    fixture.detectChanges();

    const button = (index: number): HTMLButtonElement =>
        requiredItem(host.querySelectorAll<HTMLButtonElement>('fd-ui-button button'), index);
    const hunger = 0;
    const energy = 1;
    const mood = 2;
    const rate = (row: number, level: number): void => {
        const group = requiredItem(host.querySelectorAll('[role="radiogroup"]'), row);
        requiredItem(group.querySelectorAll<HTMLButtonElement>('[role="radio"]'), level - 1).click();
        fixture.detectChanges();
    };
    function completeDraft(): void {
        rate(hunger, ratings.hungerLevel);
        rate(energy, ratings.energyLevel);
        rate(mood, ratings.moodLevel);
    }
    return { fixture, host, save, toast, close, refresh, button, rate, completeDraft };
}

describe('FastingQuickCheckComponent', () => {
    it('starts a fresh draft and localizes both ends of the hunger scale while open', async () => {
        const { fixture, host, button, rate } = createPanel();
        expect(host.querySelectorAll('[role="radiogroup"]')).toHaveLength(METRIC_COUNT);
        expect(host.querySelectorAll('[role="radio"][aria-checked=true]')).toHaveLength(0);
        expect(button(1).disabled).toBe(true);
        const translations = TestBed.inject(TranslateService);
        translations.setTranslation('en', { FASTING: { CHECK_IN: { HUNGER_LEVEL_1: 'Not hungry', HUNGER_LEVEL_5: 'Very hungry' } } });
        translations.setTranslation('ru', { FASTING: { CHECK_IN: { HUNGER_LEVEL_5: 'Очень сильный голод' } } });
        await firstValueFrom(translations.use('en'));
        fixture.detectChanges();
        expect(host.textContent).toContain('1 — Not hungry');
        rate(0, ratings.hungerLevel);
        expect(host.textContent).toContain('Very hungry');
        await firstValueFrom(translations.use('ru'));
        fixture.detectChanges();
        expect(host.textContent).toContain('Очень сильный голод');
        expect(host.querySelector('[aria-checked=true]')?.getAttribute('aria-label')).toBe('5 — Очень сильный голод');
        expect(button(1).disabled).toBe(true);
    });

    it('saves the three selected ratings exactly once and closes after the server responds', () => {
        const { fixture, host, save, toast, close, refresh, button, completeDraft } = createPanel();
        const pending = new Subject<FastingSession>();
        save.mockReturnValueOnce(pending);
        completeDraft();
        button(1).click();
        button(1).click();
        fixture.detectChanges();
        host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(button(0).disabled).toBe(true);
        fixture.componentInstance['select']('HUNGER', 1);
        expect(fixture.componentInstance['ratings']()).toEqual(ratings);
        expect(close).not.toHaveBeenCalled();
        expect(refresh).not.toHaveBeenCalled();
        expect(save).toHaveBeenCalledExactlyOnceWith(ratings, session.id, session.checkIns.length);

        pending.next(session);
        pending.complete();
        expect(close).toHaveBeenCalledOnce();
        expect(refresh).toHaveBeenCalledOnce();
        expect(toast.success).toHaveBeenCalledExactlyOnceWith('FASTING.CHECK_IN.SAVED_TOAST');
    });

    it('dismisses on Escape without saving or reloading', () => {
        const { host, save, close, refresh } = createPanel();
        host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(close).toHaveBeenCalledOnce();
        expect(save).not.toHaveBeenCalled();
        expect(refresh).not.toHaveBeenCalled();
    });
});

describe('Fasting quick check recovery', () => {
    it.each([{ id: entityId<'fasting-session'>('changed') }, { checkIns: [] }, { endedAtUtc: utcInstant('2026-04-12T02:00:00Z') }])(
        'refuses a draft when the original session changes (%j)',
        change => {
            const { fixture, save, toast, close, refresh, button, completeDraft } = createPanel();
            completeDraft();
            fixture.componentRef.setInput('session', { ...session, ...change });
            fixture.detectChanges();
            button(1).click();
            expect(save).not.toHaveBeenCalled();
            expect(close).toHaveBeenCalledOnce();
            expect(refresh).toHaveBeenCalledOnce();
            expect(toast.error).toHaveBeenCalledExactlyOnceWith('FASTING.SESSION_CHANGED');
        },
    );

    it.each([new HttpErrorResponse({ status: HTTP_STATUS.Conflict }), { error: { error: 'Fasting.NoActiveSession' } }])(
        'reloads on a server-side conflict without retrying (%j)',
        error => {
            const { save, toast, close, refresh, button, completeDraft } = createPanel();
            save.mockReturnValueOnce(throwError(() => error));
            completeDraft();
            button(1).click();
            expect(save).toHaveBeenCalledOnce();
            expect(close).toHaveBeenCalledOnce();
            expect(refresh).toHaveBeenCalledOnce();
            expect(toast.error).toHaveBeenCalledExactlyOnceWith('FASTING.SESSION_CHANGED');
        },
    );

    it('retains the draft after a transient error and allows a deliberate retry', () => {
        const { fixture, host, save, close, refresh, button, completeDraft } = createPanel();
        save.mockReturnValueOnce(throwError(() => new Error('offline')));
        completeDraft();
        button(1).click();
        fixture.detectChanges();
        expect(host.textContent).toContain('DASHBOARD.FASTING_CARD.CHECK_IN_ERROR');
        expect(host.querySelectorAll('[aria-checked=true]')).toHaveLength(METRIC_COUNT);
        expect(close).not.toHaveBeenCalled();
        expect(refresh).not.toHaveBeenCalled();
        button(1).click();
        expect(save).toHaveBeenCalledTimes(2);
        expect(close).toHaveBeenCalledOnce();
    });
});

it('does not submit to a replacement session when the host changes just before the submit event', () => {
    const { fixture, save, toast, close, refresh, button, completeDraft } = createPanel();
    completeDraft();
    fixture.componentRef.setInput('session', { ...session, id: entityId<'fasting-session'>('replacement') });
    button(1).click();
    fixture.detectChanges();
    expect(save).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('FASTING.SESSION_CHANGED');
    expect(refresh).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
});
