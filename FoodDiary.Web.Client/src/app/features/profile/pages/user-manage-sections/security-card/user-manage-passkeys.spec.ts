import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { of, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../../../environments/environment';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { PasskeyBrowserService } from '../../../../../shared/auth/passkey-browser.service';
import { ActiveSessionsFacade } from '../../../lib/active-sessions.facade';
import type { ActiveSession } from '../../../models/active-session.model';
import { UserManagePasskeysComponent } from './user-manage-passkeys';

const url = `${environment.apiUrls.auth}/passkeys`;
const key = { id: 'key-id', name: 'Laptop', createdAtUtc: '2026-10-11T14:30:00Z' };
const options = { state: 'attempt', optionsJson: '{}' };
const proof = { state: options.state, credentialJson: 'credential' };

const registerAsync = vi.fn<PasskeyBrowserService['registerAsync']>();
const open = vi.fn();
const sessions = signal<Array<Pick<ActiveSession, 'isCurrent' | 'browser' | 'operatingSystem'>>>([]);
let http: HttpTestingController;

beforeEach(() => {
    TestBed.resetTestingModule();
    registerAsync.mockReset().mockResolvedValue(proof);
    open.mockReset();
    sessions.set([]);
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
            { provide: ActiveSessionsFacade, useValue: { sessions } },
        ],
    });
    http = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    http.verify();
});

function createDetails(): ComponentFixture<UserManagePasskeysComponent> {
    const fixture = TestBed.createComponent(UserManagePasskeysComponent);
    fixture.componentRef.setInput('expanded', true);
    return fixture;
}

describe('UserManagePasskeysComponent overview', () => {
    it('shows the count after loading and reveals passkeys only in the details panel', () => {
        const fixture = TestBed.createComponent(UserManagePasskeysComponent);
        const requested = vi.fn();
        fixture.componentInstance.openDetails.subscribe(requested);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('.user-manage__security-count')).toBeNull();
        http.expectOne(url).flush([key, { ...key, id: 'other', name: 'Phone' }]);
        fixture.detectChanges();
        expect(root.querySelector('.user-manage__security-count')?.textContent).toBe('2');
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.HINT');
        expect(root.textContent).not.toContain(key.name);
        expect(root.querySelector('[data-testid="passkey-add"]')).toBeNull();
        button(root, 'overview').click();
        expect(requested).toHaveBeenCalledOnce();
        fixture.componentRef.setInput('expanded', true);
        fixture.detectChanges();
        expect(root.querySelector('[data-testid="passkey-overview"]')).toBeNull();
        expect(root.querySelectorAll('[data-testid="passkey-remove"]')).toHaveLength(2);
        expect(root.textContent).toContain(key.name);
        expect(registerAsync).not.toHaveBeenCalled();
    });

    it('discards setup on return without registering or reloading the empty list', () => {
        const fixture = createDetails();
        http.expectOne(url).flush([]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.EMPTY');
        button(root, 'add').click();
        fixture.detectChanges();
        expect(nameInput(root)).toBeInstanceOf(HTMLInputElement);
        fixture.componentRef.setInput('expanded', false);
        fixture.detectChanges();
        expect(root.querySelector('.user-manage__security-count')?.textContent).toBe('0');
        fixture.componentRef.setInput('expanded', true);
        fixture.detectChanges();
        expect(root.querySelector('#passkey-name')).toBeNull();
        expect(button(root, 'add').disabled).toBe(false);
        expect(registerAsync).not.toHaveBeenCalled();
    });

    it('allows removal of existing keys but no registration in an unsupported browser', () => {
        vi.spyOn(TestBed.inject(PasskeyBrowserService), 'isSupported').mockReturnValue(false);
        const fixture = createDetails();
        http.expectOne(url).flush([key]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.UNSUPPORTED');
        expect(root.querySelector('[data-testid="passkey-add"]')).toBeNull();
        expect(button(root, 'remove').disabled).toBe(false);
        fixture.componentRef.setInput('expanded', false);
        fixture.detectChanges();
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.UNSUPPORTED');
    });

    it('omits the overview and skips the request in an embedded context', () => {
        vi.spyOn(TestBed.inject(PasskeyBrowserService), 'canManage').mockReturnValue(false);
        const fixture = TestBed.createComponent(UserManagePasskeysComponent);
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('button')).toBeNull();
        http.expectNone(url);
    });
});

describe('UserManagePasskeysComponent error recovery', () => {
    it('requires a successful list retry before offering registration', () => {
        const fixture = TestBed.createComponent(UserManagePasskeysComponent);
        http.expectOne(url).flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('.user-manage__security-count')).toBeNull();
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.LOAD_FAILED');
        fixture.componentRef.setInput('expanded', true);
        fixture.detectChanges();
        expect(root.querySelector('[role="alert"]')?.textContent).toContain('USER_MANAGE.PASSKEYS.LOAD_FAILED');
        expect(root.querySelector('[data-testid="passkey-add"]')).toBeNull();
        const retry = root.querySelector('button');
        if (!(retry instanceof HTMLButtonElement)) {
            throw new Error('Passkey list retry button missing');
        }
        retry.click();
        http.expectOne({ url, method: 'GET' }).flush([key]);
        fixture.detectChanges();
        expect(root.querySelector('[role="alert"]')).toBeNull();
        expect(root.textContent).toContain(key.name);
        expect(button(root, 'add').disabled).toBe(false);
        expect(registerAsync).not.toHaveBeenCalled();
    });

    it('ignores duplicate actions and a late removal confirmation during registration', () => {
        const fixture = createDetails();
        http.expectOne(url).flush([key]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const confirmation = new Subject<boolean>();
        open.mockReturnValueOnce({ afterClosed: () => confirmation });
        const remove = button(root, 'remove');
        button(root, 'add').click();
        fixture.detectChanges();
        const create = button(root, 'create');
        remove.click();
        create.click();
        create.click();
        remove.click();
        confirmation.next(true);
        confirmation.complete();
        expect(open).toHaveBeenCalledOnce();
        http.expectNone(`${url}/key-id`);
        http.expectOne(`${url}/register/options`).flush(null, {
            status: HttpStatusCode.TooManyRequests,
            statusText: 'Too Many Requests',
        });
        fixture.detectChanges();
        expect(root.querySelector('[role="status"]')?.textContent).toContain('FORM_ERRORS.RATE_LIMITED');
        expect(root.textContent).toContain(key.name);
        expect(registerAsync).not.toHaveBeenCalled();
    });

    it.each([
        ['NotAllowedError', 'USER_MANAGE.PASSKEYS.CANCELLED'],
        ['InvalidStateError', 'USER_MANAGE.PASSKEYS.EXISTS'],
        ['UnknownError', 'USER_MANAGE.PASSKEYS.CREATE_FAILED'],
    ])('keeps registration available after the authenticator returns %s', async (name, message) => {
        registerAsync.mockRejectedValueOnce(new DOMException('Registration interrupted', name));
        const fixture = createDetails();
        http.expectOne(url).flush([key]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        button(root, 'add').click();
        fixture.detectChanges();
        button(root, 'create').click();
        http.expectOne(`${url}/register/options`).flush(options);
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(root.querySelector('[role="status"]')?.textContent).toContain(message);
        });
        http.expectNone(`${url}/register/verify`);
        expect(root.textContent).toContain(key.name);
        expect(button(root, 'create').disabled).toBe(false);
    });
});

describe('UserManagePasskeysComponent passkey name', () => {
    it('offers the current session name, leaves the keyboard closed and discards cancelled edits', () => {
        sessions.set([
            { isCurrent: false, browser: 'Safari', operatingSystem: 'iOS' },
            { isCurrent: true, browser: ' Chrome ', operatingSystem: 'Windows' },
        ]);
        const fixture = createDetails();
        http.expectOne(url).flush([]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('#passkey-name')).toBeNull();
        button(root, 'add').click();
        fixture.detectChanges();
        const input = nameInput(root);
        expect(input.value).toBe('Chrome · Windows');
        expect(input.ownerDocument.activeElement).not.toBe(input);
        input.value = 'Work laptop';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        sessions.set([{ isCurrent: true, browser: null, operatingSystem: 'Windows' }]);
        fixture.detectChanges();
        expect(input.value).toBe('Work laptop');
        button(root, 'cancel').click();
        fixture.detectChanges();
        expect(root.querySelector('#passkey-name')).toBeNull();
        expect(root.ownerDocument.activeElement).toBe(button(root, 'add'));
        button(root, 'add').click();
        fixture.detectChanges();
        expect(nameInput(root).value).toBe('Windows');
        http.expectNone(`${url}/register/options`);
        expect(registerAsync).not.toHaveBeenCalled();
    });

    it('falls back to the localized name instead of naming the key after another device', () => {
        sessions.set([{ isCurrent: false, browser: 'Safari', operatingSystem: 'iOS' }]);
        const fixture = createDetails();
        http.expectOne(url).flush([]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        button(root, 'add').click();
        fixture.detectChanges();
        expect(nameInput(root).value).toBe('USER_MANAGE.PASSKEYS.DEFAULT_NAME');
    });
});

describe('UserManagePasskeysComponent', () => {
    it.each([
        [' Laptop ', 'Laptop'],
        ['   ', 'USER_MANAGE.PASSKEYS.DEFAULT_NAME'],
    ])('registers draft "%s" only after an explicit action and reloads the authoritative list', async (draft, expected) => {
        const fixture = createDetails();
        http.expectOne({ url, method: 'GET' }).flush([]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(registerAsync).not.toHaveBeenCalled();
        button(root, 'add').click();
        fixture.detectChanges();
        const input = nameInput(root);
        input.value = draft;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        button(root, 'create').click();
        http.expectOne({ url: `${url}/register/options`, method: 'POST' }).flush(options);
        const request = await vi.waitFor(() => http.expectOne({ url: `${url}/register/verify`, method: 'POST' }));
        expect(registerAsync).toHaveBeenCalledOnce();
        expect(request.request.body).toEqual({ ...proof, name: expected });
        request.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        http.expectOne({ url, method: 'GET' }).flush([key]);
        fixture.detectChanges();
        expect(root.textContent).toContain(key.name);
        expect(root.querySelector('#passkey-name')).toBeNull();
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.CREATED');
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.ADDED');
    });

    it('requires confirmation and keeps the key after denied removal', () => {
        const fixture = createDetails();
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
        const fixture = createDetails();
        http.expectOne(url).flush([]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        button(root, 'add').click();
        fixture.detectChanges();
        button(root, 'create').click();
        http.expectOne(`${url}/register/options`).flush(
            { error: 'Authentication.PasskeyReauthenticationRequired' },
            { status: HttpStatusCode.Forbidden, statusText: 'Forbidden' },
        );
        fixture.detectChanges();
        expect(root.textContent).toContain('USER_MANAGE.PASSKEYS.REAUTHENTICATE');
        expect(registerAsync).not.toHaveBeenCalled();
    });
});

function nameInput(root: HTMLElement): HTMLInputElement {
    const input = root.querySelector('#passkey-name');
    if (!(input instanceof HTMLInputElement)) {
        throw new Error('Passkey name input missing');
    }
    return input;
}

function button(root: HTMLElement, action: string): HTMLButtonElement {
    const target = root.querySelector(`[data-testid="passkey-${action}"] button`);
    if (!(target instanceof HTMLButtonElement)) {
        throw new Error(`Passkey ${action} button missing`);
    }
    return target;
}
