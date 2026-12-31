import { HttpErrorResponse, HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { firstValueFrom, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../../environments/environment';
import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { RequiredPasswordChangeComponent } from './required-password-change';

const PASSWORD_CONTRACT_MAX_LENGTH = 256;
const PASSWORD_ENDPOINT = `${environment.apiUrls.users}/password`;
const PASSWORD_UPDATE = { currentPassword: 'temporary-password', newPassword: 'changed-password' };
const PASSWORD_FORM = { ...PASSWORD_UPDATE, confirmPassword: PASSWORD_UPDATE.newPassword };

describe('Required password visibility', () => {
    it('only reveals the requested password and keeps the current password separate from the new one', async () => {
        const { fixture, host, http } = await setupPasswordEndpointAsync();
        const buttons = host.querySelectorAll<HTMLButtonElement>('fd-ui-input button[type="button"]');
        const current = requiredItem(buttons, 0);
        expect(current.getAttribute('aria-label')).toBe('AUTH.REQUIRED_PASSWORD_CHANGE.SHOW_CURRENT');
        current.click();
        fixture.detectChanges();
        expect(current.getAttribute('aria-label')).toBe('AUTH.REQUIRED_PASSWORD_CHANGE.HIDE_CURRENT');
        expect(host.querySelector<HTMLInputElement>('input[type="text"]')?.value).toBe(PASSWORD_UPDATE.currentPassword);
        expect(host.querySelectorAll('input[type="password"][autocomplete="new-password"]')).toHaveLength(2);
        http.expectNone(PASSWORD_ENDPOINT);
        http.verify();
    });
});

describe('Required password change boundaries', () => {
    it.each(['currentPassword', 'newPassword', 'confirmPassword'] as const)('blocks an oversized %s before the API', async field => {
        const values = { ...PASSWORD_FORM };
        values[field] = 'p'.repeat(PASSWORD_CONTRACT_MAX_LENGTH + 1);
        const { fixture, http, submit, renew, navigate } = await setupPasswordEndpointAsync(values);

        submit.click();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(fixture.componentInstance['form'][field]().getError('maxLength')).toBeDefined();
        http.expectNone(PASSWORD_ENDPOINT);
        expect(renew).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
        http.verify();
    });

    it('submits boundary passwords with literal whitespace preserved', async () => {
        const currentPassword = ` ${'p'.repeat(PASSWORD_CONTRACT_MAX_LENGTH - 2)} `;
        const newPassword = ` ${'q'.repeat(PASSWORD_CONTRACT_MAX_LENGTH - 2)} `;
        const { fixture, http, submit, renew, navigate } = await setupPasswordEndpointAsync({
            currentPassword,
            newPassword,
            confirmPassword: newPassword,
        });
        submit.click();

        const update = http.expectOne({ method: 'PATCH', url: PASSWORD_ENDPOINT });
        expect(update.request.body).toEqual({ currentPassword, newPassword });
        update.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await fixture.whenStable();
        expect(renew).toHaveBeenCalledExactlyOnceWith(newPassword);
        expect(navigate).toHaveBeenCalledOnce();
        http.verify();
    });
});

describe('Required password change endpoint', () => {
    it('shows the rate limit from the password endpoint and completes only after a successful retry', async () => {
        const { fixture, host, http, submit, renew, navigate } = await setupPasswordEndpointAsync();
        fixture.componentRef.setInput('returnUrl', '/recipes/add');
        fixture.detectChanges();

        submit.click();
        const throttled = http.expectOne({ method: 'PATCH', url: PASSWORD_ENDPOINT });
        expect(throttled.request.body).toEqual(PASSWORD_UPDATE);
        throttled.flush(null, { status: HttpStatusCode.TooManyRequests, statusText: 'Too Many Requests' });
        await fixture.whenStable();
        fixture.detectChanges();
        http.expectNone({ method: 'PATCH', url: PASSWORD_ENDPOINT });
        expect(renew).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.RATE_LIMITED');

        submit.click();
        const retried = http.expectOne({ method: 'PATCH', url: PASSWORD_ENDPOINT });
        expect(retried.request.body).toEqual(PASSWORD_UPDATE);
        retried.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(renew).toHaveBeenCalledExactlyOnceWith(PASSWORD_UPDATE.newPassword);
        expect(navigate).toHaveBeenCalledExactlyOnceWith('/recipes/add');
        http.verify();
    });

    it.each([
        { result: 'success', status: HttpStatusCode.NoContent, statusText: 'No Content' },
        { result: 'throttling', status: HttpStatusCode.TooManyRequests, statusText: 'Too Many Requests' },
    ])('ignores password update $result after the user starts logging out', async ({ status, statusText }) => {
        const { fixture, host, http, submit, renew, navigate, logout } = await setupPasswordEndpointAsync();

        submit.click();
        const pending = http.expectOne({ method: 'PATCH', url: PASSWORD_ENDPOINT });
        expect(pending.request.body).toEqual(PASSWORD_UPDATE);
        fixture.detectChanges();
        clickNativeLogout(host);
        expect(logout).toHaveBeenCalledOnce();

        pending.flush(null, { status, statusText });
        await fixture.whenStable();
        fixture.detectChanges();

        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(renew).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
        http.verify();
    });

    it('keeps the form clear when session renewal fails after logout starts', async () => {
        const { fixture, host, http, submit, renew, navigate, logout } = await setupPasswordEndpointAsync();
        const renewal = new Subject<void>();
        renew.mockReturnValueOnce(firstValueFrom(renewal));

        submit.click();
        const update = http.expectOne({ method: 'PATCH', url: PASSWORD_ENDPOINT });
        expect(update.request.body).toEqual(PASSWORD_UPDATE);
        update.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await vi.waitFor(() => {
            expect(renew).toHaveBeenCalledExactlyOnceWith(PASSWORD_UPDATE.newPassword);
        });
        fixture.detectChanges();
        expect(submit.disabled).toBe(true);

        clickNativeLogout(host);
        expect(logout).toHaveBeenCalledOnce();
        renewal.error(new Error('Authentication session changed'));
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(submit.disabled).toBe(false);
        });

        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(navigate).not.toHaveBeenCalled();
        http.verify();
    });
});

function clickNativeLogout(host: HTMLElement): void {
    const button = Array.from(host.querySelectorAll<HTMLButtonElement>('button[type="button"]')).find(element =>
        element.textContent.includes('AUTH.REQUIRED_PASSWORD_CHANGE.LOGOUT'),
    );
    if (button === undefined) {
        throw new Error('Expected a password change logout button.');
    }
    button.click();
}

type PasswordEndpointSetup = {
    fixture: ComponentFixture<RequiredPasswordChangeComponent>;
    host: HTMLElement;
    http: HttpTestingController;
    submit: HTMLButtonElement;
    renew: ReturnType<typeof vi.fn>;
    navigate: ReturnType<typeof vi.fn>;
    logout: ReturnType<typeof vi.fn>;
};

async function setupPasswordEndpointAsync(passwords = PASSWORD_FORM): Promise<PasswordEndpointSetup> {
    const renew = vi.fn().mockResolvedValue(undefined);
    const navigate = vi.fn().mockResolvedValue(undefined);
    const logout = vi.fn().mockResolvedValue(undefined);
    const fixture = TestBed.configureTestingModule({
        imports: [RequiredPasswordChangeComponent],
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            provideTranslateTesting(),
            { provide: AuthService, useValue: { completeRequiredPasswordChangeAsync: renew, onLogoutAsync: logout } },
            { provide: NavigationService, useValue: { navigateToReturnUrlAsync: navigate } },
        ],
    }).createComponent(RequiredPasswordChangeComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('h1')?.textContent).toContain('AUTH.REQUIRED_PASSWORD_CHANGE.TITLE');
    const values = [passwords.currentPassword, passwords.newPassword, passwords.confirmPassword];
    const inputs = host.querySelectorAll<HTMLInputElement>('input[type="password"]');
    expect(inputs).toHaveLength(values.length);
    values.forEach((value, index) => {
        expect(requiredItem(inputs, index).maxLength).toBe(PASSWORD_CONTRACT_MAX_LENGTH);
        requiredItem(inputs, index).value = value;
        requiredItem(inputs, index).dispatchEvent(new Event('input', { bubbles: true }));
    });
    const submit = host.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit === null) {
        throw new Error('Expected a password change submit button.');
    }
    return { fixture, host, http: TestBed.inject(HttpTestingController), submit, renew, navigate, logout };
}

describe('Required password change completion', () => {
    it('shows the failed step and retries only session renewal after saving the password', async () => {
        const { fixture, host, http, submit, renew, navigate } = await setupPasswordEndpointAsync();
        renew.mockRejectedValueOnce(new HttpErrorResponse({ status: HttpStatusCode.ServiceUnavailable }));

        submit.click();
        const failedUpdate = http.expectOne({ method: 'PATCH', url: PASSWORD_ENDPOINT });
        failedUpdate.flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service Unavailable' });
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.REQUIRED_PASSWORD_CHANGE.ERROR');
        });

        expect(renew).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
        submit.click();
        const savedUpdate = http.expectOne({ method: 'PATCH', url: PASSWORD_ENDPOINT });
        expect(savedUpdate.request.body).toEqual(PASSWORD_UPDATE);
        savedUpdate.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.REQUIRED_PASSWORD_CHANGE.SESSION_ERROR');
        });

        expect(navigate).not.toHaveBeenCalled();
        submit.click();
        await vi.waitFor(() => {
            expect(navigate).toHaveBeenCalledOnce();
        });
        http.expectNone({ method: 'PATCH', url: PASSWORD_ENDPOINT });
        expect(renew.mock.calls).toEqual([[PASSWORD_UPDATE.newPassword], [PASSWORD_UPDATE.newPassword]]);
        http.verify();
    });

    it('retries a throttled session renewal without changing the password again or navigating with an old token', async () => {
        const { fixture, host, http, submit, renew, navigate } = await setupPasswordEndpointAsync();
        renew.mockRejectedValueOnce(new HttpErrorResponse({ status: HttpStatusCode.TooManyRequests }));
        submit.click();
        const update = http.expectOne({ method: 'PATCH', url: PASSWORD_ENDPOINT });
        expect(update.request.body).toEqual(PASSWORD_UPDATE);
        update.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await fixture.whenStable();
        fixture.detectChanges();
        expect(navigate).not.toHaveBeenCalled();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.RATE_LIMITED');
        expect(submit.disabled).toBe(false);

        submit.click();
        await fixture.whenStable();
        fixture.detectChanges();
        http.expectNone(PASSWORD_ENDPOINT);
        expect(renew.mock.calls).toEqual([[PASSWORD_UPDATE.newPassword], [PASSWORD_UPDATE.newPassword]]);
        expect(navigate).toHaveBeenCalledOnce();
        expect(host.querySelector('[role="alert"]')).toBeNull();
        http.verify();
    });
});
