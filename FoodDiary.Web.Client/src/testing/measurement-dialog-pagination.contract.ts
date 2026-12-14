import type { Provider, Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { type Observable, Subject } from 'rxjs';
import { expect, it, type Mock, vi } from 'vitest';

import type { CalendarDate } from '../app/shared/models/semantics/date-value';
import type { GoalHistoryPage } from '../app/shared/models/user.data';
import { requiredItem } from './required-item';
import { provideTranslateTesting } from './translate-testing.module';

type PageRequest<T> = (cursor?: string) => Subject<T>;

type DialogFixture<T> = {
    fixture: ComponentFixture<unknown>;
    root: HTMLElement;
    request: Mock<PageRequest<T>>;
    pages: Array<Subject<T>>;
    close: Mock;
};

function openDialog<T>(
    dialog: Type<unknown>,
    facade: Type<unknown>,
    bindings: (request: PageRequest<T>) => object,
    providers: Provider[] = [],
): DialogFixture<T> {
    const pages: Array<Subject<T>> = [];
    const request = vi.fn<PageRequest<T>>(() => {
        const page = new Subject<T>();
        pages.push(page);
        return page;
    });
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [dialog],
        providers: [
            provideTranslateTesting(),
            ...providers,
            { provide: facade, useValue: bindings(request) },
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    });
    const fixture = TestBed.createComponent(dialog);
    fixture.detectChanges();
    TestBed.tick();
    const root: unknown = fixture.nativeElement;
    if (!(root instanceof HTMLElement)) {
        throw new Error('Expected an HTML dialog host');
    }
    return { fixture, root, request, pages, close };
}

async function respondAsync<T>(fixture: ComponentFixture<unknown>, page: Subject<T>, response: T): Promise<void> {
    page.next(response);
    page.complete();
    await fixture.whenStable();
    fixture.detectChanges();
}

function clickPagingButton(root: HTMLElement, label: string): void {
    const button = Array.from(root.querySelectorAll('button')).find(item => item.textContent.includes(label));
    if (button === undefined) {
        throw new Error(`Expected paging button ${label}`);
    }
    expect(button.disabled).toBe(false);
    button.click();
    TestBed.tick();
}

export function registerGoalPaginationTests<Goal>(options: {
    dialog: Type<unknown>;
    facade: Type<{ getGoalHistoryPage: (cursor?: string) => Observable<GoalHistoryPage<Goal>> }>;
    signals: () => object;
    closed: Goal;
    older: Goal;
    activeLabel: string;
}): void {
    const setup = (): DialogFixture<GoalHistoryPage<Goal>> =>
        openDialog<GoalHistoryPage<Goal>>(options.dialog, options.facade, request => ({
            ...options.signals(),
            getGoalHistoryPage: request,
        }));

    it('pins the active goal and appends requested pages through the rendered button', async () => {
        const { fixture, root, request, pages } = setup();
        expect(request).toHaveBeenCalledExactlyOnceWith(undefined);
        expect(root.querySelectorAll('article')).toHaveLength(1);
        expect(root.querySelector('article')?.textContent).toContain(options.activeLabel);
        await respondAsync(fixture, requiredItem(pages, 0), { items: [options.closed], nextCursor: 'second' });
        expect(root.querySelectorAll('article')).toHaveLength(2);
        clickPagingButton(root, 'GOAL_HISTORY_PAGING.MORE');
        expect(request.mock.calls).toEqual([[undefined], ['second']]);
        await respondAsync(fixture, requiredItem(pages, 1), { items: [options.older], nextCursor: null });
        const totalRows = 3;
        expect(root.querySelectorAll('article')).toHaveLength(totalRows);
        expect(root.querySelector('article')?.textContent).toContain(options.activeLabel);
        expect(root.querySelector('fd-ui-button')).toBeNull();
    });

    it('announces a fetch error and lets the user retry without losing the active goal', async () => {
        const { fixture, root, request, pages } = setup();
        requiredItem(pages, 0).error(new Error('offline'));
        await fixture.whenStable();
        fixture.detectChanges();
        expect(root.querySelector('[role="alert"]')?.textContent).toContain('GOAL_HISTORY_PAGING.ERROR');
        expect(root.querySelector('article')?.textContent).toContain(options.activeLabel);
        clickPagingButton(root, 'GOAL_HISTORY_PAGING.RETRY');
        expect(request.mock.calls).toEqual([[undefined], [undefined]]);
        await respondAsync(fixture, requiredItem(pages, 1), { items: [], nextCursor: null });
        expect(root.querySelector('[role="alert"]')).toBeNull();
        expect(root.querySelectorAll('article')).toHaveLength(1);
        expect(root.querySelector('article')?.textContent).toContain(options.activeLabel);
        expect(root.textContent).not.toContain('GOAL_HISTORY_PAGING.EMPTY');
    });
}

export function registerEntryPaginationTests<Entry>(options: {
    dialog: Type<unknown>;
    facade: Type<{ getEntryHistoryPage: (dateTo?: CalendarDate) => Observable<Entry[]> }>;
    providers?: Provider[];
    title: string;
    entries: () => Entry[];
    nextDate: string;
    changeSelector: string;
    editLabel: string;
    unit: string;
}): void {
    const setup = (): DialogFixture<Entry[]> =>
        openDialog<Entry[]>(options.dialog, options.facade, request => ({ getEntryHistoryPage: request }), options.providers);

    it(options.title, async () => {
        const { fixture, root, request, pages, close } = setup();
        const entries = options.entries();
        const pageSize = 20;
        expect(request).toHaveBeenCalledExactlyOnceWith(undefined);
        await respondAsync(fixture, requiredItem(pages, 0), entries);
        const firstChanges = root.querySelectorAll(options.changeSelector);
        expect(firstChanges).toHaveLength(pageSize);
        expect(
            firstChanges
                .item(pageSize - 1)
                .textContent.trim()
                .replaceAll(/\s+/gu, ' '),
        ).toBe(`−1 ${options.unit}`);
        clickPagingButton(root, 'MEASUREMENT_HISTORY_PAGING.MORE');
        expect(request.mock.calls).toEqual([[undefined], [options.nextDate]]);
        const oldest = requiredItem(entries, pageSize);
        await respondAsync(fixture, requiredItem(pages, 1), [oldest]);
        const changes = root.querySelectorAll(options.changeSelector);
        expect(changes).toHaveLength(pageSize + 1);
        expect(changes.item(pageSize).textContent.trim()).toBe('—');
        expect(root.textContent).not.toContain('MEASUREMENT_HISTORY_PAGING.MORE');
        root.querySelectorAll<HTMLButtonElement>(`button[aria-label="${options.editLabel}"]`).item(pageSize).click();
        expect(close).toHaveBeenCalledExactlyOnceWith({ action: 'edit', entry: oldest });
    });

    it('renders retry rather than empty on failure, and cancels pending work when closed', async () => {
        const { fixture, root, request, pages } = setup();
        requiredItem(pages, 0).error(new Error('offline'));
        await fixture.whenStable();
        fixture.detectChanges();
        expect(root.querySelector('[role="alert"]')?.textContent).toContain('MEASUREMENT_HISTORY_PAGING.ERROR');
        expect(root.textContent).not.toContain('MEASUREMENT_HISTORY_PAGING.EMPTY');
        clickPagingButton(root, 'MEASUREMENT_HISTORY_PAGING.RETRY');
        expect(request.mock.calls).toEqual([[undefined], [undefined]]);
        expect(requiredItem(pages, 1).observed).toBe(true);
        fixture.destroy();
        expect(requiredItem(pages, 1).observed).toBe(false);
    });
}
