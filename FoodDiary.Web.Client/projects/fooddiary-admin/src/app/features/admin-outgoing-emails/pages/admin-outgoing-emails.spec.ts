import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, firstValueFrom, of, Subject, take, tap } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../../src/testing/translate-testing.module';
import { environment } from '../../../../environments/environment';
import { ADMIN_DEVELOPMENT_SCREENS, type AdminDevelopmentScreen } from '../../../shared/development/admin-development-screen';
import { adminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { AdminOutgoingEmailsFacade } from '../lib/admin-outgoing-emails.facade';
import type { OutgoingEmail, OutgoingEmailPage } from '../models/outgoing-email';
import { AdminOutgoingEmailsComponent } from './admin-outgoing-emails';

describe('AdminOutgoingEmailsComponent', () => {
    it('keeps the current page visible while refreshing its delivery statuses after returning to the tab', async () => {
        const visibility = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
        const refresh = new Subject<OutgoingEmailPage>();
        const getPage = vi
            .fn<AdminOutgoingEmailsFacade['getPage']>()
            .mockReturnValueOnce(of({ items: [{ ...MAIL, status: 'pending' }], totalItems: OUTBOX_TOTAL }))
            .mockReturnValueOnce(refresh);

        try {
            const url = `${OUTBOX}?page=2&recipient=${RECIPIENT}`;
            const { harness, element, router } = await setupOutboxAsync(url, getPage);
            visibility.mockReturnValue(true);
            document.dispatchEvent(new Event('visibilitychange'));
            visibility.mockReturnValue(false);
            document.dispatchEvent(new Event('visibilitychange'));

            await vi.waitFor(() => {
                harness.detectChanges();
                expect(refresh.observed).toBe(true);
            });
            expect(element.textContent).toContain('ADMIN_OUTGOING.STATUSES.pending');
            refresh.next({ items: [MAIL], totalItems: OUTBOX_TOTAL });
            await renderOutboxAsync(harness);
            expect(element.textContent).toContain('ADMIN_OUTGOING.STATUSES.sent');
            expect(getPage).toHaveBeenLastCalledWith(2, '', '', expect.objectContaining({ recipient: RECIPIENT }));
            expect(router.url).toBe(url);
        } finally {
            visibility.mockRestore();
        }
    });

    it('keeps the last delivery statuses if a background refresh fails', async () => {
        const visibility = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        const refresh = new Subject<OutgoingEmailPage>();
        const getPage = vi
            .fn<AdminOutgoingEmailsFacade['getPage']>()
            .mockReturnValueOnce(of({ items: [MAIL], totalItems: 1 }))
            .mockReturnValueOnce(refresh);
        try {
            const { harness, element } = await setupOutboxAsync(OUTBOX, getPage);
            visibility.mockReturnValue(false);
            document.dispatchEvent(new Event('visibilitychange'));
            await vi.waitFor(() => {
                harness.detectChanges();
                expect(refresh.observed).toBe(true);
            });
            refresh.error(new Error('Unavailable'));
            await renderOutboxAsync(harness);
            expect(element.textContent).toContain('ADMIN_OUTGOING.STATUSES.sent');
            expect(element.querySelector('[role="alert"]')).toBeNull();
        } finally {
            visibility.mockRestore();
        }
    });

    it('shows a failed request and recovers to the empty state after refresh', async () => {
        const first = new Subject<OutgoingEmailPage>();
        const retry = new Subject<OutgoingEmailPage>();
        const getPage = vi.fn<AdminOutgoingEmailsFacade['getPage']>().mockReturnValueOnce(first).mockReturnValueOnce(retry);
        const { harness, element } = await setupOutboxAsync(OUTBOX, getPage, { waitForResult: false });
        const { fixture } = harness;
        expect(element.querySelector('[role="status"]')).not.toBeNull();
        first.error(new Error('Unavailable'));
        await fixture.whenStable();
        fixture.detectChanges();
        expect(element.querySelector('[role="alert"]')).not.toBeNull();
        const refresh = element.querySelector<HTMLButtonElement>('fd-ui-button button');
        expect(refresh).not.toBeNull();
        refresh?.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(retry.observed).toBe(true);
        });
        retry.next({ items: [], totalItems: 0 });
        await fixture.whenStable();
        fixture.detectChanges();
        expect(element.querySelector('[role="alert"]')).toBeNull();
        expect(element.textContent).toContain('ADMIN_OUTGOING.EMPTY');
        expect(getPage).toHaveBeenLastCalledWith(1, '', '', { recipient: '', id: '', correlationId: '' });
        fixture.destroy();
    });
});

const OUTBOX = '/outgoing-emails';
const OUTBOX_TOTAL = 51;
const REQUESTED_PAGE = 4;
const LAST_PAGE = 2;
const RECIPIENT = 'customer@example.test';
const MAIL: OutgoingEmail = {
    id: adminId<'outgoing-email'>('mail-1'),
    status: 'sent',
    purpose: 'legacy-purpose',
    fromAddress: 'feedback@example.test',
    to: [RECIPIENT],
    subject: 'Your request was received',
    createdAtUtc: adminUtcInstant('2026-10-06T00:00:00Z'),
    sentAtUtc: null,
    attemptCount: 1,
    maxAttempts: 1,
    correlationId: 'request-1',
    textBody: 'Thanks for writing.',
    contentHidden: false,
    replyTo: null,
    inReplyTo: null,
};

async function setupOutboxAsync(
    url: string,
    getPage: Mock<AdminOutgoingEmailsFacade['getPage']>,
    { attach, waitForResult = true }: { attach?: (screen: AdminDevelopmentScreen) => () => void; waitForResult?: boolean } = {},
): Promise<{ harness: RouterTestingHarness; element: HTMLElement; router: Router }> {
    await TestBed.configureTestingModule({
        providers: [
            provideRouter(
                [{ path: 'outgoing-emails', component: AdminOutgoingEmailsComponent }],
                withComponentInputBinding({ unmatchedInputBehavior: 'undefinedIfStale' }),
            ),
            ...provideTranslateTesting(),
            { provide: AdminOutgoingEmailsFacade, useValue: { getPage } },
            { provide: ADMIN_DEVELOPMENT_SCREENS, useValue: attach === undefined ? null : { attach } },
        ],
    }).compileComponents();
    const harness = await RouterTestingHarness.create(url);
    if (waitForResult) {
        await renderOutboxAsync(harness);
    } else {
        harness.detectChanges();
    }
    const element = harness.routeNativeElement;
    if (element === null) {
        throw new Error('Expected the outgoing mail route');
    }
    return { harness, element, router: TestBed.inject(Router) };
}

async function renderOutboxAsync(harness: RouterTestingHarness): Promise<void> {
    await harness.fixture.whenStable();
    harness.detectChanges();
}

function requireOutboxButton(element: HTMLElement, name: string): HTMLButtonElement {
    const button = [...element.querySelectorAll('button')].find(candidate => candidate.textContent.trim() === name);
    if (button === undefined) {
        throw new Error(`Expected the ${name} button`);
    }
    return button;
}

it('keeps the requested page when a final detail click follows a return to the list', async () => {
    TestBed.configureTestingModule({
        providers: [
            provideRouter(
                [{ path: 'outgoing-emails', component: AdminOutgoingEmailsComponent }],
                withComponentInputBinding({ unmatchedInputBehavior: 'undefinedIfStale' }),
            ),
            provideTranslateTesting(),
            provideHttpClient(),
            provideHttpClientTesting(),
        ],
    });
    const harness = await RouterTestingHarness.create(`${OUTBOX}?status=sent&id=${MAIL.id}`);
    const router = TestBed.inject(Router);
    const requests = TestBed.inject(HttpTestingController);
    const api = `${environment.apiUrls.auth.replace(/\/auth$/, '')}/admin/outgoing-emails`;
    const request = requests.expectOne(candidate => candidate.url === api && candidate.params.get('id') === MAIL.id);
    request.flush({ items: [MAIL], totalItems: 1 });
    await renderOutboxAsync(harness);
    const element = harness.routeNativeElement;
    if (element === null) {
        throw new Error('Expected the outgoing email reader.');
    }
    const close = requireOutboxButton(element, 'ADMIN_OUTGOING.CLOSE');
    const list = `${OUTBOX}?status=sent&page=${LAST_PAGE}`;
    const clickBeforeRender = vi.fn<(connected: boolean) => void>();
    router.events
        .pipe(
            filter(event => event instanceof NavigationEnd && event.urlAfterRedirects === list),
            take(1),
        )
        .subscribe(() => {
            clickBeforeRender(close.isConnected);
            close.click();
        });
    await router.navigateByUrl(list);
    expect(clickBeforeRender).toHaveBeenCalledExactlyOnceWith(true);
    harness.detectChanges();
    const listRequest = requests.expectOne(candidate => candidate.url === api && !candidate.params.has('id'));
    expect(listRequest.request.params.get('page')).toBe(String(LAST_PAGE));
    listRequest.flush({ items: [MAIL], totalItems: OUTBOX_TOTAL });
    await renderOutboxAsync(harness);

    expect(router.url).toBe(list);
    expect(element.querySelector('fd-outgoing-email-details')).toBeNull();
    expect(element.querySelector('tbody')?.textContent).toContain(RECIPIENT);
    requests.verify();
});

it('uses the first repeated URL values and clears the message and filters when they are removed', async () => {
    const getPage = vi.fn<AdminOutgoingEmailsFacade['getPage']>().mockReturnValue(of({ items: [MAIL], totalItems: 1 }));
    const { element, harness } = await setupOutboxAsync(
        `${OUTBOX}?id=${MAIL.id}&id=ignored&recipient=${RECIPIENT}&recipient=ignored&correlationId=request-1&status=sent`,
        getPage,
    );

    expect(getPage).toHaveBeenCalledExactlyOnceWith(1, '', 'sent', {
        recipient: RECIPIENT,
        id: MAIL.id,
        correlationId: 'request-1',
    });
    expect(element.querySelector('fd-outgoing-email-details .mail-body')?.textContent).toBe(MAIL.textBody);

    await harness.navigateByUrl(OUTBOX);
    await renderOutboxAsync(harness);

    expect(getPage).toHaveBeenLastCalledWith(1, '', '', { recipient: '', id: '', correlationId: '' });
    expect(element.querySelector('fd-outgoing-email-details')).toBeNull();
});

it('keeps the new outgoing mail filters and page when a previous result arrives during navigation', async () => {
    const pending = new Subject<OutgoingEmailPage>();
    const getPage = vi
        .fn<AdminOutgoingEmailsFacade['getPage']>()
        .mockReturnValueOnce(pending)
        .mockReturnValue(of({ items: [MAIL], totalItems: OUTBOX_TOTAL }));
    const { harness, router } = await setupOutboxAsync(`${OUTBOX}?page=2&recipient=previous@example.test`, getPage, {
        waitForResult: false,
    });
    const restored = `${OUTBOX}?recipient=${RECIPIENT}`;
    const pendingAtNavigation = vi.fn<(observed: boolean) => void>();
    router.events
        .pipe(
            filter(event => event instanceof NavigationEnd && event.urlAfterRedirects === restored),
            take(1),
        )
        .subscribe(() => {
            pendingAtNavigation(pending.observed);
            pending.next({ items: [], totalItems: OUTBOX_TOTAL });
            pending.complete();
        });

    await router.navigateByUrl(restored);
    await renderOutboxAsync(harness);

    expect(pendingAtNavigation).toHaveBeenCalledExactlyOnceWith(true);
    expect(router.url).toBe(restored);
    expect(getPage).toHaveBeenLastCalledWith(1, '', '', expect.objectContaining({ recipient: RECIPIENT }));
});

it.each([
    { page: 1, id: MAIL.id },
    { page: LAST_PAGE, id: '' },
])('retries outgoing page $page and message "$id" without applying recipient edits', async ({ page, id }) => {
    const first = new Subject<OutgoingEmailPage>();
    const getPage = vi
        .fn<AdminOutgoingEmailsFacade['getPage']>()
        .mockReturnValueOnce(first)
        .mockReturnValue(of({ items: [MAIL], totalItems: OUTBOX_TOTAL }));
    const messageParam = id.length === 0 ? '' : `&id=${id}`;
    const url = `${OUTBOX}?page=${page}${messageParam}&recipient=${RECIPIENT}&correlationId=request-1&status=sent`;
    const { harness, element, router } = await setupOutboxAsync(url, getPage, { waitForResult: false });
    first.error(new Error('Unavailable'));
    await renderOutboxAsync(harness);
    const recipient = element.querySelector<HTMLInputElement>('input[aria-label="ADMIN_OUTGOING.RECIPIENT"]');
    if (recipient === null) {
        throw new Error('Expected the recipient filter');
    }
    recipient.value = 'draft@example.test';
    recipient.dispatchEvent(new Event('input', { bubbles: true }));
    harness.detectChanges();
    requireOutboxButton(element, 'ADMIN_COMMON.RETRY').click();
    await renderOutboxAsync(harness);

    const expected = [page, '', 'sent', { recipient: RECIPIENT, id, correlationId: 'request-1' }];
    expect(getPage.mock.calls).toEqual([expected, expected]);
    expect(router.url).toBe(url);
    expect(recipient.value).toBe('draft@example.test');
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(element.querySelector('tbody')?.textContent).toContain(RECIPIENT);
    expect(element.querySelector('fd-outgoing-email-details') !== null).toBe(id.length > 0);
});

describe('outgoing mail route state', () => {
    it('skips an invalid period and preserves the corrected UTC bounds when recovering an out-of-range page', async () => {
        const getPage = vi
            .fn<AdminOutgoingEmailsFacade['getPage']>()
            .mockImplementation(page => of({ items: page === LAST_PAGE ? [MAIL] : [], totalItems: OUTBOX_TOTAL }));
        const { element, harness, router } = await setupOutboxAsync(`${OUTBOX}?period=custom&from=2026-10-07&to=2026-10-06`, getPage);
        expect(getPage).not.toHaveBeenCalled();
        expect(element.textContent).toContain('ADMIN_COMMON.INVALID_PERIOD');
        expect(element.textContent).not.toContain('ADMIN_OUTGOING.EMPTY');
        expect(element.querySelector('fd-ui-pagination')).toBeNull();

        await harness.navigateByUrl(
            `${OUTBOX}?page=${REQUESTED_PAGE}&period=custom&from=2026-10-06&to=2026-10-06&recipient=${RECIPIENT}&status=sent`,
        );
        await renderOutboxAsync(harness);

        const filters = {
            recipient: RECIPIENT,
            fromUtc: '2026-10-06T00:00:00Z',
            toUtc: '2026-10-07T00:00:00.000Z',
            id: '',
            correlationId: '',
        };
        expect(getPage).toHaveBeenNthCalledWith(1, REQUESTED_PAGE, '', 'sent', filters);
        expect(getPage).toHaveBeenNthCalledWith(2, LAST_PAGE, '', 'sent', filters);
        expect(router.parseUrl(router.url).queryParamMap.get('page')).toBe(String(LAST_PAGE));
        expect(element.querySelector('tbody')?.textContent).toContain('ADMIN_OUTGOING.PURPOSES.other');
    });

    it('paginates, opens a message by its permalink and closes it without dropping list filters', async () => {
        const getPage = vi.fn<AdminOutgoingEmailsFacade['getPage']>().mockImplementation((_page, _purpose, _status, filters) =>
            of({
                items: [{ ...MAIL, purpose: 'password_reset' }],
                totalItems: filters?.['id'] === MAIL.id ? 1 : OUTBOX_TOTAL,
                statusCounts: { sent: OUTBOX_TOTAL },
            }),
        );
        const { element, harness, router } = await setupOutboxAsync(`${OUTBOX}?status=sent&recipient=${RECIPIENT}`, getPage);
        requireOutboxButton(element, '2').click();
        await renderOutboxAsync(harness);
        expect(getPage).toHaveBeenLastCalledWith(LAST_PAGE, '', 'sent', expect.objectContaining({ recipient: RECIPIENT }));
        expect(element.querySelector('tbody')?.textContent).toContain('ADMIN_OUTGOING.PURPOSES.password_reset');

        const link = element.querySelector<HTMLAnchorElement>('tbody a');
        expect(link).not.toBeNull();
        link?.click();
        await renderOutboxAsync(harness);
        expect(getPage).toHaveBeenLastCalledWith(1, '', 'sent', expect.objectContaining({ id: MAIL.id, recipient: RECIPIENT }));
        expect(element.querySelector('fd-outgoing-email-details .mail-body')?.textContent).toBe(MAIL.textBody);

        requireOutboxButton(element, 'ADMIN_OUTGOING.CLOSE').click();
        await renderOutboxAsync(harness);
        const params = router.parseUrl(router.url).queryParamMap;
        expect(params.has('id')).toBe(false);
        expect(params.get('recipient')).toBe(RECIPIENT);
        expect(params.get('status')).toBe('sent');
        expect(element.querySelector('fd-outgoing-email-details')).toBeNull();
    });

    it('keeps the empty state when a message permalink has no matching record', async () => {
        const getPage = vi.fn<AdminOutgoingEmailsFacade['getPage']>().mockReturnValue(of({ items: [], totalItems: 0 }));
        const { element } = await setupOutboxAsync(`${OUTBOX}?id=missing`, getPage);
        expect(element.querySelector('fd-outgoing-email-details')).toBeNull();
        expect(element.textContent).toContain('ADMIN_OUTGOING.EMPTY');
        expect(getPage).toHaveBeenCalledWith(1, '', '', expect.objectContaining({ id: 'missing' }));
    });
});

it('filters sign-in codes under their own purpose and keeps content hidden in details', async () => {
    const purpose = 'email_login_code';
    const receipt = { ...MAIL, purpose, contentHidden: true };
    const getPage = vi.fn<AdminOutgoingEmailsFacade['getPage']>().mockReturnValue(of({ items: [receipt], totalItems: 1 }));
    const { element, harness } = await setupOutboxAsync(`${OUTBOX}?purpose=${purpose}`, getPage);

    expect(getPage).toHaveBeenCalledWith(1, purpose, '', expect.anything());
    expect(element.querySelector('tbody')?.textContent).toContain('ADMIN_OUTGOING.PURPOSES.email_login_code');
    element.querySelector<HTMLAnchorElement>('tbody a')?.click();
    await renderOutboxAsync(harness);
    const details = element.querySelector('fd-outgoing-email-details');
    expect(details?.textContent).toContain('ADMIN_OUTGOING.HIDDEN');
    expect(details?.textContent).not.toContain(MAIL.subject);
    expect(details?.querySelector('.mail-body')).toBeNull();
});

describe('outgoing mail applied filters', () => {
    it('publishes an empty loading and failure state and ignores a retry from the superseded URL', async () => {
        const attach = vi.fn<(screen: AdminDevelopmentScreen) => () => void>().mockReturnValue(vi.fn());
        const initial = new Subject<OutgoingEmailPage>();
        const getPage = vi
            .fn<AdminOutgoingEmailsFacade['getPage']>()
            .mockReturnValueOnce(initial)
            .mockReturnValue(of({ items: [MAIL], totalItems: 1 }));
        const { harness, element, router } = await setupOutboxAsync(OUTBOX, getPage, { attach, waitForResult: false });
        const screen = attach.mock.lastCall?.[0];
        expect(initial.observed).toBe(true);
        expect(screen?.read()).toMatchObject({ loading: true, error: false, items: [], totalItems: 0 });

        initial.error(new Error('Unavailable'));
        await renderOutboxAsync(harness);
        expect(screen?.read()).toMatchObject({ loading: false, error: true, items: [], totalItems: 0 });
        const retry = requireOutboxButton(element, 'ADMIN_COMMON.RETRY');
        const destination = `${OUTBOX}?status=sent`;
        const staleRetry = firstValueFrom(
            router.events.pipe(
                filter(event => event instanceof NavigationEnd && event.urlAfterRedirects === destination),
                tap(() => {
                    retry.click();
                }),
            ),
        );
        await router.navigateByUrl(destination);
        await staleRetry;
        await renderOutboxAsync(harness);

        expect(getPage).toHaveBeenCalledTimes(2);
        expect(getPage).toHaveBeenLastCalledWith(1, '', 'sent', expect.anything());
        expect(element.querySelector('[role="alert"]')).toBeNull();
        expect(screen?.read()).toMatchObject({ loading: false, items: [{ id: MAIL.id }], totalItems: 1 });
    });

    it('reports visible rows without their bodies and refreshes the same canonical URL after filtering', async () => {
        const attach = vi.fn<(screen: AdminDevelopmentScreen) => () => void>().mockReturnValue(vi.fn());
        const getPage = vi
            .fn<AdminOutgoingEmailsFacade['getPage']>()
            .mockReturnValue(of({ items: [MAIL], totalItems: 1, statusCounts: { sent: 1 } }));
        const { element, harness, router } = await setupOutboxAsync(OUTBOX, getPage, { attach });
        const screen = attach.mock.lastCall?.[0];
        expect(screen?.kind).toBe('admin-outgoing-emails');
        await screen?.setFiltersAsync?.({ page: '1', status: 'sent', recipient: RECIPIENT });
        await renderOutboxAsync(harness);

        const state = screen?.read();
        expect(state).toMatchObject({
            filters: { page: '1', status: 'sent', recipient: RECIPIENT },
            statusCounts: { sent: 1 },
            items: [{ id: MAIL.id, correlationId: MAIL.correlationId }],
        });
        expect(state).not.toMatchObject({ items: [{ textBody: MAIL.textBody }] });
        const appliedUrl = router.url;
        const callsBeforeRefresh = getPage.mock.calls.length;
        const pending = new Subject<OutgoingEmailPage>();
        getPage.mockReturnValueOnce(pending);
        const refresh = requireOutboxButton(element, 'ADMIN_OUTGOING.REFRESH');
        refresh.click();
        harness.detectChanges();
        expect(pending.observed).toBe(true);
        expect(screen?.read()).toMatchObject({
            loading: true,
            statusCounts: null,
            totalItems: 1,
            items: [{ id: MAIL.id, correlationId: MAIL.correlationId }],
        });
        refresh.click();
        await renderOutboxAsync(harness);

        expect(pending.observed).toBe(false);
        expect(router.url).toBe(appliedUrl);
        expect(getPage).toHaveBeenCalledTimes(callsBeforeRefresh + 2);
        expect(getPage).toHaveBeenLastCalledWith(1, '', 'sent', expect.objectContaining({ recipient: RECIPIENT }));
    });
});

describe('outgoing receipt source and delivery counts', () => {
    it('links a bug report receipt to its correlated inbox message', async () => {
        const receipt = { ...MAIL, purpose: 'bug_report_received', correlationId: 'source-message' };
        const getPage = vi.fn<AdminOutgoingEmailsFacade['getPage']>().mockReturnValue(of({ items: [receipt], totalItems: 1 }));
        const { element } = await setupOutboxAsync(`${OUTBOX}?id=${receipt.id}`, getPage);
        const source = element.querySelector<HTMLAnchorElement>('fd-outgoing-email-details a');
        expect(source?.hidden).toBe(false);
        expect(source?.textContent).toContain('ADMIN_BUGS.SOURCE');
        expect(source?.getAttribute('href')).toBe('/mail-inbox?id=source-message');
    });

    it('hides missing counts, shows help for empty counts and renders returned delivery statuses', async () => {
        const page = { items: [MAIL], totalItems: 1 };
        const getPage = vi
            .fn<AdminOutgoingEmailsFacade['getPage']>()
            .mockReturnValueOnce(of(page))
            .mockReturnValueOnce(of({ ...page, statusCounts: {} }))
            .mockReturnValueOnce(of({ ...page, statusCounts: { sent: 1 } }));
        const { element, harness } = await setupOutboxAsync(OUTBOX, getPage);
        const counts = element.querySelector('fd-outgoing-status-counts');
        expect(counts?.textContent).not.toContain('ADMIN_OUTGOING.STATUS_COUNTS_HELP');

        requireOutboxButton(element, 'ADMIN_OUTGOING.REFRESH').click();
        await renderOutboxAsync(harness);
        expect(counts?.textContent).toContain('ADMIN_OUTGOING.STATUS_COUNTS_HELP');
        expect(counts?.querySelector('button')).toBeNull();

        requireOutboxButton(element, 'ADMIN_OUTGOING.REFRESH').click();
        await renderOutboxAsync(harness);
        expect(counts?.querySelector('button')?.textContent.trim()).toBe('ADMIN_OUTGOING.STATUSES.sent: 1');
    });
});
