import { formatDate, registerLocaleData } from '@angular/common';
import localeRu from '@angular/common/locales/ru';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, of, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { environment } from '../../../../../../environments/environment';
import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { FacebookAuthorizationService } from '../../../../../shared/auth/facebook-authorization.service';
import { GoogleIdentityService } from '../../../../../shared/auth/google-identity.service';
import { PasskeyBrowserService } from '../../../../../shared/auth/passkey-browser.service';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { ActiveSessionsService } from '../../../api/active-sessions.service';
import type { ActiveSession } from '../../../models/active-session.model';
import { UserManageSecurityCardComponent } from './user-manage-security-card';

const originalClientId = environment.googleClientId;
const googleIdentityService = {
    initializeAsync: vi.fn(),
    renderButton: vi.fn(),
};

beforeEach(() => {
    environment.googleClientId = originalClientId;
    googleIdentityService.initializeAsync.mockReset();
    googleIdentityService.renderButton.mockReset();
});

afterEach(() => {
    environment.googleClientId = originalClientId;
});

it('keeps the sign-in panel closed while the Google link is pending', async () => {
    const fixture = await createFixtureAsync(false);
    fixture.componentRef.setInput('isLinkingGoogle', true);
    fixture.componentInstance['toggleGoogle']();
    expect(fixture.componentInstance['googleExpanded']()).toBe(false);
});

describe('UserManageSecurityCardComponent', () => {
    it('shows the linked Google account without initializing another sign-in button', async () => {
        const fixture = await createFixtureAsync(true);

        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('USER_MANAGE.GOOGLE_CONNECTED');
        expect(fixture.componentInstance.email()).toBe('alex@example.com');
        expect(googleIdentityService.initializeAsync).not.toHaveBeenCalled();
    });

    it('renders a Google link button and emits the returned credential', async () => {
        environment.googleClientId = 'client-id';
        let callback: ((credential: string) => void) | undefined;
        googleIdentityService.initializeAsync.mockImplementation((options: { callback: (credential: string) => void }) => {
            callback = options.callback;
        });
        const fixture = await createFixtureAsync(false);
        const emitted = vi.fn();
        fixture.componentInstance.googleCredential.subscribe(emitted);

        expect(googleIdentityService.initializeAsync).not.toHaveBeenCalled();
        await toggleGoogleAsync(fixture);
        callback?.('credential');
        await toggleGoogleAsync(fixture);
        callback?.('late-credential');
        expect(emitted).toHaveBeenCalledOnce();

        expect(googleIdentityService.renderButton).toHaveBeenCalled();
        expect(emitted).toHaveBeenCalledWith('credential');
    });

    it('emits a password change request from the security section', async () => {
        const fixture = await createFixtureAsync(true);
        const emitted = vi.fn();
        fixture.componentInstance.passwordChange.subscribe(emitted);

        const method = (fixture.nativeElement as HTMLElement).querySelector('fd-user-manage-password-method');
        const button = method?.querySelector('button');
        expect(button?.textContent).toContain('USER_MANAGE.CHANGE_PASSWORD_ACTION');
        expect(button?.getAttribute('aria-label')).toBe('USER_MANAGE.CHANGE_PASSWORD');
        expect(method?.querySelector('p')).toBeNull();
        button?.click();

        expect(emitted).toHaveBeenCalledOnce();
    });

    it('shows the unset status and switches to change after the first password is saved', async () => {
        const fixture = await createFixtureAsync(false);
        fixture.componentRef.setInput('hasPassword', false);
        fixture.detectChanges();
        const method = (fixture.nativeElement as HTMLElement).querySelector('fd-user-manage-password-method');
        expect(method?.querySelector('p')?.textContent).toContain('USER_MANAGE.SET_PASSWORD_DESCRIPTION');
        expect(method?.querySelector('button')?.textContent).toContain('USER_MANAGE.SET_PASSWORD_ACTION');
        expect(method?.querySelector('button')?.getAttribute('aria-label')).toBe('USER_MANAGE.SET_PASSWORD');
        fixture.componentRef.setInput('hasPassword', true);
        fixture.detectChanges();
        expect(method?.querySelector('p')).toBeNull();
        expect(method?.querySelector('button')?.textContent).toContain('USER_MANAGE.CHANGE_PASSWORD_ACTION');
    });

    it('does not offer password setup before a confirmed email exists', async () => {
        const fixture = await createFixtureAsync(false);
        fixture.componentRef.setInput('hasPassword', false);
        fixture.componentRef.setInput('canUsePassword', false);
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('USER_MANAGE.PASSWORD_EMAIL_REQUIRED');
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-user-manage-password-method button')).toBeNull();
    });
});

describe('Telegram connection', () => {
    it('opens the Telegram linking page immediately from Connect', async () => {
        const fixture = await createFixtureAsync(false);
        const router = TestBed.inject(Router);
        const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
        const connect = (fixture.nativeElement as HTMLElement).querySelector('fd-user-manage-telegram-connection button');
        if (!(connect instanceof HTMLButtonElement)) {
            throw new Error('Expected a Telegram connection button');
        }
        connect.click();
        expect(navigate).toHaveBeenCalledOnce();
        expect(navigate.mock.calls[0]?.[0].toString()).toBe('/auth/telegram');
    });

    it('offers the configured bot link and emits disconnect from the Telegram card', async () => {
        const fixture = await createFixtureAsync(true);
        fixture.componentRef.setInput('hasTelegramIdentity', true);
        fixture.componentRef.setInput('canUnlinkTelegram', true);
        const disconnect = vi.fn();
        fixture.componentInstance.telegramUnlink.subscribe(disconnect);
        fixture.detectChanges();
        const card = (fixture.nativeElement as HTMLElement).querySelector('fd-user-manage-telegram-connection');
        expect(card?.querySelector('a')?.getAttribute('href')).toBe(`https://t.me/${environment.telegramBotUsername}`);
        card?.querySelector<HTMLButtonElement>('button')?.click();
        expect(disconnect).toHaveBeenCalledOnce();
    });

    it('shows the last-login explanation and unlink error beside the disabled action', async () => {
        const fixture = await createFixtureAsync(false);
        fixture.componentRef.setInput('hasTelegramIdentity', true);
        fixture.componentRef.setInput('telegramUnlinkError', 'USER_MANAGE.TELEGRAM_UNLINK_ERROR');
        fixture.detectChanges();
        const card = (fixture.nativeElement as HTMLElement).querySelector('fd-user-manage-telegram-connection');
        expect(card?.querySelector<HTMLButtonElement>('button')?.disabled).toBe(true);
        expect(card?.textContent).toContain('USER_MANAGE.TELEGRAM_BACKUP_REQUIRED');
        expect(card?.querySelector('[role="alert"]')?.textContent).toContain('USER_MANAGE.TELEGRAM_UNLINK_ERROR');
    });
});

describe('Active sessions', () => {
    it('formats session timestamps in the selected language and updates them when the language changes', async () => {
        await verifySessionDateLocalesAsync();
    });

    it('distinguishes sessions on identical devices and describes each sign-out button with its own session', async () => {
        const rows: ActiveSession[] = (['browser', 'telegram-mini-app', 'admin', 'other'] as const).map(sessionKind => ({
            id: entityId<'refresh-token-session'>(sessionKind),
            sessionKind,
            isCurrent: sessionKind === 'browser',
            authProvider: 'password',
            browser: 'Chrome',
            operatingSystem: 'Android',
            deviceType: 'Mobile',
            createdAtUtc: utcInstant('2026-12-10T10:34:21Z'),
            lastActiveAtUtc: utcInstant('2026-12-20T05:01:57Z'),
        }));
        const fixture = await createFixtureAsync(true, { getAll: () => of(rows), revoke: () => of(undefined) });
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.user-manage__sessions')).toBeNull();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { USER_MANAGE: { ACTIVE_SESSIONS_MORE: '{{device}} and {{count}} more' } });
        await firstValueFrom(translate.use('en'));
        fixture.detectChanges();
        expect(host.querySelector('fd-user-manage-active-sessions')?.textContent).toContain('Chrome · Android and 3 more');
        openSessions(fixture);
        const sessions = Array.from(host.querySelectorAll('.user-manage__session'));
        const labels = ['BROWSER', 'TELEGRAM_MINI_APP', 'ADMIN', 'OTHER'];
        expect(sessions).toHaveLength(rows.length);
        expect(host.querySelectorAll('.user-manage__session button')).toHaveLength(rows.filter(row => !row.isCurrent).length);
        for (const [index, session] of sessions.entries()) {
            expect(session.textContent).toContain(`USER_MANAGE.SESSION_${requiredItem(labels, index)}`);
            const icon = session.querySelector('summary [role="img"]');
            expect(icon?.getAttribute('aria-label')).toBe('USER_MANAGE.SESSION_MOBILE');
            expect(session.textContent).not.toContain('USER_MANAGE.SESSION_MOBILE');
            expect(session.textContent).not.toContain('Mobile');
            if (requiredItem(rows, index).isCurrent) {
                expect(session.textContent).toContain('USER_MANAGE.CURRENT_SESSION');
                expect(session.querySelector('button')).toBeNull();
                continue;
            }
            const description = session.querySelector('details');
            expect(description?.open).toBe(false);
            const button = session.querySelector('button');
            expect(button).toBeInstanceOf(HTMLButtonElement);
            expect(button?.getAttribute('aria-describedby')).toBe(description?.id);
        }
    });

    it.each([
        ['Mobile', 'smartphone', 'SESSION_MOBILE'],
        ['Desktop', 'desktop_windows', 'SESSION_DESKTOP'],
        ['Tablet', 'tablet', 'SESSION_TABLET'],
        ['Other', 'devices', 'UNKNOWN_DEVICE'],
        [null, 'devices', 'UNKNOWN_DEVICE'],
    ] as const)('shows the correct accessible icon for device type %s', async (deviceType, glyph, label) => {
        const [current] = sessionPair();
        const session: ActiveSession = { ...current, deviceType };
        const fixture = await createFixtureAsync(true, { getAll: () => of([session]), revoke: () => of(undefined) });
        openSessions(fixture);
        const row = (fixture.nativeElement as HTMLElement).querySelector('.user-manage__session');
        const icon = row?.querySelector('[role="img"]');
        expect(icon?.textContent.trim()).toBe(glyph);
        expect(icon?.getAttribute('aria-label')).toBe(`USER_MANAGE.${label}`);
        expect(icon?.getAttribute('title')).toBe(`USER_MANAGE.${label}`);
        expect(row?.textContent).not.toContain(`USER_MANAGE.${label}`);
    });
});

describe('Session revocation safeguards', () => {
    it.each([null, ' '])('names a session with missing browser and OS (%s) and ignores confirmation after cancellation', async browser => {
        const [, other] = sessionPair();
        const session: ActiveSession = { ...other, browser, operatingSystem: browser, sessionKind: 'telegram-mini-app' };
        const api = { getAll: vi.fn(() => of([session])), revoke: vi.fn(() => of(undefined)) };
        const fixture = await createFixtureAsync(true, api);
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('fd-user-manage-active-sessions')?.textContent).toContain(
            'USER_MANAGE.UNKNOWN_BROWSER · USER_MANAGE.UNKNOWN_DEVICE',
        );
        const section = openSessions(fixture);
        const translate = vi.spyOn(TestBed.inject(TranslateService), 'instant');
        sessionButton(section, 'USER_MANAGE.REVOKE_SESSION').click();
        fixture.detectChanges();
        expect(translate).toHaveBeenCalledWith('USER_MANAGE.REVOKE_SESSION_CONFIRM', {
            device: 'USER_MANAGE.UNKNOWN_BROWSER · USER_MANAGE.UNKNOWN_DEVICE · USER_MANAGE.SESSION_TELEGRAM_MINI_APP',
        });
        sessionButton(section, 'COMMON.CANCEL').click();
        confirmSessionAction(section);
        expect(api.revoke).not.toHaveBeenCalled();
    });

    it('does not send a revocation for a session that ended before the user confirmed', async () => {
        const sessions = sessionPair();
        const api = { getAll: vi.fn(() => of(sessions)), revoke: vi.fn(() => of(undefined)) };
        const fixture = await createFixtureAsync(true, api);
        const section = openSessions(fixture);
        sessionButton(section, 'USER_MANAGE.REVOKE_SESSION').click();
        fixture.detectChanges();
        sessions.pop();
        confirmSessionAction(section);
        expect(api.revoke).not.toHaveBeenCalled();
    });
});

describe('Session revocation', () => {
    it('keeps known sessions after a failed revoke and recovers through a scoped retry', async () => {
        await verifySessionRecoveryUiAsync();
    });

    it('confirms ending other sessions and returns to an up-to-date overview without refetching', async () => {
        const [current, other] = sessionPair();
        const api = {
            getAll: vi.fn(() => of([other, current])),
            revoke: vi.fn(() => of(undefined)),
            revokeOthers: vi.fn(() => of(undefined)),
        };
        const fixture = await createFixtureAsync(true, api);
        const host = fixture.nativeElement as HTMLElement;
        const section = openSessions(fixture);
        sessionButton(section, 'USER_MANAGE.REVOKE_OTHER_SESSIONS').click();
        fixture.detectChanges();
        expect(section.textContent).toContain('USER_MANAGE.REVOKE_OTHER_SESSIONS_CONFIRM');
        sessionButton(section, 'COMMON.CANCEL').click();
        fixture.detectChanges();
        expect(section.querySelector('[data-testid="session-confirm"]')).toBeNull();
        expect(api.revokeOthers).not.toHaveBeenCalled();

        sessionButton(section, 'USER_MANAGE.REVOKE_OTHER_SESSIONS').click();
        fixture.detectChanges();
        confirmSessionAction(section);
        fixture.detectChanges();
        expect(api.revokeOthers).toHaveBeenCalledOnce();
        expect(api.revoke).not.toHaveBeenCalled();
        expect(section.querySelectorAll('.user-manage__session')).toHaveLength(1);
        expect(section.textContent).not.toContain('USER_MANAGE.REVOKE_OTHER_SESSIONS');
        const back = host.querySelector('[data-testid="security-back"] button');
        if (!(back instanceof HTMLButtonElement)) {
            throw new Error('Missing security back button');
        }
        back.click();
        fixture.detectChanges();
        expect(host.querySelector('fd-user-manage-active-sessions')?.textContent).toContain('Edge · Windows');
        expect(api.getAll).toHaveBeenCalledOnce();
    });
});

it.each([undefined, 'https://example.com'])('keeps Telegram unlink available without a valid bot username (%s)', async username => {
    const previous = environment.telegramBotUsername;
    onTestFinished(() => {
        environment.telegramBotUsername = previous;
    });
    environment.telegramBotUsername = username;
    const fixture = await createFixtureAsync(true);
    fixture.componentRef.setInput('hasTelegramIdentity', true);
    fixture.componentRef.setInput('canUnlinkTelegram', true);
    fixture.detectChanges();

    const card = (fixture.nativeElement as HTMLElement).querySelector('fd-user-manage-telegram-connection');
    expect(card?.querySelector('a')).toBeNull();
    expect(card?.querySelector('button')?.disabled).toBe(false);
});

async function toggleGoogleAsync(fixture: ComponentFixture<UserManageSecurityCardComponent>): Promise<void> {
    const host = fixture.nativeElement as HTMLElement;
    const button = host.querySelector('[data-testid="google-link"] button');
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error('Expected Google connect control');
    }
    button.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}
describe('Profile Google connection startup', () => {
    it('keeps the password action available when Google is unconfigured', async () => {
        environment.googleClientId = undefined;
        const fixture = await createFixtureAsync(false);
        await toggleGoogleAsync(fixture);
        const host = fixture.nativeElement as HTMLElement;

        expect(host.querySelector('.user-manage__method-actions [role="status"]')?.textContent).toContain('USER_MANAGE.GOOGLE_UNAVAILABLE');
        expect(host.querySelector('fd-user-manage-password-method button')).not.toBeNull();
        expect(googleIdentityService.initializeAsync).not.toHaveBeenCalled();
        expect(googleIdentityService.renderButton).not.toHaveBeenCalled();
    });

    it('shows the unavailable state after the configured Google SDK fails to initialize', async () => {
        environment.googleClientId = 'configured-client';
        googleIdentityService.initializeAsync.mockRejectedValueOnce(new Error('Identity SDK unavailable'));
        const fixture = await createFixtureAsync(false);
        await toggleGoogleAsync(fixture);
        const host = fixture.nativeElement as HTMLElement;
        const status = host.querySelector('.user-manage__method-actions [role="status"]');

        expect(googleIdentityService.initializeAsync).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ clientId: 'configured-client' }),
        );
        expect(status?.textContent).toContain('USER_MANAGE.GOOGLE_UNAVAILABLE');
        expect(status?.textContent).not.toContain('USER_MANAGE.GOOGLE_LOADING');
        expect(googleIdentityService.renderButton).not.toHaveBeenCalled();
    });

    it('re-renders the connect button in the chosen locale until the account is linked', async () => {
        environment.googleClientId = 'configured-client';
        googleIdentityService.initializeAsync.mockResolvedValue(undefined);
        const fixture = await createFixtureAsync(false);
        await toggleGoogleAsync(fixture);
        const host = fixture.nativeElement as HTMLElement;
        const target = host.querySelector('.user-manage__google-button');
        expect(target).not.toBeNull();

        const translate = TestBed.inject(TranslateService);
        await firstValueFrom(translate.use('en'));
        fixture.detectChanges();
        expect(googleIdentityService.renderButton).toHaveBeenLastCalledWith(target, 'filled_blue', 'en');

        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();
        expect(googleIdentityService.renderButton).toHaveBeenLastCalledWith(target, 'filled_blue', 'ru');
        expect(googleIdentityService.initializeAsync).toHaveBeenCalledOnce();

        fixture.componentRef.setInput('hasGoogleIdentity', true);
        fixture.detectChanges();
        expect(host.querySelector('.user-manage__google-button')).toBeNull();
        expect(host.textContent).toContain('USER_MANAGE.GOOGLE_CONNECTED_AS');
    });
});
async function verifySessionDateLocalesAsync(): Promise<void> {
    registerLocaleData(localeRu);
    const signIn = utcInstant('2026-09-20T08:30:00Z');
    const timestamp = utcInstant('2026-10-02T19:37:23Z');
    const session: ActiveSession = {
        id: entityId<'refresh-token-session'>('current-session'),
        isCurrent: true,
        sessionKind: 'browser',
        authProvider: 'password',
        browser: 'Edge',
        operatingSystem: 'Windows',
        deviceType: 'Desktop',
        createdAtUtc: signIn,
        lastActiveAtUtc: timestamp,
    };
    const fixture = await createFixtureAsync(true, { getAll: () => of([session]), revoke: () => of(undefined) });
    const panel = openSessions(fixture);
    const summary = panel.querySelector('summary');
    if (!(summary instanceof HTMLElement)) {
        throw new Error('Missing session details control');
    }
    expect(panel.querySelector('details')?.open).toBe(false);
    summary.click();
    expect(panel.querySelector('details')?.open).toBe(true);
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { USER_MANAGE: { SESSION_DESKTOP: 'Computer' } });
    translate.setTranslation('ru', { USER_MANAGE: { SESSION_DESKTOP: 'Компьютер' } });

    for (const language of ['ru', 'en', 'ru']) {
        await firstValueFrom(translate.use(language));
        fixture.detectChanges();
        const description = panel.querySelector('.user-manage__session-details');
        if (!(description instanceof HTMLElement)) {
            throw new Error('Missing session metadata');
        }
        expect(panel.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(language === 'ru' ? 'Компьютер' : 'Computer');
        expect(description.textContent).toContain('USER_MANAGE.SESSION_SIGNED_IN');
        expect(description.textContent).toContain('USER_MANAGE.SESSION_LAST_ACTIVE');
        const times = Array.from(description.querySelectorAll('time'));
        expect(times.map(time => time.dateTime)).toEqual([signIn, timestamp]);
        expect(times.map(time => time.textContent.trim())).toEqual([
            formatDate(signIn, 'medium', language),
            formatDate(timestamp, 'medium', language),
        ]);
    }
}

function sessionPair(): [ActiveSession, ActiveSession] {
    const timestamp = utcInstant('2026-10-02T19:37:23Z');
    const currentSession: ActiveSession = {
        id: entityId<'refresh-token-session'>('current'),
        isCurrent: true,
        sessionKind: 'browser',
        authProvider: 'password',
        browser: 'Edge',
        operatingSystem: 'Windows',
        deviceType: 'Desktop',
        createdAtUtc: timestamp,
        lastActiveAtUtc: timestamp,
    };
    const otherSession: ActiveSession = {
        ...currentSession,
        id: entityId<'refresh-token-session'>('other'),
        browser: 'Firefox',
        isCurrent: false,
    };
    return [currentSession, otherSession];
}

async function verifySessionRecoveryUiAsync(): Promise<void> {
    const [currentSession, otherSession] = sessionPair();
    const retry = new Subject<ActiveSession[]>();
    const revocation = new Subject<void>();
    const api = {
        getAll: vi
            .fn<ActiveSessionsService['getAll']>()
            .mockReturnValueOnce(of([currentSession, otherSession]))
            .mockReturnValueOnce(retry),
        revoke: vi.fn<ActiveSessionsService['revoke']>().mockReturnValueOnce(revocation),
    };
    const fixture = await createFixtureAsync(true, api);
    const section = openSessions(fixture);

    const revoke = sessionButton(section, 'USER_MANAGE.REVOKE_SESSION');
    revoke.click();
    fixture.detectChanges();
    expect(api.revoke).not.toHaveBeenCalled();
    expect(section.textContent).toContain('USER_MANAGE.REVOKE_SESSION_CONFIRM');
    confirmSessionAction(section);
    fixture.detectChanges();
    expect(revoke.disabled).toBe(true);
    revoke.click();
    expect(api.revoke).toHaveBeenCalledExactlyOnceWith(otherSession.id);
    revocation.error(new Error('Session revoke failed'));
    fixture.detectChanges();

    expect(section.querySelectorAll('.user-manage__session')).toHaveLength(2);
    expect(section.querySelector('[role="alert"]')?.textContent).toContain('USER_MANAGE.ACTIVE_SESSIONS_REVOKE_ERROR');
    sessionButton(section, 'USER_MANAGE.ACTIVE_SESSIONS_RELOAD').click();
    fixture.detectChanges();

    expect(api.getAll).toHaveBeenCalledTimes(2);
    expect(section.querySelectorAll('.user-manage__session')).toHaveLength(2);
    expect(section.querySelector('[role="status"]')?.textContent).toContain('USER_MANAGE.ACTIVE_SESSIONS_LOADING');
    const buttons = Array.from(section.querySelectorAll('button'));
    expect(buttons).toHaveLength(2);
    expect(buttons.every(button => button.disabled)).toBe(true);

    retry.next([currentSession]);
    retry.complete();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(section.querySelectorAll('.user-manage__session')).toHaveLength(1);
    expect(section.textContent).toContain('Edge');
    expect(section.textContent).not.toContain('Firefox');
    expect(section.querySelector('[role="alert"]')).toBeNull();
    expect(api.revoke).toHaveBeenCalledOnce();
}

function openSessions(fixture: ComponentFixture<UserManageSecurityCardComponent>): HTMLElement {
    const host = fixture.nativeElement as HTMLElement;
    const trigger = host.querySelector('fd-user-manage-active-sessions fd-user-manage-security-link button');
    if (!(trigger instanceof HTMLButtonElement)) {
        throw new Error('Missing active sessions link');
    }
    trigger.click();
    fixture.detectChanges();
    const section = host.querySelector('.user-manage__sessions');
    if (!(section instanceof HTMLElement)) {
        throw new Error('Expected the rendered active sessions');
    }
    return section;
}

function confirmSessionAction(section: Element): void {
    const confirm = section.querySelector('[data-testid="session-confirm"] button');
    if (!(confirm instanceof HTMLButtonElement)) {
        throw new Error('Missing session confirmation action');
    }
    confirm.click();
}

function sessionButton(section: Element, label: string): HTMLButtonElement {
    const button = Array.from(section.querySelectorAll('button')).find(candidate => candidate.textContent.trim() === label);
    if (button === undefined) {
        throw new Error(`Expected the active session action ${label}`);
    }
    return button;
}

async function createFixtureAsync(
    hasGoogleIdentity: boolean,
    sessionApi: Pick<ActiveSessionsService, 'getAll' | 'revoke'> = emptySessionsApi,
): Promise<ComponentFixture<UserManageSecurityCardComponent>> {
    const testingModule = TestBed.configureTestingModule({
        imports: [UserManageSecurityCardComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            { provide: FacebookAuthorizationService, useValue: { status: vi.fn().mockReturnValue(of(false)) } },
            { provide: PasskeyBrowserService, useValue: { canManage: (): boolean => false, isSupported: (): boolean => false } },
            { provide: GoogleIdentityService, useValue: googleIdentityService },
        ],
    });
    testingModule.overrideComponent(UserManageSecurityCardComponent, {
        add: { providers: [{ provide: ActiveSessionsService, useValue: sessionApi }] },
    });
    await testingModule.compileComponents();

    const fixture = TestBed.createComponent(UserManageSecurityCardComponent);
    fixture.componentRef.setInput('email', 'alex@example.com');
    fixture.componentRef.setInput('hasGoogleIdentity', hasGoogleIdentity);
    fixture.componentRef.setInput('isLinkingGoogle', false);
    fixture.componentRef.setInput('hasPassword', true);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
}

const emptySessionsApi: Pick<ActiveSessionsService, 'getAll' | 'revoke'> = {
    getAll: () => of([]),
    revoke: () => of(undefined),
};
