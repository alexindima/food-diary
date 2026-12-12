import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import { adminId } from '../../../shared/models/semantics/admin-meaning';
import { AdminMailInboxFacade } from '../lib/admin-mail-inbox.facade';
import type { AdminMailInboxMessagePage } from '../models/admin-mail-inbox.data';
import { AdminMailInboxService } from './admin-mail-inbox.service';

const MESSAGE_LIMIT = 25;
const DMARC_MESSAGE_COUNT = 4;
const messageDetailsResponse = {
    id: 'message-1',
    fromAddress: 'user@example.com',
    envelopeFromAddress: 'bounce@example.com',
    isTrustedRelay: true,
    toRecipients: ['admin@fooddiary.club'],
    subject: 'Feedback',
    category: 'general',
    status: 'Received',
    readAtUtc: null,
    receivedAtUtc: '2026-04-25T21:37:55Z',
    rawMime: 'raw',
    contentPurgedAtUtc: null,
    dmarcReport: {
        organizationName: 'google.com',
        reportId: 'report-1',
        domain: 'fooddiary.club',
        dateRangeStartUtc: '2026-04-24T00:00:00Z',
        dateRangeEndUtc: '2026-04-25T00:00:00Z',
        records: [
            {
                sourceIp: '192.0.2.1',
                count: DMARC_MESSAGE_COUNT,
                disposition: 'none',
                dkim: 'pass',
                spf: 'pass',
                headerFrom: 'fooddiary.club',
            },
        ],
    },
};

describe('AdminMailInboxService', () => {
    let service: AdminMailInboxFacade;
    let httpMock: HttpTestingController;

    const baseUrl = `${environment.apiUrls.auth.replace(/\/auth$/, '')}/admin/mail-inbox/messages`;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [AdminMailInboxService, provideHttpClient(), provideHttpClientTesting()],
        });

        service = TestBed.inject(AdminMailInboxFacade);
        httpMock = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        httpMock.verify();
    });

    it('sends mailbox, category and read filters to the server before limiting results', () => {
        service.getMessages(1, ' bugs@fooddiary.club ', 'general', false).subscribe();
        const request = httpMock.expectOne(req => req.url === baseUrl);
        expect(request.request.params.get('recipient')).toBe('bugs@fooddiary.club');
        expect(request.request.params.get('category')).toBe('general');
        expect(request.request.params.get('unread')).toBe('false');
        expect(request.request.params.get('limit')).toBe('1');
        request.flush([]);
    });

    it('should request inbound messages with limit', async () => {
        const response = [
            {
                id: 'message-1',
                fromAddress: 'user@example.com',
                envelopeFromAddress: 'bounce@example.com',
                isTrustedRelay: true,
                toRecipients: ['admin@fooddiary.club'],
                subject: 'Feedback',
                category: 'general',
                status: 'Received',
                readAtUtc: null,
                receivedAtUtc: '2026-04-25T21:37:55Z',
            },
        ];

        const pending = firstValueFrom(service.getMessages(MESSAGE_LIMIT));

        const req = httpMock.expectOne(r => r.url === baseUrl && r.params.get('limit') === String(MESSAGE_LIMIT));
        expect(req.request.method).toBe('GET');
        req.flush(response);
        await expect(pending).resolves.toEqual(response);
    });

    it('should request one inbound message by id', async () => {
        const pending = firstValueFrom(service.getMessage(adminId<'mail-inbox-message'>('message-1')));

        const req = httpMock.expectOne(`${baseUrl}/message-1`);
        expect(req.request.method).toBe('GET');
        req.flush(messageDetailsResponse);
        const result = await pending;
        expect(result.id).toBe('message-1');
        expect(result.rawMime).toBe('raw');
        expect(result.contentPurgedAtUtc).toBeNull();
        expect(result.envelopeFromAddress).toBe('bounce@example.com');
        expect(result.dmarcReport?.reportId).toBe('report-1');
        expect(result.dmarcReport?.records[0]?.count).toBe(DMARC_MESSAGE_COUNT);
    });

    it('marks one inbound message as read', async () => {
        const pending = firstValueFrom(service.markMessageRead(adminId<'mail-inbox-message'>('message-1')));

        const req = httpMock.expectOne(`${baseUrl}/message-1/read`);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toBeNull();
        req.flush(null);
        await expect(pending).resolves.toBeNull();
    });
});

describe('Admin inbox unread summary', () => {
    const baseUrl = `${environment.apiUrls.auth.replace(/\/auth$/, '')}/admin/mail-inbox/messages`;
    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    });

    afterEach(() => {
        TestBed.inject(HttpTestingController).verify();
    });

    it.each([
        {
            response: { totalUnread: 1, commonUnread: 0, byMailbox: { 'bugs@example.test': 1 } },
            expected: { totalUnread: 1, commonUnread: 0, byMailbox: { 'bugs@example.test': 1 } },
        },
        { response: {}, expected: { totalUnread: 0, commonUnread: 0, byMailbox: {} } },
    ])('loads unread counts for the selected destinations and exclusions from $response', async ({ response, expected }) => {
        const api = TestBed.inject(AdminMailInboxService);
        const httpMock = TestBed.inject(HttpTestingController);
        const pending = firstValueFrom(api.getUnreadSummary(['bugs@example.test'], ['hidden@example.test']));
        const request = httpMock.expectOne(req => req.url === `${baseUrl}/unread-summary`);
        expect(request.request.params.getAll('mailboxes')).toEqual(['bugs@example.test']);
        expect(request.request.params.getAll('excludeRecipients')).toEqual(['hidden@example.test']);
        request.flush(response);
        await expect(pending).resolves.toEqual(expected);
    });
});

describe('AdminMailInboxService pagination', () => {
    it('requests a server page with filters and preserves the filtered total', () => {
        TestBed.configureTestingModule({ providers: [AdminMailInboxService, provideHttpClient(), provideHttpClientTesting()] });
        const service = TestBed.inject(AdminMailInboxService);
        const httpMock = TestBed.inject(HttpTestingController);
        const baseUrl = `${environment.apiUrls.auth.replace(/\/auth$/, '')}/admin/mail-inbox/messages`;
        const page = 6;
        const pageSize = 50;
        const fromUtc = '2026-04-24T00:00:00Z';
        const toUtc = '2026-04-26T00:00:00Z';
        const response = { items: [messageDetailsResponse], totalItems: 327, readCount: 54, unreadCount: 273 };
        const results: AdminMailInboxMessagePage[] = [];
        service
            .getMessagePage(page, pageSize, {
                recipient: ' bugs@example.com ',
                category: 'general',
                unread: false,
                fromUtc,
                toUtc,
                search: 'Feedback',
                fromAddress: 'user@example.com',
                id: '',
            })
            .subscribe(result => results.push(result));
        const request = httpMock.expectOne(req => req.url === `${baseUrl}/page`);
        expect(request.request.params.get('page')).toBe('6');
        expect(request.request.params.get('limit')).toBe('50');
        expect(request.request.params.get('recipient')).toBe('bugs@example.com');
        expect(request.request.params.get('category')).toBe('general');
        expect(request.request.params.get('unread')).toBe('false');
        expect(request.request.params.get('fromUtc')).toBe(fromUtc);
        expect(request.request.params.get('toUtc')).toBe(toUtc);
        expect(request.request.params.get('search')).toBe('Feedback');
        expect(request.request.params.get('fromAddress')).toBe('user@example.com');
        expect(request.request.params.has('id')).toBe(false);
        request.flush(response);
        expect(results).toEqual([response]);
        httpMock.verify();
    });

    it('encodes hidden inbox destinations as repeated pagination filters', () => {
        TestBed.configureTestingModule({ providers: [AdminMailInboxService, provideHttpClient(), provideHttpClientTesting()] });
        const service = TestBed.inject(AdminMailInboxService);
        const httpMock = TestBed.inject(HttpTestingController);
        const excludeRecipients = ['support@fooddiary.club', 'bugs@fooddiary.club'];

        service.getMessagePage(1, MESSAGE_LIMIT, { excludeRecipients }).subscribe();

        const request = httpMock.expectOne(req => req.url.endsWith('/admin/mail-inbox/messages/page'));
        expect(request.request.params.getAll('excludeRecipients')).toEqual(excludeRecipients);
        request.flush({ items: [], totalItems: 0 });
        httpMock.verify();
    });
});
