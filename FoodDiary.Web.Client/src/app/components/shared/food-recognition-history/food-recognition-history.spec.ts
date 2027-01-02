import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import { waitForAsyncTasksAsync } from '../../../../testing/async-testing';
import { AuthService } from '../../../services/auth.service';
import { AiFoodFacade } from '../../../shared/lib/ai-food.facade';
import type { FoodRecognitionJob } from '../../../shared/models/food-recognition.data';
import type { PageOf } from '../../../shared/models/page-of.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { publicImageUrl } from '../../../shared/models/semantics/image-location';
import { FoodRecognitionHistoryComponent } from './food-recognition-history';

const PAGE_SIZE = 20;
const EXPIRED_PAGE = 3;
const HISTORY_POLL_INTERVAL = 5000;
const TOTAL_ITEMS = 41;
const listRecognitions = vi.fn();
const deleteRecognition = vi.fn();
beforeEach(() => {
    listRecognitions.mockReset().mockReturnValue(of(pageOf([])));
    deleteRecognition.mockReset();
    TestBed.configureTestingModule({
        imports: [FoodRecognitionHistoryComponent],
        providers: [provideTranslateService(), { provide: AiFoodFacade, useValue: { listRecognitions, deleteRecognition } }],
    });
});
describe('recognition history recovery', () => {
    it.each([true, false])('keeps product-label and meal recognition histories separate: %s', productLabel => {
        const meal: FoodRecognitionJob = {
            id: entityId<'food-recognition'>('meal'),
            imageAssetId: entityId<'image-asset'>('image'),
            imageUrl: publicImageUrl('photo.jpg'),
            description: null,
            status: 'Succeeded',
            createdOnUtc: utcInstant('2026-09-24T00:00:00Z'),
            updatedOnUtc: utcInstant('2026-09-24T00:00:00Z'),
            vision: null,
            nutrition: null,
            errorCode: null,
            nutritionErrorCode: null,
        };
        const entries: FoodRecognitionJob[] = [meal, { ...meal, id: entityId<'food-recognition'>('label'), isProductLabel: true }];
        listRecognitions.mockReturnValue(of(pageOf(entries.filter(job => (job.isProductLabel ?? false) === productLabel))));
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        fixture.componentRef.setInput('productLabel', productLabel);
        fixture.componentInstance['load']();
        TestBed.tick();
        expect(listRecognitions).toHaveBeenCalledWith(1, PAGE_SIZE, productLabel);
        expect(fixture.componentInstance['jobs']().map(job => job.id)).toEqual([productLabel ? 'label' : 'meal']);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const list = requiredElement(host, '.history-list');
        expect(list.classList.contains('history-list--product-label')).toBe(productLabel);
        expect(requiredElement(list, '.history-list__status').textContent).toContain('AI_RECOGNITION.STATUS.Succeeded');
    });
    it('distinguishes a failed request from empty history and permits retry', () => {
        listRecognitions.mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of(pageOf([])));
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        const component = fixture.componentInstance;
        component['load']();
        TestBed.tick();
        expect(component['failed']()).toBe(true);
        expect(component['loading']()).toBe(false);
        component['load']();
        TestBed.tick();
        expect(component['failed']()).toBe(false);
        expect(component['loaded']()).toBe(true);
        expect(component['jobs']()).toEqual([]);
    });
    it('prevents duplicate history requests and unsubscribes on destruction', () => {
        const pending = new Subject<PageOf<FoodRecognitionJob>>();
        listRecognitions.mockReturnValue(pending);
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        fixture.componentInstance['load']();
        TestBed.tick();
        fixture.componentInstance['load']();
        TestBed.tick();
        expect(listRecognitions).toHaveBeenCalledTimes(1);
        fixture.destroy();
        expect(pending.observed).toBe(false);
    });
    it('does not request history while its parent is busy', () => {
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        fixture.componentRef.setInput('disabled', true);
        fixture.componentInstance['load']();
        TestBed.tick();
        expect(listRecognitions).not.toHaveBeenCalled();
    });
});

describe('recognition history deletion', () => {
    it('only removes a completed result after server success and keeps it on failure', () => {
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        const component = fixture.componentInstance;
        const job: FoodRecognitionJob = {
            id: entityId<'food-recognition'>('result'),
            status: 'Succeeded',
            imageAssetId: entityId<'image-asset'>('asset'),
            imageUrl: publicImageUrl('photo.jpg'),
            description: null,
            createdOnUtc: utcInstant('2026-09-25T00:00:00Z'),
            updatedOnUtc: utcInstant('2026-09-25T00:00:00Z'),
            vision: null,
            nutrition: null,
            errorCode: null,
            nutritionErrorCode: null,
        };
        component['jobs'].set([job]);
        deleteRecognition.mockReturnValueOnce(throwError(() => new Error('offline')));
        component['remove'](job);
        expect(component['jobs']()).toEqual([job]);
        expect(component['deleteFailed']()).toBe(true);
        const pending = new Subject<void>();
        deleteRecognition.mockReturnValue(pending);
        component['remove'](job);
        component['remove'](job);
        expect(deleteRecognition).toHaveBeenCalledTimes(2);
        expect(component['jobs']()).toEqual([job]);
        component['pageIndex'].set(1);
        component['totalItems'].set(PAGE_SIZE + 1);
        listRecognitions.mockReturnValue(of(pageOf([], 1, PAGE_SIZE)));
        pending.next();
        pending.complete();
        TestBed.tick();
        expect(listRecognitions).toHaveBeenLastCalledWith(1, PAGE_SIZE, false);
        expect(component['pageIndex']()).toBe(0);
        expect(component['totalItems']()).toBe(PAGE_SIZE);
        expect(component['jobs']()).toEqual([]);
        expect(component['deleted']()).toBe(true);
        expect(component['deleting']()).toEqual([]);
    });
    it.each(['Queued', 'Running'] as const)('does not delete active jobs: %s', status => {
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        const job: FoodRecognitionJob = {
            id: entityId<'food-recognition'>('active'),
            status,
            imageAssetId: entityId<'image-asset'>('asset'),
            imageUrl: publicImageUrl('photo.jpg'),
            description: null,
            createdOnUtc: utcInstant('2026-09-25T00:00:00Z'),
            updatedOnUtc: utcInstant('2026-09-25T00:00:00Z'),
            vision: null,
            nutrition: null,
            errorCode: null,
            nutritionErrorCode: null,
        };
        listRecognitions.mockReturnValueOnce(of(pageOf([{ ...job, isProductLabel: true }])));
        fixture.componentRef.setInput('productLabel', true);
        fixture.componentInstance['load']();
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('AI_RECOGNITION.UNKNOWN_PRODUCT');
        fixture.componentInstance['remove'](job);
        expect(deleteRecognition).not.toHaveBeenCalled();
    });
});

function pageOf(data: FoodRecognitionJob[], page = 1, totalItems = data.length): PageOf<FoodRecognitionJob> {
    return { data, page, limit: PAGE_SIZE, totalItems, totalPages: Math.ceil(totalItems / PAGE_SIZE) };
}

describe('recognition history pagination', () => {
    it('requests the selected page and emits the server total', () => {
        listRecognitions.mockReturnValue(of(pageOf([], 2, TOTAL_ITEMS)));
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        fixture.componentRef.setInput('productLabel', true);
        const count = vi.fn();
        fixture.componentInstance.countChanged.subscribe(count);
        fixture.componentInstance['load'](1);
        TestBed.tick();
        expect(listRecognitions).toHaveBeenCalledWith(2, PAGE_SIZE, true);
        expect(fixture.componentInstance['pageIndex']()).toBe(1);
        expect(fixture.componentInstance['totalItems']()).toBe(TOTAL_ITEMS);
        expect(count).toHaveBeenCalledWith(TOTAL_ITEMS);
    });
    it('keeps the current page and total after a failed page request', () => {
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        const component = fixture.componentInstance;
        component['totalItems'].set(TOTAL_ITEMS);
        listRecognitions.mockReturnValue(throwError(() => new Error('offline')));
        component['load'](1);
        TestBed.tick();
        expect(component['pageIndex']()).toBe(0);
        expect(component['totalItems']()).toBe(TOTAL_ITEMS);
        expect(component['failed']()).toBe(true);
    });
});

const historyJob: FoodRecognitionJob = {
    id: entityId<'food-recognition'>('history-result'),
    status: 'Succeeded',
    imageAssetId: entityId<'image-asset'>('asset'),
    imageUrl: publicImageUrl('/photo.jpg'),
    description: null,
    createdOnUtc: utcInstant('2026-09-25T00:00:00Z'),
    updatedOnUtc: utcInstant('2026-09-25T00:00:00Z'),
    vision: null,
    nutrition: null,
    errorCode: null,
    nutritionErrorCode: null,
};

describe('recognition statuses', () => {
    it('distinguishes queued, empty, partially calculated and ready meal photos and opens a partial result', async () => {
        const item = { nameEn: 'Egg', amount: 1, unit: 'pcs', confidence: 1 };
        const macros = { calories: 70, protein: 6, fat: 5, carbs: 1, alcohol: 0, fiber: 0 };
        const nutrition = { ...macros, items: [{ name: item.nameEn, amount: item.amount, unit: item.unit, ...macros }] };
        const partial = {
            ...historyJob,
            id: entityId<'food-recognition'>('partial'),
            vision: { items: [item] },
            nutritionErrorCode: 'Ai.CalculationFailed',
        };
        listRecognitions.mockReturnValue(
            of(
                pageOf([
                    { ...historyJob, status: 'Queued', description: 'Boiled egg' },
                    { ...historyJob, id: entityId<'food-recognition'>('empty'), vision: { items: [] } },
                    partial,
                    { ...historyJob, id: entityId<'food-recognition'>('ready'), vision: { items: [item] }, nutrition },
                ]),
            ),
        );
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        fixture.componentRef.setInput('screen', true);
        const selected = vi.fn();
        fixture.componentInstance.recognitionSelected.subscribe(selected);
        await renderHistoryAsync(fixture);
        const host = fixture.nativeElement as HTMLElement;
        expect(requiredElement(host, '.history-list__title').textContent).toContain('Boiled egg');
        expect(Array.from(host.querySelectorAll('.history-list__status'), badge => badge.textContent.trim())).toEqual([
            'AI_RECOGNITION.STATUS.Queued',
            'AI_RECOGNITION.STATUS.EmptyResult',
            'AI_RECOGNITION.STATUS.NutritionFailed',
            'AI_RECOGNITION.STATUS.Succeeded',
        ]);
        requiredElement(host, '.history-list__row:nth-child(3) .history-list__open').click();
        expect(selected).toHaveBeenCalledExactlyOnceWith(partial);
    });
});

describe('recent recognition history states', () => {
    it('loads inline history on demand and shows an inline message for an empty result', async () => {
        const pending = new Subject<PageOf<FoodRecognitionJob>>();
        listRecognitions.mockReturnValueOnce(pending).mockReturnValueOnce(of(pageOf([historyJob])));
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        await renderHistoryAsync(fixture);
        const host = fixture.nativeElement as HTMLElement;
        const showRecent = requiredElement(host, 'fd-ui-button:first-child button');
        const visibleStatus = 'p[role="status"]:not([hidden])';
        expect(showRecent.textContent).toContain('AI_RECOGNITION.SHOW_RECENT');
        expect(listRecognitions).not.toHaveBeenCalled();

        showRecent.click();
        await renderHistoryAsync(fixture);
        expect(listRecognitions).toHaveBeenCalledWith(1, PAGE_SIZE, false);
        expect(requiredElement(host, visibleStatus).textContent).toContain('AI_RECOGNITION.LOADING');

        pending.next(pageOf([]));
        pending.complete();
        await renderHistoryAsync(fixture);
        expect(requiredElement(host, visibleStatus).textContent.trim()).toBe('AI_RECOGNITION.EMPTY');
        expect(requiredElement(host, '.history-list__empty').style.display).toBe('none');

        showRecent.click();
        await renderHistoryAsync(fixture);
        expect(listRecognitions).toHaveBeenCalledTimes(2);
        expect(host.querySelector(visibleStatus)).toBeNull();
        expect(host.querySelectorAll('.history-list__row')).toHaveLength(1);
    });

    it('marks a failed job as failed and keeps it available to reopen', async () => {
        vi.useFakeTimers();
        try {
            const running: FoodRecognitionJob = { ...historyJob, status: 'Running' };
            const failed: FoodRecognitionJob = { ...historyJob, status: 'Failed', errorCode: 'Ai.RecognitionInterrupted' };
            listRecognitions.mockReturnValueOnce(of(pageOf([running]))).mockReturnValue(of(pageOf([failed])));
            const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
            fixture.componentRef.setInput('screen', true);
            const selected = vi.fn();
            fixture.componentInstance.recognitionSelected.subscribe(selected);
            await renderHistoryAsync(fixture);
            const host = fixture.nativeElement as HTMLElement;
            const deleteButton = '[aria-label="AI_RECOGNITION.DELETE"]';
            expect(requiredElement(host, 'fd-ui-status-badge').textContent).toContain('AI_RECOGNITION.STATUS.Running');
            expect(host.querySelector(deleteButton)).toBeNull();

            vi.advanceTimersByTime(HISTORY_POLL_INTERVAL);
            TestBed.tick();
            await renderHistoryAsync(fixture);
            const title = requiredElement(host, '.history-list__title');
            expect(title.textContent.trim()).toBe('AI_RECOGNITION.STATUS.Failed');
            expect(title.getAttribute('title')).toBe('AI_RECOGNITION.STATUS.Failed');
            expect(requiredElement(host, 'fd-ui-status-badge.fd-ui-status-badge--danger').textContent).toContain(
                'AI_RECOGNITION.STATUS.Failed',
            );
            expect(host.querySelector(deleteButton)).not.toBeNull();

            requiredElement(host, '.history-list__open').click();
            expect(selected).toHaveBeenCalledExactlyOnceWith(failed);
            vi.advanceTimersByTime(HISTORY_POLL_INTERVAL);
            TestBed.tick();
            expect(listRecognitions).toHaveBeenCalledTimes(2);
            fixture.destroy();
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('recognition history HTTP deletion', () => {
    it('keeps both results after a failed delete and refreshes only after the same result is deleted', async () => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                AiFoodFacade,
                { provide: AuthService, useValue: { getUserId: (): string => 'history-owner' } },
            ],
        });
        const url = `${environment.apiUrls.ai}/food/recognitions`;
        const http = TestBed.inject(HttpTestingController);
        const remaining = {
            ...historyJob,
            id: entityId<'food-recognition'>('remaining-result'),
            imageUrl: publicImageUrl('/remaining.jpg'),
        };
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        fixture.componentRef.setInput('screen', true);
        fixture.componentRef.setInput('productLabel', true);
        await renderHistoryAsync(fixture);
        const host = fixture.nativeElement as HTMLElement;
        const flushPage = (jobs: FoodRecognitionJob[]): void => {
            TestBed.tick();
            const request = http.expectOne(req => req.method === 'GET' && req.url === `${url}/page`);
            expect(request.request.params.get('isProductLabel')).toBe('true');
            request.flush(pageOf(jobs));
        };
        const remove = (): void => {
            requiredElement(host, '[aria-label="AI_RECOGNITION.DELETE"]').click();
            fixture.detectChanges();
        };
        const deletion = { method: 'DELETE', url: `${url}/${historyJob.id}` };

        flushPage([historyJob, remaining]);
        await renderHistoryAsync(fixture);
        expect(host.querySelector('.history-list__row img')?.getAttribute('src')).toBe(historyJob.imageUrl);
        remove();
        http.expectOne(deletion).flush(null, { status: 503, statusText: 'Service Unavailable' });
        await renderHistoryAsync(fixture);
        expect(requiredElement(host, '[role="alert"]').hidden).toBe(false);
        expect(host.querySelectorAll('.history-list__row')).toHaveLength(2);
        http.expectNone(request => request.method === 'GET' && request.url === `${url}/page`);

        remove();
        const retry = http.expectOne(deletion);
        expect(host.querySelectorAll('.history-list__row')).toHaveLength(2);
        retry.flush(null, { status: 204, statusText: 'No Content' });
        flushPage([remaining]);
        await renderHistoryAsync(fixture);
        expect(host.querySelectorAll('.history-list__row')).toHaveLength(1);
        expect(host.querySelector('.history-list__row img')?.getAttribute('src')).toBe(remaining.imageUrl);
        expect(requiredElement(host, '[role="alert"]').hidden).toBe(true);
        http.verify();
    });
});

describe('recognition history rendered interactions', () => {
    it('shows empty state only after loading and returns through the actual button', async () => {
        const pending = new Subject<PageOf<FoodRecognitionJob>>();
        listRecognitions.mockReturnValue(pending);
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        fixture.componentRef.setInput('screen', true);
        const back = vi.fn();
        fixture.componentInstance.backToRecognition.subscribe(back);
        await renderHistoryAsync(fixture);
        const host = fixture.nativeElement as HTMLElement;
        const empty = requiredElement(host, '.history-list__empty');
        expect(empty.style.display).toBe('none');
        pending.next(pageOf([]));
        pending.complete();
        await renderHistoryAsync(fixture);
        expect(empty.style.display).not.toBe('none');
        requiredElement(empty, 'button').click();
        expect(back).toHaveBeenCalledOnce();
    });
    it('keeps deletion separate from opening a result and renders empty state after the last deletion', async () => {
        listRecognitions.mockReturnValueOnce(of(pageOf([historyJob]))).mockReturnValue(of(pageOf([])));
        deleteRecognition.mockReturnValue(of(undefined));
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        fixture.componentRef.setInput('screen', true);
        const selected = vi.fn();
        fixture.componentInstance.recognitionSelected.subscribe(selected);
        await renderHistoryAsync(fixture);
        const host = fixture.nativeElement as HTMLElement;
        requiredElement(host, '.history-list__open').click();
        expect(selected).toHaveBeenCalledWith(historyJob);
        selected.mockClear();
        requiredElement(host, '[aria-label="AI_RECOGNITION.DELETE"]').click();
        await renderHistoryAsync(fixture);
        expect(selected).not.toHaveBeenCalled();
        expect(deleteRecognition).toHaveBeenCalledWith(historyJob.id);
        expect(host.querySelector('.history-list__row')).toBeNull();
        expect(requiredElement(host, '.history-list__empty').style.display).not.toBe('none');
        expect(fixture.componentInstance['totalItems']()).toBe(0);
    });
    it('refetches the last valid page when automatic cleanup removes the requested page', () => {
        listRecognitions
            .mockReturnValueOnce(of(pageOf([], EXPIRED_PAGE, PAGE_SIZE + 1)))
            .mockReturnValueOnce(of(pageOf([historyJob], 2, PAGE_SIZE + 1)));
        const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
        fixture.componentRef.setInput('productLabel', true);
        fixture.componentInstance['load'](2);
        TestBed.tick();
        expect(listRecognitions.mock.calls).toEqual([
            [EXPIRED_PAGE, PAGE_SIZE, true],
            [2, PAGE_SIZE, true],
        ]);
        expect(fixture.componentInstance['pageIndex']()).toBe(1);
        expect(fixture.componentInstance['jobs']()).toEqual([historyJob]);
    });
    it('polls the current page until completion and stops on destruction', () => {
        vi.useFakeTimers();
        try {
            listRecognitions
                .mockReturnValueOnce(of(pageOf([{ ...historyJob, status: 'Running' }], 2, PAGE_SIZE + 1)))
                .mockReturnValue(of(pageOf([historyJob], 2, PAGE_SIZE + 1)));
            const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
            fixture.componentInstance['load'](1);
            TestBed.tick();
            vi.advanceTimersByTime(HISTORY_POLL_INTERVAL);
            TestBed.tick();
            expect(listRecognitions).toHaveBeenLastCalledWith(2, PAGE_SIZE, false);
            expect(listRecognitions).toHaveBeenCalledTimes(2);
            vi.advanceTimersByTime(HISTORY_POLL_INTERVAL);
            TestBed.tick();
            expect(listRecognitions).toHaveBeenCalledTimes(2);
            fixture.destroy();
            vi.advanceTimersByTime(HISTORY_POLL_INTERVAL);
            TestBed.tick();
            expect(listRecognitions).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });
});

it('blocks pagination and duplicate mutations while deletion is pending, then permits retry after failure', async () => {
    listRecognitions.mockReturnValue(of(pageOf([historyJob], 1, PAGE_SIZE + 1)));
    const pending = new Subject<void>();
    deleteRecognition.mockReturnValue(pending);
    const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
    fixture.componentRef.setInput('screen', true);
    await renderHistoryAsync(fixture);
    const host = fixture.nativeElement as HTMLElement;
    requiredElement(host, '[aria-label="AI_RECOGNITION.DELETE"]').click();
    await renderHistoryAsync(fixture);
    expect(requiredElement(host, 'fd-ui-pagination').parentElement?.hasAttribute('inert')).toBe(true);
    fixture.componentInstance['load'](1);
    TestBed.tick();
    fixture.componentInstance['remove'](historyJob);
    expect(listRecognitions).toHaveBeenCalledTimes(1);
    expect(deleteRecognition).toHaveBeenCalledTimes(1);
    pending.error(new Error('offline'));
    await renderHistoryAsync(fixture);
    expect(requiredElement(host, '[role="alert"]').hidden).toBe(false);
    expect(host.querySelectorAll('.history-list__row')).toHaveLength(1);
    expect(requiredElement(host, 'fd-ui-pagination').parentElement?.hasAttribute('inert')).toBe(false);
});

it('renders a retry instead of an empty history when loading fails', async () => {
    listRecognitions.mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of(pageOf([])));
    const fixture = TestBed.createComponent(FoodRecognitionHistoryComponent);
    fixture.componentRef.setInput('screen', true);
    await renderHistoryAsync(fixture);
    const host = fixture.nativeElement as HTMLElement;
    expect(requiredElement(host, '.history-list__empty').style.display).toBe('none');
    const retry = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button =>
        button.textContent.includes('AI_RECOGNITION.RETRY'),
    );
    if (retry === undefined) {
        throw new Error('Retry button missing');
    }
    retry.click();
    await renderHistoryAsync(fixture);
    expect(requiredElement(host, '.history-list__empty').style.display).not.toBe('none');
});

async function renderHistoryAsync(fixture: ComponentFixture<FoodRecognitionHistoryComponent>): Promise<void> {
    fixture.detectChanges();
    TestBed.tick();
    await waitForAsyncTasksAsync();
    fixture.detectChanges();
}

function requiredElement(host: Element, selector: string): HTMLElement {
    const element = host.querySelector<HTMLElement>(selector);
    if (element === null) {
        throw new Error(`Missing element: ${selector}`);
    }
    return element;
}
