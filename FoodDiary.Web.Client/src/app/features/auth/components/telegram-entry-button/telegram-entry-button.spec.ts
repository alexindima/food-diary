import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../../environments/environment';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { MS_PER_MINUTE } from '../../../../shared/lib/time.constants';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { TelegramEntryButtonComponent } from './telegram-entry-button';

const url = `${environment.apiUrls.auth}/telegram/configuration`;
const configuration = { loginEnabled: true, registrationEnabled: true, oidcEnabled: true };
const limited = { status: HttpStatusCode.TooManyRequests, statusText: 'Too Many Requests' };
let http: HttpTestingController;

function mount(): { fixture: ComponentFixture<TelegramEntryButtonComponent>; root: HTMLElement } {
    const fixture = TestBed.createComponent(TelegramEntryButtonComponent);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
}

describe('Telegram sign-in availability', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
        vi.setSystemTime(new Date('2026-12-20T10:00:00Z'));
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                provideTranslateTesting(),
                { provide: AuthService, useValue: {} },
                { provide: BrowserStorageService, useValue: { getJson: (): null => null, setJson: vi.fn() } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        vi.useRealTimers();
        http.verify();
    });

    it.each(['8', 'Sun, 20 Dec 2026 10:00:08 GMT'])('honors Retry-After %s across remounts and restores the button', async retryAfter => {
        const first = mount();
        http.expectOne(url).flush(null, { ...limited, headers: { 'Retry-After': retryAfter } });
        const beforeRemount = 3000;
        const retryDelay = 8000;
        await vi.advanceTimersByTimeAsync(beforeRemount);
        first.fixture.detectChanges();
        expect(first.root.hidden).toBe(false);
        expect(first.root.querySelector('[role="status"]')?.textContent).toContain('AUTH.TELEGRAM.RETRYING');
        first.fixture.destroy();

        const { fixture, root } = mount();
        await vi.advanceTimersByTimeAsync(retryDelay - beforeRemount - 1);
        http.expectNone(url);
        await vi.advanceTimersByTimeAsync(1);
        http.expectOne(url).flush(configuration);
        await vi.advanceTimersByTimeAsync(0);
        fixture.detectChanges();
        expect(root.querySelector('button')).toBeInstanceOf(HTMLButtonElement);
        expect(root.querySelector('[role="status"]')).toBeNull();
    });

    it('retries only once for repeated 429 without Retry-After and keeps a visible alternative', async () => {
        const { fixture, root } = mount();
        http.expectOne(url).flush(null, limited);
        await vi.advanceTimersByTimeAsync(MS_PER_MINUTE - 1);
        http.expectNone(url);
        await vi.advanceTimersByTimeAsync(1);
        http.expectOne(url).flush(null, limited);
        await vi.advanceTimersByTimeAsync(MS_PER_MINUTE);
        http.expectNone(url);
        fixture.detectChanges();
        expect(root.hidden).toBe(false);
        expect(root.querySelector('[role="status"]')?.textContent).toContain('AUTH.TELEGRAM.UNAVAILABLE');
    });

    it('cancels the pending retry when the form is closed', async () => {
        const { fixture } = mount();
        http.expectOne(url).flush(null, { ...limited, headers: { 'Retry-After': '5' } });
        fixture.destroy();
        await vi.advanceTimersByTimeAsync(MS_PER_MINUTE);
        http.expectNone(url);
    });

    it('reports a configuration error and hides only a successfully disabled provider', async () => {
        const first = mount();
        http.expectOne(url).flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        await vi.advanceTimersByTimeAsync(0);
        first.fixture.detectChanges();
        expect(first.root.hidden).toBe(false);
        expect(first.root.querySelector('[role="status"]')?.textContent).toContain('AUTH.TELEGRAM.UNAVAILABLE');
        const { fixture, root } = mount();
        http.expectOne(url).flush({ ...configuration, loginEnabled: false });
        await vi.advanceTimersByTimeAsync(0);
        fixture.detectChanges();
        expect(root.hidden).toBe(true);
        expect(root.querySelector('[role="status"]')).toBeNull();
    });
});
