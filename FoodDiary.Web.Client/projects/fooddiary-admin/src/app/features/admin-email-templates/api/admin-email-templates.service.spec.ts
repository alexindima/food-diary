import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import { adminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import type { AdminEmailTemplate } from '../models/admin-email-template.data';
import { AdminEmailTemplatesService } from './admin-email-templates.service';

const PAGE_LIMIT = 100;

describe('AdminEmailTemplatesService', () => {
    let service: AdminEmailTemplatesService;
    let httpMock: HttpTestingController;

    const baseUrl = `${environment.apiUrls.auth.replace(/\/auth$/, '')}/admin/email-templates`;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [AdminEmailTemplatesService, provideHttpClient(), provideHttpClientTesting()],
        });

        service = TestBed.inject(AdminEmailTemplatesService);
        httpMock = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        httpMock.verify();
    });

    it('should request all templates', async () => {
        const templates: AdminEmailTemplate[] = [
            {
                id: adminId<'email-template'>('t1'),
                key: 'email_verification',
                locale: 'en',
                subject: 'Verify email',
                htmlBody: '<p>Hello</p>',
                textBody: 'Hello',
                isActive: true,
                createdOnUtc: adminUtcInstant('2026-01-01T00:00:00Z'),
                updatedOnUtc: null,
            },
        ];

        const pending = firstValueFrom(service.getAll());

        const req = httpMock.expectOne(request => request.url === baseUrl && request.params.get('page') === '1');
        expect(req.request.method).toBe('GET');
        expect(req.request.params.get('limit')).toBe(String(PAGE_LIMIT));
        req.flush(templates);
        await expect(pending).resolves.toEqual(templates);
    });

    it('should upsert template by key and locale', async () => {
        const payload = {
            subject: 'Verify email',
            htmlBody: '<p>Hello</p>',
            textBody: 'Hello',
            isActive: true,
        } as const;

        const pending = firstValueFrom(service.upsert('email_verification', 'ru', payload));

        const req = httpMock.expectOne(`${baseUrl}/email_verification/ru`);
        expect(req.request.method).toBe('PUT');
        expect(req.request.body).toEqual(payload);
        req.flush({
            id: 't1',
            key: 'email_verification',
            locale: 'ru',
            subject: 'Verify email',
            htmlBody: '<p>Hello</p>',
            textBody: 'Hello',
            isActive: true,
            createdOnUtc: '2026-01-01T00:00:00Z',
            updatedOnUtc: null,
        });
        const result = await pending;
        expect(result.locale).toBe('ru');
        expect(result.subject).toBe('Verify email');
    });

    it('should send template test email', () => {
        const payload = {
            toEmail: 'admin@example.com',
            key: 'email_verification',
            subject: 'Verify email',
            htmlBody: '<p>Hello</p>',
            textBody: 'Hello',
        } as const;

        service.sendTest(payload).subscribe();

        const req = httpMock.expectOne(`${baseUrl}/test`);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual(payload);
        req.flush(null);
    });
});
