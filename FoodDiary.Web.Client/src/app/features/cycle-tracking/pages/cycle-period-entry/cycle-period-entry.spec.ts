import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { firstValueFrom, Subject } from 'rxjs';
import { assert, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MENSTRUAL_EPISODE_STATUS_CONFIRMED, type MenstrualEpisode } from '../../../../shared/models/cycle.data';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { CycleEpisodeFacade } from '../../lib/cycle-episode.facade';
import { CycleTrackingFacade } from '../../lib/cycle-tracking.facade';
import { type CyclePeriodAction, CyclePeriodEntryComponent } from './cycle-period-entry';

const profileId = entityId<'cycle-profile'>('period-profile');
const date = '2026-12-24';
const episode: MenstrualEpisode = {
    id: entityId<'menstrual-episode'>('period'),
    cycleProfileId: profileId,
    startDate: calendarDate('2026-12-21'),
    endDate: null,
    status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
    excludedFromPredictions: false,
};

function render(
    action: CyclePeriodAction,
    editing = false,
): {
    fixture: ComponentFixture<CyclePeriodEntryComponent>;
    host: HTMLElement;
    cancel: HTMLButtonElement;
    confirm: HTMLButtonElement;
    close: HTMLButtonElement;
    record: ReturnType<typeof vi.fn<CycleEpisodeFacade['recordPeriodBoundaryAsync']>>;
    saved: ReturnType<typeof vi.fn>;
    cancelled: ReturnType<typeof vi.fn>;
    detectChanges: () => void;
} {
    const record = vi.fn<CycleEpisodeFacade['recordPeriodBoundaryAsync']>();
    TestBed.configureTestingModule({
        imports: [CyclePeriodEntryComponent],
        providers: [
            provideTranslateTesting(),
            { provide: CycleEpisodeFacade, useValue: { recordPeriodBoundaryAsync: record } },
            {
                provide: CycleTrackingFacade,
                useValue: { editingEpisodeId: signal(editing ? episode.id : null), isProfileMutationPending: signal(false) },
            },
        ],
    });
    const fixture = TestBed.createComponent(CyclePeriodEntryComponent);
    const host = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('action', action);
    fixture.componentRef.setInput('today', new Date('2026-12-26T00:00:00'));
    fixture.componentRef.setInput('cycle', { id: profileId, menstrualEpisodes: action.episode === null ? [] : [action.episode] });
    const saved = vi.fn();
    const cancelled = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    fixture.componentInstance.cancelled.subscribe(cancelled);
    fixture.detectChanges();

    const footer = host.querySelector('fd-ui-dialog-shell .fd-ui-dialog__footer .fd-ui-actions--end');
    assert.instanceOf(footer, HTMLElement);
    const cancel = footer.querySelector('button.fd-ui-button--secondary.fd-ui-button--outline');
    const confirm = footer.querySelector('button.fd-ui-button--appearance-brand-action');
    const close = host.querySelector('.fd-ui-dialog__close-button');
    assert.instanceOf(cancel, HTMLButtonElement);
    assert.instanceOf(confirm, HTMLButtonElement);
    assert.instanceOf(close, HTMLButtonElement);
    return {
        fixture,
        host,
        cancel,
        confirm,
        close,
        record,
        saved,
        cancelled,
        detectChanges: (): void => {
            fixture.detectChanges();
        },
    };
}

describe('Cycle period dialog', () => {
    it('keeps cancel available while a start date is missing', () => {
        const { host, cancel, confirm, record, cancelled } = render({ profileId, date: null, episode: null });
        expect(host.querySelector('h2')?.textContent).toContain('CYCLE_JOURNAL.START');
        expect(host.querySelector('.fd-ui-dialog__body fd-ui-date-input')).toBeInstanceOf(HTMLElement);
        expect(cancel.textContent).toContain('COMMON.CANCEL');
        expect(confirm.textContent).toContain('CYCLE_JOURNAL.CONFIRM');
        expect(confirm.disabled).toBe(true);
        cancel.click();
        expect(cancelled).toHaveBeenCalledOnce();
        expect(record).not.toHaveBeenCalled();
    });

    it('locks both dismissal controls and the footer while saving the last day, then allows retry', async () => {
        const { host, cancel, confirm, close, record, saved, cancelled, detectChanges } = render({ profileId, date, episode });
        expect(host.querySelector('h2')?.textContent).toContain('CYCLE_JOURNAL.END');
        const pending = new Subject<boolean>();
        record.mockReturnValueOnce(firstValueFrom(pending)).mockResolvedValueOnce(true);
        confirm.click();
        cancel.click();
        detectChanges();
        expect(close.disabled).toBe(true);
        expect(cancel.disabled).toBe(true);
        expect(confirm.disabled).toBe(true);
        confirm.click();
        expect(record).toHaveBeenCalledExactlyOnceWith(profileId, date, episode);
        expect(cancelled).not.toHaveBeenCalled();

        pending.next(false);
        await vi.waitFor(() => {
            detectChanges();
            expect(host.querySelector('.fd-ui-dialog__footer [role="alert"]')?.textContent).toContain('CYCLE_TRACKING.EPISODE_SAVE_FAILED');
        });
        expect(close.disabled).toBe(false);
        expect(cancel.disabled).toBe(false);
        expect(confirm.disabled).toBe(false);
        confirm.click();
        await vi.waitFor(() => {
            expect(saved).toHaveBeenCalledExactlyOnceWith(date);
        });
        expect(record).toHaveBeenCalledTimes(2);
    });
});

describe('period entry guards', () => {
    it('blocks a second editor for the same episode', () => {
        const { fixture, confirm } = render({ profileId, date, episode }, true);
        expect(fixture.componentInstance['error']()).toBe('CYCLE_JOURNAL.EDIT_IN_PROGRESS');
        expect(confirm.disabled).toBe(true);
    });
    it('also rejects a direct submission for a future date', async () => {
        const { fixture, record } = render({ profileId, date, episode: null });
        fixture.componentInstance['date'].set('2026-12-31');
        await fixture.componentInstance['saveAsync']();
        expect(fixture.componentInstance['error']()).toBe('CYCLE_JOURNAL.INVALID_DATE');
        expect(record).not.toHaveBeenCalled();
    });
    it('normalizes a picked date and ignores completion after switching actions', async () => {
        const { fixture, record, saved } = render({ profileId, date, episode: null });
        fixture.componentRef.setInput('cycle', { id: profileId });
        fixture.componentInstance['date'].set(new Date('2026-12-23T00:00:00'));
        record.mockResolvedValueOnce(true);
        const save = fixture.componentInstance['saveAsync']();
        expect(record).toHaveBeenCalledWith(profileId, '2026-12-23', null);
        fixture.componentRef.setInput('action', { profileId, date, episode });
        await save;
        expect(saved).not.toHaveBeenCalled();
    });
});
