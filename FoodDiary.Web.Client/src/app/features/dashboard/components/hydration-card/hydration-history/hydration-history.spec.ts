import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { DashboardHydrationHistory } from '../../../../../shared/models/dashboard.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { HydrationHistoryComponent } from './hydration-history';

const PORTION = 250;
const TOTAL = 1250;
const GOAL = 2000;
const PAGE_SIZE = 3;
const LIMIT = 10;
const TIMESTAMP = utcInstant('2026-10-28T20:15:00Z');

function historyFixture(count = TOTAL / PORTION, hasMore = false): DashboardHydrationHistory {
    return {
        entries: Array.from({ length: count }, (_, index) => ({
            id: entityId<'hydration-entry'>(`water-${index}`),
            timestampUtc: TIMESTAMP,
            amountMl: PORTION,
        })),
        hasMore,
    };
}

async function setupAsync(
    history: DashboardHydrationHistory | null = historyFixture(),
    canDelete = true,
): Promise<{
    fixture: ComponentFixture<HydrationHistoryComponent>;
    host: HTMLElement;
    button: (selector: string, index?: number) => HTMLButtonElement;
}> {
    await TestBed.configureTestingModule({
        imports: [HydrationHistoryComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(HydrationHistoryComponent);
    fixture.componentRef.setInput('history', history);
    fixture.componentRef.setInput('total', TOTAL);
    fixture.componentRef.setInput('goal', GOAL);
    fixture.componentRef.setInput('canDelete', canDelete);
    fixture.componentRef.setInput('isLoading', false);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const button = (selector: string, index = 0): HTMLButtonElement =>
        requiredItem(host.querySelectorAll<HTMLButtonElement>(`.hydration-history__${selector} button`), index);
    return { fixture, host, button };
}

describe('HydrationHistoryComponent selected day', () => {
    it('numbers the newest entries as the last page and counts down towards earlier entries', async () => {
        const { fixture, host, button } = await setupAsync(historyFixture(2 * PAGE_SIZE + 1));
        const translations = TestBed.inject(TranslateService);
        translations.setTranslation('ru', { HYDRATION_CARD: { HISTORY_PAGE: '{{page}} из {{pages}}' } });
        await firstValueFrom(translations.use('ru'));
        fixture.detectChanges();
        const label = (): string | undefined => host.querySelector('.hydration-history__pager [aria-live]')?.textContent.trim();
        expect(label()).toBe('3 из 3');
        expect(button('pager', 1).disabled).toBe(true);
        button('pager').click();
        fixture.detectChanges();
        expect(label()).toBe('2 из 3');
        button('pager').click();
        fixture.detectChanges();
        expect(label()).toBe('1 из 3');
        expect(button('pager').disabled).toBe(true);
        expect(host.querySelectorAll('time')).toHaveLength(1);
        button('pager', 1).click();
        fixture.detectChanges();
        expect(label()).toBe('2 из 3');
        button('pager', 1).click();
        fixture.detectChanges();
        expect(label()).toBe('3 из 3');
    });

    it('focuses the back control, keeps the complete total and paginates the latest timed entries', async () => {
        const { fixture, host, button } = await setupAsync(historyFixture(LIMIT, true));
        await fixture.whenStable();
        expect(host.ownerDocument.activeElement).toBe(button('nav'));
        expect(host.querySelector('h3')?.textContent).toContain('HYDRATION_CARD.HISTORY_TODAY');
        const headerButtons = host.querySelectorAll<HTMLButtonElement>('.hydration-history__header button');
        expect(Array.from(headerButtons)).toEqual([button('pager'), button('pager', 1), button('goal'), button('nav')]);
        expect(host.querySelector('.hydration-history__total')?.textContent).toContain('1,250');
        expect(host.querySelector('.hydration-history__total .hydration-history__hint')?.textContent).toContain(
            'HYDRATION_CARD.HISTORY_RECENT',
        );
        expect(host.querySelectorAll('time')).toHaveLength(PAGE_SIZE);
        const timestamp = requiredItem(host.querySelectorAll('time'), 0);
        const local = new Date(TIMESTAMP);
        expect(timestamp.getAttribute('datetime')).toBe(TIMESTAMP);
        expect(timestamp.textContent).toBe(`${String(local.getHours()).padStart(2, '0')}:${String(local.getMinutes()).padStart(2, '0')}`);
        expect(button('pager', 1).disabled).toBe(true);
        for (let offset = PAGE_SIZE; offset < LIMIT; offset += PAGE_SIZE) {
            button('pager').click();
            fixture.detectChanges();
        }
        expect(host.querySelectorAll('time')).toHaveLength(1);
        expect(button('pager').disabled).toBe(true);
        expect(button('pager', 1).disabled).toBe(false);
        button('pager', 1).click();
        fixture.detectChanges();
        expect(host.querySelectorAll('time')).toHaveLength(PAGE_SIZE);
    });

    it('offers goal editing without deletion on historical dates', async () => {
        const { fixture, host, button } = await setupAsync(historyFixture(1), false);
        const goal = vi.fn();
        fixture.componentInstance.goalAction.subscribe(goal);
        expect(host.querySelector('h3')?.textContent).toContain('HYDRATION_CARD.DETAILS_TITLE');
        expect(host.querySelector('.hydration-history__action')).toBeNull();
        expect(host.querySelector('.hydration-history__amount')?.textContent).toContain('+250');
        expect(host.textContent).not.toContain('HYDRATION_CARD.HISTORY_RECENT');
        expect(button('goal').getAttribute('aria-label')).toBe('HYDRATION_CARD.EDIT_GOAL');
        button('goal').click();
        expect(goal).toHaveBeenCalledOnce();
    });

    it.each([null, historyFixture(0)])('handles missing goals and empty history', async history => {
        const { fixture, host } = await setupAsync(history);
        fixture.componentRef.setInput('goal', null);
        fixture.detectChanges();
        expect(host.textContent).toContain('HYDRATION_CARD.HISTORY_EMPTY');
        expect(host.textContent).not.toContain('HYDRATION_CARD.OF_GOAL');
        expect(host.querySelector('.hydration-history__action')).toBeNull();
        expect(host.querySelector('.hydration-history__pager--hidden')).not.toBeNull();
    });
});

describe('HydrationHistoryComponent immediate deletion', () => {
    it('emits the visible id immediately and keeps the row, goal and back controls available for undo', async () => {
        const history = historyFixture();
        const first = requiredItem(history.entries, 0);
        const { fixture, host, button } = await setupAsync(history);
        const action = vi.fn();
        const dismiss = vi.fn();
        fixture.componentInstance.historyAction.subscribe(action);
        fixture.componentInstance.dismiss.subscribe(dismiss);
        const row = requiredItem(host.querySelectorAll('.hydration-history__entry'), 0);
        expect(button('action').classList.contains('fd-ui-button--danger')).toBe(true);
        expect(button('action').getAttribute('aria-label')).toBe('HYDRATION_CARD.HISTORY_REMOVE');
        button('action').click();
        expect(action).toHaveBeenCalledExactlyOnceWith({ type: 'delete', id: first.id });
        expect(dismiss).not.toHaveBeenCalled();

        fixture.componentRef.setInput('history', { ...history, entries: [{ ...first, removed: true }, ...history.entries.slice(1)] });
        fixture.componentRef.setInput('total', TOTAL - PORTION);
        fixture.detectChanges();
        expect(host.querySelector('.hydration-history__total')?.textContent).toContain('1,000');
        expect(host.querySelectorAll('.hydration-history__entry')).toHaveLength(PAGE_SIZE);
        expect(host.querySelector('.hydration-history__entry--removed')).toBe(row);
        expect(row.querySelector('time')?.getAttribute('datetime')).toBe(TIMESTAMP);
        expect(row.querySelector('.hydration-history__amount')?.textContent).toContain('+250');
        expect(button('action').classList.contains('fd-ui-button--danger')).toBe(false);
        expect(button('action').textContent).toContain('HYDRATION_CARD.HISTORY_RESTORE');
        expect(button('nav').getAttribute('aria-label')).toBe('HYDRATION_CARD.HISTORY_BACK');
        expect(button('goal').disabled).toBe(false);
        expect(host.querySelector('.hydration-history__save')).toBeNull();
        button('action').click();
        expect(action).toHaveBeenLastCalledWith({ type: 'restore', id: first.id });
        expect(dismiss).not.toHaveBeenCalled();
        button('nav').click();
        expect(dismiss).toHaveBeenCalledOnce();
        expect(action).toHaveBeenCalledTimes(2);
    });

    it('keeps the current offset as history refreshes and clamps it when the oldest page disappears', async () => {
        const history = historyFixture(PAGE_SIZE + 1, true);
        const { fixture, host, button } = await setupAsync(history);
        const oldest = requiredItem(history.entries, PAGE_SIZE);
        const action = vi.fn();
        fixture.componentInstance.historyAction.subscribe(action);
        button('pager').click();
        fixture.detectChanges();
        button('action').click();
        expect(action).toHaveBeenCalledExactlyOnceWith({ type: 'delete', id: oldest.id });
        const remaining = history.entries.slice(0, PAGE_SIZE);
        fixture.componentRef.setInput('history', { ...history, entries: [...remaining, { ...oldest, removed: true }] });
        fixture.detectChanges();
        expect(button('action').textContent).toContain('HYDRATION_CARD.HISTORY_RESTORE');
        expect(fixture.componentInstance['recentCount']()).toBe(PAGE_SIZE);
        expect(host.querySelectorAll('time')).toHaveLength(1);

        fixture.componentRef.setInput('history', { ...history, entries: remaining });
        fixture.detectChanges();
        expect(host.querySelectorAll('time')).toHaveLength(PAGE_SIZE);
        expect(host.querySelector('.hydration-history__pager--hidden')).toBeInstanceOf(HTMLElement);
        fixture.componentRef.setInput('history', history);
        fixture.detectChanges();
        expect(button('pager', 1).disabled).toBe(true);
    });

    it('ignores actions on other pages, read-only days and pending updates while allowing dismissal', async () => {
        const { fixture, host, button } = await setupAsync();
        const component = fixture.componentInstance;
        const action = vi.fn();
        component.historyAction.subscribe(action);
        const current = entityId<'hydration-entry'>('water-0');
        component['toggleRemoval'](entityId<'hydration-entry'>('water-4'));
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        expect(button('action').disabled).toBe(true);
        expect(button('goal').disabled).toBe(true);
        expect(button('nav').disabled).toBe(false);
        component['toggleRemoval'](current);
        fixture.componentRef.setInput('isLoading', false);
        fixture.componentRef.setInput('canDelete', false);
        fixture.detectChanges();
        expect(host.querySelector('.hydration-history__action')).toBeNull();
        component['toggleRemoval'](current);
        expect(action).not.toHaveBeenCalled();
    });
});
