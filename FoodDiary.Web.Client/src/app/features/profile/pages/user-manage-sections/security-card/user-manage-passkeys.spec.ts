import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../../../environments/environment';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { PasskeyBrowserService } from '../../../../../shared/auth/passkey-browser.service';
import { UserManagePasskeysComponent } from './user-manage-passkeys';

const url = `${environment.apiUrls.auth}/passkeys`;
const key = { id: 'key-id', name: 'Laptop', createdAtUtc: '2026-10-11T14:30:00Z' };
const options = { state: 'attempt', optionsJson: '{}' };
const proof = { state: options.state, credentialJson: 'credential' };

const registerAsync = vi.fn<PasskeyBrowserService['registerAsync']>();
const open = vi.fn();
let http: HttpTestingController;

beforeEach(() => {
    TestBed.resetTestingModule();
    registerAsync.mockReset().mockResolvedValue(proof);
    open.mockReset();
    TestBed.configureTestingModule({
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            provideTranslateTesting(),
            {
                provide: PasskeyBrowserService,
                useValue: { canManage: (): boolean => true, isSupported: (): boolean => true, registerAsync },
            },
            { provide: FdUiDialogService, useValue: { open } },
        ],
    });
    http = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    http.verify();
});

describe('UserManagePasskeysComponent', () => {
    it('registers only after an explicit action and reloads the authoritative list', async () => {
        const fixture = TestBed.createComponent(UserManagePasskeysComponent);
        http.expectOne({ url, method: 'GET' }).flush([]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(registerAsync).not.toHaveBeenCalled();
        const input = root.querySelector('#passkey-name');
        if (!(input instanceof HTMLInputElement)) {
            throw new Error('Passkey name input missing');
        }
        input.value = ' Laptop ';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        button(root, 'add').click();
        http.expectOne({ url: `${url}/register/options`, method: 'POST' }).flush(options);
        const request = await vi.waitFor(() => http.expectOne({ url: `${url}/register/verify`, method: 'POST' }));
        expect(registerAsync).toHaveBeenCalledOnce();
        expect(request.request.body).toEqual({ ...proof, name: 'Laptop' });
        request.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        http.expectOne({ url, method: 'GET' }).flush([key]);
        fixture.detectChanges();
        expect(root.textContent).toContain(key.name);
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.CREATED');
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.ADDED');
    });

    it('requires confirmation and keeps the key after denied removal', () => {
        const fixture = TestBed.createComponent(UserManagePasskeysComponent);
        http.expectOne(url).flush([{ ...key, lastUsedAtUtc: '2026-10-12T13:00:00Z' }]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.LAST_USED');
        open.mockReturnValueOnce({ afterClosed: () => of(false) }).mockReturnValue({ afterClosed: () => of(true) });
        button(root, 'remove').click();
        http.expectNone(`${url}/key-id`);
        button(root, 'remove').click();
        http.expectOne({ url: `${url}/key-id`, method: 'DELETE' }).flush(
            { error: 'Authentication.PasskeyReauthenticationRequired' },
            { status: HttpStatusCode.Forbidden, statusText: 'Forbidden' },
        );
        fixture.detectChanges();
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.REAUTHENTICATE');
        expect(root.textContent).toContain(key.name);
        button(root, 'remove').click();
        http.expectOne({ url: `${url}/key-id`, method: 'DELETE' }).flush(null, {
            status: HttpStatusCode.NoContent,
            statusText: 'No Content',
        });
        fixture.detectChanges();
        expect(root.textContent).not.toContain(key.name);
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.REMOVED');
    });

    it('does not prompt when a fresh login is required', () => {
        const fixture = TestBed.createComponent(UserManagePasskeysComponent);
        http.expectOne(url).flush([]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        button(root, 'add').click();
        http.expectOne(`${url}/register/options`).flush(
            { error: 'Authentication.PasskeyReauthenticationRequired' },
            { status: HttpStatusCode.Forbidden, statusText: 'Forbidden' },
        );
        fixture.detectChanges();
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.REAUTHENTICATE');
        expect(registerAsync).not.toHaveBeenCalled();
    });
});

function button(root: HTMLElement, action: string): HTMLButtonElement {
    const target = root.querySelector(`[data-testid="passkey-${action}"] button`);
    if (!(target instanceof HTMLButtonElement)) {
        throw new Error(`Passkey ${action} button missing`);
    }
    return target;
}
