import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { AuthService } from '../../services/auth.service';
import { FeatureAccessService } from '../../shared/api/feature-access.service';
import type { AssistantStateHttpResponse } from '../../shared/api/sdk/generated/model/assistant-state-http-response';
import { BrowserStorageService } from '../../shared/platform/browser-storage.service';
import { ViewportService } from '../../shared/platform/viewport.service';
import { QuickMealService } from '../meals/contracts/quick-meal';
import { AssistantChatComponent } from './components/assistant-chat';
import { AssistantComposerComponent } from './components/assistant-composer';
import { AssistantExperimentComponent } from './components/assistant-experiment';
import { AssistantMemoryComponent } from './components/assistant-memory';
import { AssistantSettingsComponent } from './components/assistant-settings';
import { ASSISTANT_AVAILABLE } from './contracts/assistant-availability';
import { NutritionAssistantFacade } from './lib/nutrition-assistant.facade';
import { MEMORY_LIMIT } from './models/nutrition-assistant.data';
import routes from './nutrition-assistant.routes';

const API = environment.apiUrls.nutritionAssistant;
const PAGE = '/nutrition-assistant';
const UPDATED_REVISION = 9;
const REPORT = '680eb234-b75a-4626-98fc-e8beeead4571';
const SETTINGS = {
    accepted: true,
    revision: 3,
    diaryDays: 0,
    includeGoals: false,
    memoryEnabled: false,
    initiativeMode: 'off',
    language: 'en',
} as const;
const RESPONSE = {
    enabled: true,
    diaryEnabled: true,
    memoryEnabled: true,
    initiativesEnabled: true,
    actionsEnabled: true,
    canChat: true,
    revision: 3,
    settings: SETTINGS,
    remaining: 63,
    dailyRemaining: 9,
    resetsAtUtc: '2027-01-11T00:00:00Z',
    messages: [],
    memories: [],
    experiment: null,
    initiative: null,
} satisfies AssistantStateHttpResponse;
const ANSWER = {
    id: '6921a7f4-bd52-4092-9f84-44a2fc481258',
    role: 'assistant',
    text: 'A <b>simple</b> idea',
    diaryDays: 0,
    createdAtUtc: '2027-01-05T13:41:00Z',
};

function post(path: string): TestRequest {
    return TestBed.inject(HttpTestingController).expectOne({ method: 'POST', url: `${API}/${path}` });
}

function button(page: HTMLElement, key: string): HTMLButtonElement {
    const result = Array.from(page.querySelectorAll('button')).find(item => item.textContent.includes(`NUTRITION_ASSISTANT.${key}`));
    if (result === undefined) {
        throw new Error(`Missing assistant button ${key}`);
    }
    return result;
}

type AssistantFixture = {
    session: WritableSignal<string>;
    available: WritableSignal<boolean>;
    pending: WritableSignal<boolean>;
    mobile: WritableSignal<boolean>;
    owner: WritableSignal<string>;
    http: HttpTestingController;
    harness: RouterTestingHarness;
    page: HTMLElement;
    vm: NutritionAssistantFacade;
    draw: () => void;
};

function operationId(request: TestRequest): string {
    const value: unknown = request.request.body;
    if (typeof value === 'object' && value !== null && 'operationId' in value && typeof value.operationId === 'string') {
        return value.operationId;
    }
    throw new Error('Expected an operation id');
}

async function openAsync(initial: AssistantStateHttpResponse = RESPONSE, url = PAGE): Promise<AssistantFixture> {
    const owner = signal('owner');
    const session = signal('session');
    const available = signal(true);
    const pending = signal(false);
    const refresh = (): void => {
        pending.set(true);
        available.set(false);
    };
    const mobile = signal(false);
    TestBed.configureTestingModule({
        providers: [
            provideRouter([{ path: 'nutrition-assistant', children: routes }]),
            provideHttpClient(),
            provideHttpClientTesting(),
            provideTranslateTesting(),
            {
                provide: AuthService,
                useValue: { getUserId: owner, getSessionKey: session, isPremium: signal(true), isAuthenticated: signal(true) },
            },
            { provide: QuickMealService, useValue: { hasItems: signal(false) } },
            { provide: ASSISTANT_AVAILABLE, useValue: available },
            { provide: FeatureAccessService, useValue: { pending, refresh } },
            { provide: ViewportService, useValue: { isMobile: mobile } },
        ],
    });
    await firstValueFrom(TestBed.inject(TranslateService).use('en'));
    const harness = await RouterTestingHarness.create(url);
    const page = harness.routeNativeElement;
    const vm = harness.routeDebugElement?.injector.get(NutritionAssistantFacade);
    if (page === null || vm === undefined) {
        throw new Error('Missing nutrition assistant route');
    }
    const http = TestBed.inject(HttpTestingController);
    function draw(): void {
        TestBed.tick();
        harness.detectChanges();
    }
    draw();
    http.expectOne({ method: 'GET', url: API }).flush(initial);
    await harness.fixture.whenStable();
    draw();
    return { http, owner, page, vm, draw, harness, mobile, session, available, pending };
}

afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
});

describe('Assistant rollout and session changes', () => {
    it('hides the chat while rechecking access and discards the draft only after revocation', async () => {
        const { vm, http, page, draw, available, pending } = await openAsync({ ...RESPONSE, messages: [ANSWER] });
        vm.draft.set({ text: 'Private', onceDiaryDays: 7, attachReport: false });
        TestBed.inject(FeatureAccessService).refresh();
        draw();
        expect(vm.state()).toBeNull();
        expect(page.querySelector('fd-assistant-chat')).toBeNull();
        available.set(true);
        pending.set(false);
        draw();
        expect(vm.draft().text).toBe('Private');
        expect(vm.state()?.messages).toHaveLength(1);
        available.set(false);
        draw();
        expect(vm.state()).toBeNull();
        expect(vm.draft().text).toBe('');
        expect(page.textContent).toContain('NUTRITION_ASSISTANT.DISABLED');
        vm.send();
        http.expectNone(API);
        http.expectNone(`${API}/messages`);
    });

    it('refreshes the rollout on a forbidden write without requesting the chat again before access is granted', async () => {
        const { vm, http, draw, pending, available } = await openAsync();
        vm.draft.set({ text: 'Private', onceDiaryDays: 0, attachReport: false });
        vm.send();
        post('messages').flush(null, { status: HTTP_STATUS.Forbidden, statusText: 'Forbidden' });
        draw();
        expect(pending()).toBe(true);
        expect(vm.state()).toBeNull();
        expect(vm.draft().text).toBe('');
        http.expectNone(API);
        available.set(true);
        pending.set(false);
        draw();
        http.expectOne(API).flush(RESPONSE);
        http.expectNone(`${API}/messages`);
    });

    it('refreshes the rollout once after a forbidden read and never retries a denied request', async () => {
        const { vm, http, draw, pending, page } = await openAsync();
        vm.refresh();
        draw();
        http.expectOne(API).flush(null, { status: HTTP_STATUS.Forbidden, statusText: 'Forbidden' });
        draw();
        expect(pending()).toBe(true);
        pending.set(false);
        draw();
        expect(page.textContent).toContain('NUTRITION_ASSISTANT.DISABLED');
        http.expectNone(API);
    });

    it('waits for the new session even when the same account signs in again and rejects late responses', async () => {
        const { vm, http, draw, session, available, pending, harness } = await openAsync();
        vm.draft.set({ text: 'Private', onceDiaryDays: 7, attachReport: false });
        vm.send();
        const previous = post('messages');
        session.set('another');
        TestBed.inject(FeatureAccessService).refresh();
        draw();
        expect(vm.draft().text).toBe('');
        http.expectNone(API);
        available.set(true);
        pending.set(false);
        draw();
        http.expectOne(API).flush(RESPONSE);
        previous.flush({ ...RESPONSE, messages: [ANSWER] });
        await harness.fixture.whenStable();
        draw();
        expect(vm.state()?.messages).toEqual([]);
    });
});

describe('Nutrition assistant route', () => {
    it('opens settings for the privacy link without locking the user out of other panels', async () => {
        const { page, draw, harness, vm } = await openAsync(RESPONSE, `${PAGE}?section=settings`);
        expect(page.querySelector('fd-assistant-settings')).toBeInstanceOf(HTMLElement);
        expect(page.querySelector('fd-assistant-chat')).toBeNull();

        button(page, 'CHAT').click();
        draw();
        expect(page.querySelector('fd-assistant-chat')).toBeInstanceOf(HTMLElement);
        await harness.navigateByUrl(`${PAGE}?report=${REPORT}`);
        expect(vm.report()).toBe(REPORT);
        expect(page.querySelector('fd-assistant-chat')).toBeInstanceOf(HTMLElement);

        await harness.navigateByUrl(`${PAGE}?section=settings`);
        expect(page.querySelector('fd-assistant-settings')).toBeInstanceOf(HTMLElement);
        expect(vm.report()).toBeNull();
    });

    it('requires explicit consent to the displayed notice and keeps chat-only defaults', async () => {
        const settings = { ...SETTINGS, accepted: false, noticeVersion: 'nutrition-assistant-v3' };
        const { page, draw, http } = await openAsync({ ...RESPONSE, settings });
        expect(page.textContent).toContain('NUTRITION_ASSISTANT.SAFETY');
        expect(button(page, 'START').disabled).toBe(true);
        expect(page.querySelector('fd-assistant-composer')).toBeNull();
        http.expectNone(request => request.method === 'POST');
        const consent = Array.from(page.querySelectorAll('fd-ui-checkbox')).find(item =>
            item.textContent.includes('NUTRITION_ASSISTANT.ACCEPT'),
        );
        consent?.querySelector('input')?.click();
        draw();
        button(page, 'START').click();
        const save = post('settings');
        expect(save.request.body).toEqual({ ...SETTINGS, noticeVersion: 'nutrition-assistant-v2' });
        save.flush(RESPONSE);
        draw();
        expect(page.querySelector('fd-assistant-composer')).not.toBeNull();
        http.expectNone(`${API}/messages`);
    });

    it('shows the diary disclosure only after choosing analysis, even when a previous grant has expired', async () => {
        const { page, draw, http } = await openAsync({ ...RESPONSE, settings: { ...SETTINGS, accepted: false, diaryDays: 28 } });
        const preview = (): string[] => Array.from(page.querySelectorAll('.preview span:not([hidden])'), item => item.textContent.trim());
        expect(preview()).not.toContain('NUTRITION_ASSISTANT.DIARY_TRANSFER');
        button(page, 'ANALYSIS').click();
        draw();
        expect(preview()).toContain('NUTRITION_ASSISTANT.DIARY_TRANSFER');
        expect(button(page, 'START').disabled).toBe(true);
        http.expectNone(request => request.method === 'POST');
    });

    it('requests a report only on explicit send and resets one-time access', async () => {
        const { vm, http, harness, draw } = await openAsync(RESPONSE, `${PAGE}?report=${REPORT}`);
        expect(vm.draft().attachReport).toBe(false);
        http.expectNone(request => request.method !== 'GET');
        vm.draft.set({ text: '  My week?  ', onceDiaryDays: 0, attachReport: true });
        expect(vm.canSend()).toBe(false);
        vm.draft.update(value => ({ ...value, onceDiaryDays: 7 }));
        vm.send();
        vm.send();
        const message = post('messages');
        expect(operationId(message)).toBeTruthy();
        expect(message.request.body).toMatchObject({
            text: 'My week?',
            reportId: REPORT,
            onceDiaryDays: 7,
            revision: 3,
        });
        message.flush({ ...RESPONSE, messages: [ANSWER], revision: 4 });
        await harness.fixture.whenStable();
        draw();
        expect(vm.draft()).toEqual({ text: '', onceDiaryDays: 0, attachReport: false });
        expect(vm.report()).toBeNull();
        expect(vm.state()?.settings.diaryDays).toBe(0);
    });
});

describe('Assistant privacy controls', () => {
    it('renders plain text and stores a preference only after confirmation', async () => {
        const settings = { ...SETTINGS, memoryEnabled: true };
        const messages = [{ ...ANSWER, suggestedMemory: 'Quick lunches' }];
        const { page, draw, http } = await openAsync({ ...RESPONSE, settings, messages });
        expect(page.querySelector('article p')?.textContent).toBe(ANSWER.text);
        expect(page.querySelector('article b')).toBeNull();
        http.expectNone(`${API}/manage`);
        button(page, 'REMEMBER').click();
        const request = post('manage');
        expect(request.request.body).toEqual({ revision: 3, kind: 'saveMemory', text: 'Quick lunches' });
        request.flush({ ...RESPONSE, settings, messages, revision: 4, memories: [{ id: 'm', text: 'Quick lunches' }] });
        draw();
        expect(page.querySelector('fd-assistant-suggestions')?.textContent).not.toContain('Quick lunches');
    });

    it('allows erasure after chat access expires and asks for confirmation', async () => {
        const { page, vm, draw, http } = await openAsync({ ...RESPONSE, canChat: false, messages: [ANSWER] });
        expect(page.textContent).toContain('NUTRITION_ASSISTANT.ACCESS');
        expect(page.querySelector('a[href="/privacy-settings"]')).not.toBeNull();
        vm.save(SETTINGS);
        http.expectNone(request => request.method === 'POST');
        expect(vm.canSend()).toBe(false);
        vm.panel.set('memory');
        draw();
        button(page, 'ERASE').click();
        draw();
        http.expectNone(`${API}/manage`);
        expect(page.textContent).toContain('NUTRITION_ASSISTANT.ERASE_HELP');
        button(page, 'ERASE').click();
        const request = post('manage');
        expect(request.request.body).toEqual({ revision: 3, kind: 'eraseAll' });
        request.flush({ ...RESPONSE, canChat: false, settings: { ...SETTINGS, accepted: false } });
    });

    it('exports saved data locally after consent withdrawal without sending any draft', async () => {
        const { vm, http, page, draw } = await openAsync({
            ...RESPONSE,
            canChat: false,
            settings: { ...SETTINGS, accepted: false },
            messages: [ANSWER],
        });
        vm.panel.set('memory');
        draw();
        const create = vi.fn(() => 'blob:private');
        const revoke = vi.fn();
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
        class LocalUrl extends URL {
            public static override createObjectURL = create;
            public static override revokeObjectURL = revoke;
        }
        vi.stubGlobal('URL', LocalUrl);
        try {
            button(page, 'EXPORT').click();
            expect(create).toHaveBeenCalledWith(expect.any(Blob));
            expect(click).toHaveBeenCalledOnce();
            expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:private');
            http.expectNone(() => true);
        } finally {
            click.mockRestore();
            vi.unstubAllGlobals();
        }
    });
});

describe('Assistant feature switches', () => {
    it('requires a review after a data source becomes unavailable and prevents attaching a diary', async () => {
        const { vm, page, http, draw } = await openAsync({
            ...RESPONSE,
            diaryEnabled: false,
            memoryEnabled: false,
            initiativesEnabled: false,
            actionsEnabled: false,
            settings: { ...SETTINGS, diaryDays: 28, includeGoals: true, memoryEnabled: true, initiativeMode: 'weekly' },
        });
        expect(vm.canChat()).toBe(false);
        expect(vm.reviewRequired()).toBe(true);
        button(page, 'SAVE').click();
        const update = post('settings');
        expect(update.request.body).toEqual({ ...SETTINGS, noticeVersion: 'nutrition-assistant-v2' });
        update.flush({ ...RESPONSE, diaryEnabled: false, memoryEnabled: false, initiativesEnabled: false, actionsEnabled: false });
        draw();
        expect(vm.canChat()).toBe(true);
        vm.draft.set({ text: 'test', onceDiaryDays: 7, attachReport: false });
        vm.send();
        http.expectNone(request => request.method === 'POST');
    });

    it('keeps a disabled assistant out of the chat', async () => {
        const { page, vm } = await openAsync({ ...RESPONSE, enabled: false });
        expect(vm.canChat()).toBe(false);
        expect(page.textContent).toContain('NUTRITION_ASSISTANT.DISABLED');
        expect(page.querySelector('fd-assistant-settings')).toBeNull();
    });
});

const suggestion = 'What could I pack for lunch?';
const conversation = { ...RESPONSE, messages: [{ ...ANSWER, suggestedReply: suggestion }] };

function messageField(page: HTMLElement): HTMLTextAreaElement {
    const field = page.querySelector('fd-assistant-composer textarea');
    if (!(field instanceof HTMLTextAreaElement)) {
        throw new Error('Missing composer');
    }
    return field;
}

function insertButton(page: HTMLElement): HTMLButtonElement {
    const target = page.querySelector('.insert-hint button');
    if (!(target instanceof HTMLButtonElement)) {
        throw new Error('Missing suggestion button');
    }
    return target;
}

function keydown(field: HTMLTextAreaElement, key: string, options: KeyboardEventInit = {}): boolean {
    return field.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...options }));
}

describe('Assistant keyboard reply hints', () => {
    it('shows a placeholder before focus and lets Tab fill an editable draft without changing one-time access', async () => {
        const { page, vm, draw, http } = await openAsync(conversation);
        const field = messageField(page);
        expect(field.placeholder).toBe(suggestion);
        expect(field.value).toBe('');
        expect(vm.canSend()).toBe(false);
        vm.draft.update(value => ({ ...value, onceDiaryDays: 7 }));
        draw();
        field.focus();
        expect(keydown(field, 'Tab', { shiftKey: true })).toBe(true);
        expect(keydown(field, 'Tab', { isComposing: true })).toBe(true);
        expect(keydown(field, ' ')).toBe(true);
        expect(vm.draft().text).toBe('');
        expect(keydown(field, 'Tab')).toBe(false);
        draw();
        expect(field.value).toBe(suggestion);
        expect(vm.draft()).toEqual({ text: suggestion, onceDiaryDays: 7, attachReport: false });
        expect(page.querySelector('.insert-hint')).toBeNull();
        expect(keydown(field, 'Tab')).toBe(true);
        field.value = 'Instead, suggest a snack.';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        draw();
        expect(vm.draft().text).toBe(field.value);
        http.expectNone(request => request.method === 'POST');
        button(page, 'SEND').click();
        const sent = post('messages');
        expect(sent.request.body).toMatchObject({ text: field.value, onceDiaryDays: 7 });
        sent.flush({ ...RESPONSE, revision: 4, messages: [...conversation.messages, ANSWER] });
        draw();
        expect(page.querySelector('.insert-hint')).toBeNull();
    });

    it('dismisses with Escape and leaves typed content and keyboard traversal alone', async () => {
        const { page, vm, draw, http } = await openAsync(conversation);
        const field = messageField(page);
        insertButton(page);
        field.value = 'My own words';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        draw();
        expect(page.querySelector('.insert-hint')).toBeNull();
        expect(keydown(field, 'Tab')).toBe(true);
        expect(vm.draft().text).toBe('My own words');
        vm.draft.update(value => ({ ...value, text: '' }));
        draw();
        insertButton(page);
        keydown(field, 'Escape');
        draw();
        expect(page.querySelector('.insert-hint')).toBeNull();
        expect(keydown(field, 'Tab')).toBe(true);
        expect(vm.draft().text).toBe('');
        http.expectNone(request => request.method === 'POST');
    });
});

describe('Assistant touch and display preferences', () => {
    it('on mobile inserts only the beginning of a reply and leaves focus in the editor', async () => {
        const { page, mobile, draw, http } = await openAsync({
            ...RESPONSE,
            messages: [{ ...ANSWER, suggestedReply: 'After lunch I…' }],
        });
        mobile.set(true);
        draw();
        const field = messageField(page);
        const host = page.querySelector('fd-assistant-composer');
        if (!(host instanceof HTMLElement)) {
            throw new Error('Missing composer host');
        }
        host.scrollIntoView = vi.fn();
        const insert = insertButton(page);
        expect(insert.getAttribute('aria-label')).toBe('NUTRITION_ASSISTANT.INSERT_REPLY');
        insert.click();
        draw();
        expect(field.value).toBe('After lunch I ');
        expect(field.ownerDocument.activeElement).toBe(field);
        http.expectNone(request => request.method === 'POST');
    });

    it('keeps the local display preference per owner, without renewing consent or clearing context', async () => {
        const { page, vm, draw, http, owner, harness } = await openAsync(conversation);
        const storage = TestBed.inject(BrowserStorageService);
        const write = vi.spyOn(storage, 'setItem');
        try {
            insertButton(page);
            vm.panel.set('settings');
            draw();
            const checkbox = Array.from(page.querySelectorAll('fd-ui-checkbox'))
                .find(control => control.textContent.includes('NUTRITION_ASSISTANT.REPLY_HINTS'))
                ?.querySelector('input');
            if (!(checkbox instanceof HTMLInputElement)) {
                throw new Error('Missing hint preference');
            }
            expect(checkbox.checked).toBe(true);
            checkbox.click();
            draw();
            button(page, 'SAVE').click();
            draw();
            expect(write).toHaveBeenCalledWith('local', 'fd.assistant.replyHints.owner', 'off');
            expect(vm.panel()).toBe('chat');
            expect(page.querySelector('.insert-hint')).toBeNull();
            http.expectNone(request => request.method === 'POST');
            owner.set('another');
            draw();
            http.expectOne(API).flush(conversation);
            await harness.fixture.whenStable();
            draw();
            expect(vm.replyHints()).toBe(true);
            insertButton(page);
        } finally {
            storage.removeItem('local', 'fd.assistant.replyHints.owner');
            write.mockRestore();
        }
    });
});

describe('Assistant request lifecycle', () => {
    it('brings the complete composer into view on mobile focus only', async () => {
        const { page, mobile } = await openAsync();
        const composer = page.querySelector('fd-assistant-composer');
        const field = composer?.querySelector('textarea');
        if (!(composer instanceof HTMLElement) || !(field instanceof HTMLTextAreaElement)) {
            throw new Error('Expected the assistant composer');
        }
        const scroll = vi.fn();
        composer.scrollIntoView = scroll;
        field.focus();
        expect(scroll).not.toHaveBeenCalled();
        field.blur();
        mobile.set(true);
        field.focus();
        expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', inline: 'nearest' });
        field.dispatchEvent(new Event('input', { bubbles: true }));
        expect(scroll).toHaveBeenCalledOnce();
    });

    it('stops sharing all optional data when the user confirms withdrawal', async () => {
        const settings = { ...SETTINGS, memoryEnabled: true, initiativeMode: 'gentle', includeGoals: true, diaryDays: 28 };
        const { page, vm, http, draw } = await openAsync({ ...RESPONSE, settings, messages: [ANSWER] });
        vm.panel.set('settings');
        draw();
        button(page, 'REVOKE').click();
        draw();
        http.expectNone(request => request.method === 'POST');
        button(page, 'REVOKE').click();
        const revoke = post('settings');
        expect(revoke.request.body).toEqual({ ...SETTINGS, accepted: false, noticeVersion: null });
        revoke.flush({ ...RESPONSE, settings: { ...SETTINGS, accepted: false }, messages: [ANSWER] });
        draw();
        expect(vm.canChat()).toBe(false);
        expect(page.querySelector('fd-assistant-composer')).toBeNull();
        expect(vm.state()?.messages).toHaveLength(1);
    });

    it('snoozes a prompt and records a separate experiment only on confirmation', async () => {
        const settings = { ...SETTINGS, memoryEnabled: true, initiativeMode: 'gentle' };
        const messages = [{ ...ANSWER, suggestedExperiment: 'Pack a lunch twice' }];
        const { page, vm, draw, http } = await openAsync({ ...RESPONSE, settings, messages, initiative: 'Review lunch?' });
        http.expectNone(request => request.method === 'POST');
        page.querySelector<HTMLButtonElement>('.invitation button')?.click();
        const dismiss = post('manage');
        expect(dismiss.request.body).toEqual({ revision: 3, kind: 'dismissInitiative' });
        dismiss.flush({ ...RESPONSE, settings, messages, revision: 4 });
        draw();
        expect(page.textContent).not.toContain('Review lunch?');
        button(page, 'TRY').click();
        const start = post('manage');
        expect(start.request.body).toEqual({ revision: 4, kind: 'startExperiment', text: 'Pack a lunch twice' });
        start.flush({
            ...RESPONSE,
            settings,
            messages: [ANSWER],
            experiment: { text: 'Pack a lunch twice', dueDate: '2027-01-12' },
            revision: 5,
        });
        draw();
        expect(vm.state()?.experiment?.dueDate).toBe('2027-01-12');
        http.expectNone(request => request.method === 'POST');
    });
});

describe('Assistant context limits', () => {
    it('keeps the question and one-time scope on a context limit, then sends a shorter period only on request', async () => {
        const { vm, draw, page, http, harness } = await openAsync();
        const draft = { text: '  My lunches?  ', onceDiaryDays: 28, attachReport: false } as const;
        vm.draft.set(draft);
        draw();
        expect(page.querySelector('fd-assistant-composer small:not([hidden])')?.textContent).toContain('NUTRITION_ASSISTANT.ONCE_HELP');
        vm.send();
        const first = post('messages');
        first.flush({ error: 'Assistant.ContextLimit' }, { status: HTTP_STATUS.BadRequest, statusText: 'Bad Request' });
        draw();
        http.expectOne({ method: 'GET', url: API }).flush({ ...RESPONSE, revision: UPDATED_REVISION });
        await harness.fixture.whenStable();
        draw();
        expect(page.querySelector('[role="alert"]')?.textContent).toContain('NUTRITION_ASSISTANT.CONTEXT_WEEK');
        expect(vm.draft()).toEqual(draft);
        expect(vm.state()?.settings.diaryDays).toBe(0);
        http.expectNone(request => request.method === 'POST');
        vm.draft.update(current => ({ ...current, onceDiaryDays: 7 }));
        vm.send();
        const retry = post('messages');
        expect(operationId(retry)).not.toBe(operationId(first));
        expect(retry.request.body).toMatchObject({ text: 'My lunches?', revision: UPDATED_REVISION, onceDiaryDays: 7 });
        retry.flush(RESPONSE);
        expect(vm.problem()).toBeNull();
    });

    it.each([
        { days: 7, key: 'CONTEXT_TODAY' },
        { days: 1, key: 'CONTEXT_SHORTEN' },
        { days: 0, key: 'CONTEXT_SHORTEN' },
    ])('suggests only smaller scopes for an active diary window of $days days', async ({ days, key }) => {
        const state = { ...RESPONSE, settings: { ...SETTINGS, diaryDays: days } };
        const { vm, http, draw, harness } = await openAsync(state);
        vm.draft.update(current => ({ ...current, text: 'Question' }));
        vm.send();
        post('messages').flush({ error: 'Assistant.ContextLimit' }, { status: HTTP_STATUS.BadRequest, statusText: 'Bad Request' });
        draw();
        http.expectOne({ method: 'GET', url: API }).flush(state);
        await harness.fixture.whenStable();
        expect(vm.problem()).toBe(`NUTRITION_ASSISTANT.${key}`);
        expect(vm.draft().text).toBe('Question');
    });

    it('keeps ordinary validation errors separate from the provider context limit', async () => {
        const { vm } = await openAsync();
        vm.draft.update(current => ({ ...current, text: 'Question' }));
        vm.send();
        post('messages').flush({ error: 'Assistant.Invalid' }, { status: HTTP_STATUS.BadRequest, statusText: 'Bad Request' });
        expect(vm.problem()).toBe('NUTRITION_ASSISTANT.CHECK_DATA');
        expect(vm.draft().text).toBe('Question');
    });
});

describe('Assistant delivery and retry', () => {
    it.each([
        { remaining: 0, dailyRemaining: 2 },
        { remaining: 25, dailyRemaining: 0 },
    ])('blocks sends when quota is exhausted %o', async limits => {
        const { vm, page, http } = await openAsync({ ...RESPONSE, ...limits });
        vm.draft.update(draft => ({ ...draft, text: 'Question' }));
        vm.send();
        expect(page.querySelector('fd-assistant-composer textarea')).toBeNull();
        http.expectNone(`${API}/messages`);
    });

    it('preserves the draft and operation on transport failure and uses a new operation for an edited question', async () => {
        const { vm } = await openAsync();
        vm.draft.set({ text: 'Question', onceDiaryDays: 1, attachReport: false });
        vm.send();
        const first = post('messages');
        first.error(new ProgressEvent('error'));
        expect(vm.draft().text).toBe('Question');
        vm.send();
        const retry = post('messages');
        expect(retry.request.body).toEqual(first.request.body);
        retry.error(new ProgressEvent('error'));
        vm.draft.update(draft => ({ ...draft, text: 'Edited question' }));
        vm.send();
        const edited = post('messages');
        expect(operationId(edited)).not.toBe(operationId(first));
        edited.flush(RESPONSE);
    });

    it('reloads after a conflict, preserves the text and never silently resends', async () => {
        const { vm, draw, http, harness } = await openAsync();
        vm.draft.set({ text: 'Question', onceDiaryDays: 7, attachReport: false });
        vm.send();
        post('messages').flush(null, { status: HTTP_STATUS.Conflict, statusText: 'Conflict' });
        draw();
        http.expectOne({ method: 'GET', url: API }).flush({
            ...RESPONSE,
            revision: UPDATED_REVISION,
            settings: { ...SETTINGS, accepted: false },
        });
        await harness.fixture.whenStable();
        draw();
        expect(vm.draft()).toEqual({ text: 'Question', onceDiaryDays: 0, attachReport: false });
        expect(vm.state()?.revision).toBe(UPDATED_REVISION);
        expect(vm.canSend()).toBe(false);
        expect(vm.problem()).toBe('NUTRITION_ASSISTANT.CONFLICT');
        http.expectNone(`${API}/messages`);
    });

    it('drops stale answers and drafts when switching accounts', async () => {
        const { owner, vm, draw, http, harness } = await openAsync();
        vm.draft.set({ text: 'Private', onceDiaryDays: 7, attachReport: false });
        vm.send();
        const previous = post('messages');
        owner.set('other');
        draw();
        expect(vm.draft().text).toBe('');
        http.expectOne({ method: 'GET', url: API }).flush(RESPONSE);
        previous.flush({ ...RESPONSE, messages: [ANSWER] });
        await harness.fixture.whenStable();
        draw();
        expect(vm.state()?.messages).toEqual([]);
    });
});

describe('Assistant memory controls', () => {
    it('trims new preferences, blocks a duplicate write and clears the editor only on success', async () => {
        const settings = { ...SETTINGS, memoryEnabled: true };
        const { vm, harness, draw, page, http } = await openAsync({ ...RESPONSE, settings });
        vm.panel.set('memory');
        draw();
        const editor = harness.fixture.debugElement.query(By.directive(AssistantMemoryComponent)).injector.get(AssistantMemoryComponent);
        editor['save']();
        http.expectNone(request => request.method === 'POST');
        editor['fields'].text().value.set('  No onions  ');
        draw();
        button(page, 'REMEMBER').click();
        const req = post('manage');
        expect(req.request.body).toEqual({ kind: 'saveMemory', revision: 3, text: 'No onions' });
        vm.manage({ kind: 'clearHistory' });
        vm.download();
        expect(editor['canSave']()).toBe(false);
        req.flush({ ...RESPONSE, settings, memories: [{ id: 'a', text: 'No onions' }] });
        draw();
        expect(editor['model']().text).toBe('');
        expect(page.textContent).toContain('No onions');
    });
    it('supports editing at capacity and restores the limit on cancellation', async () => {
        const settings = { ...SETTINGS, memoryEnabled: true };
        const memories = Array.from({ length: MEMORY_LIMIT }, (_, i) => ({ id: String(i), text: `Lunch ${String(i)}` }));
        const { vm, harness, draw, page } = await openAsync({ ...RESPONSE, settings, memories });
        vm.panel.set('memory');
        draw();
        const editor = harness.fixture.debugElement.query(By.directive(AssistantMemoryComponent)).injector.get(AssistantMemoryComponent);
        expect(editor['full']()).toBe(true);
        button(page, 'EDIT').click();
        draw();
        expect(editor['model']().text).toBe('Lunch 0');
        expect(editor['full']()).toBe(false);
        button(page, 'CANCEL').click();
        draw();
        expect(editor['full']()).toBe(true);
        button(page, 'EDIT').click();
        draw();
        editor['fields'].text().value.set('Lunch at noon');
        draw();
        button(page, 'SAVE').click();
        const change = post('manage');
        expect(change.request.body).toMatchObject({ kind: 'saveMemory', text: 'Lunch at noon', id: '0' });
        change.flush({ ...RESPONSE, settings });
        draw();
    });
});
describe('Assistant experiments and navigation', () => {
    it('starts a custom experiment and submits the follow-up separately', async () => {
        const settings = { ...SETTINGS, initiativeMode: 'gentle', memoryEnabled: true };
        const { draw, harness, http } = await openAsync({ ...RESPONSE, settings });
        const editor = harness.fixture.debugElement
            .query(By.directive(AssistantExperimentComponent))
            .injector.get(AssistantExperimentComponent);
        expect(editor['due']()).toBe('');
        editor['save']();
        http.expectNone(request => request.method === 'POST');
        editor['fields'].text().value.set('  Lunch  ');
        editor['save']();
        const start = post('manage');
        expect(start.request.body).toMatchObject({ kind: 'startExperiment', text: 'Lunch' });
        start.flush({ ...RESPONSE, settings, experiment: { text: 'Lunch', dueDate: '2027-01-12' } });
        draw();
        expect(editor['due']()).toContain('12');
        editor['fields'].text().value.set('Worked');
        editor['save']();
        const feedback = post('manage');
        expect(feedback.request.body).toMatchObject({ kind: 'feedback', text: 'Worked' });
        feedback.flush({ ...RESPONSE, settings });
        draw();
        expect(editor['model']().text).toBe('');
    });
    it('filters messages without sending a draft while searching', async () => {
        const { harness, draw, page, http } = await openAsync(conversation);
        const chat = harness.fixture.debugElement.query(By.directive(AssistantChatComponent)).injector.get(AssistantChatComponent);
        chat['searching'].set(true);
        chat['fields'].query().value.set(' SIMPLE ');
        draw();
        expect(page.querySelector('article')?.textContent).toContain(ANSWER.text);
        chat['fields'].query().value.set('not in messages');
        draw();
        expect(page.querySelector('article')).toBeNull();
        http.expectNone(request => request.method === 'POST');
    });
    it('keeps drafts after rate limiting and does not refresh access on server errors', async () => {
        const { vm, draw, http, pending } = await openAsync();
        vm.draft.update(value => ({ ...value, text: 'Ask' }));
        vm.send();
        post('messages').flush(null, { status: HTTP_STATUS.TooManyRequests, statusText: 'Slow down' });
        draw();
        expect(vm.problem()).toBe('NUTRITION_ASSISTANT.ACCESS_CHANGED');
        http.expectOne(API).flush(null, { status: 500, statusText: 'Offline' });
        draw();
        expect(pending()).toBe(false);
        expect(vm.draft().text).toBe('Ask');
    });
});
describe('Assistant action reviews', () => {
    it.each(['plan', 'shopping'])('opens a %s proposal without persisting it', async kind => {
        const action = {
            kind,
            title: 'Soup',
            description: '',
            servings: 2,
            steps: ['Boil'],
            ingredients: [{ name: 'Water', amount: '1 cup' }],
            meals: [{ day: 1, mealType: 'Lunch', title: 'Soup', servings: 2 }],
        };
        const { page, http, vm, draw } = await openAsync({ ...RESPONSE, messages: [{ ...ANSWER, action }] });
        expect(vm.state()?.messages[0]?.action).toEqual(action);
        page.querySelector<HTMLButtonElement>('fd-assistant-actions button')?.click();
        draw();
        expect(page.querySelector(`fd-assistant-${kind}`)).not.toBeNull();
        http.expectNone(request => request.method === 'POST');
    });
});
describe('Assistant panels during unavailable states', () => {
    it('does not submit or expose earlier messages and preferences after loss of access', async () => {
        const { harness, vm, available, draw } = await openAsync();
        const chat = harness.fixture.debugElement.query(By.directive(AssistantChatComponent)).injector.get(AssistantChatComponent);
        const composer = harness.fixture.debugElement
            .query(By.directive(AssistantComposerComponent))
            .injector.get(AssistantComposerComponent);
        vm.draft.update(current => ({ ...current, attachReport: true }));
        expect(composer['missingDiary']()).toBe(true);
        composer['insertHint']();
        composer['send']();
        expect(vm.draft().text).toBe('');
        await firstValueFrom(TestBed.inject(TranslateService).use('ru'));
        vm.panel.set('settings');
        draw();
        const settings = harness.fixture.debugElement
            .query(By.directive(AssistantSettingsComponent))
            .injector.get(AssistantSettingsComponent);
        vm.panel.set('memory');
        draw();
        const memory = harness.fixture.debugElement.query(By.directive(AssistantMemoryComponent)).injector.get(AssistantMemoryComponent);
        settings['choose'](false);
        expect(settings['choices']().diaryDays).toBe(0);
        available.set(false);
        expect(vm.days()).toBe(0);
        expect(chat['messages']()).toEqual([]);
        expect(chat['reset']()).toBe('');
        expect(memory['memories']()).toEqual([]);
        expect(settings['choices']()).toMatchObject({ revision: 0, language: 'ru' });
        expect(settings['canSave']()).toBe(false);
    });
});

describe('Assistant request isolation', () => {
    it('does not start another read during a settings change and keeps the hint preference', async () => {
        const { vm, draw, http } = await openAsync();
        vm.save({ ...SETTINGS, includeGoals: true });
        vm.refresh();
        draw();
        http.expectNone(API);
        post('settings').flush({ ...RESPONSE, settings: { ...SETTINGS, includeGoals: true } });
        expect(vm.replyHints()).toBe(true);
    });
    it('removes the owner-specific preference when re-enabling hints', async () => {
        const { vm, http } = await openAsync();
        vm.save(SETTINGS, false);
        expect(vm.replyHints()).toBe(false);
        vm.save(SETTINGS, true);
        expect(vm.replyHints()).toBe(true);
        expect(TestBed.inject(BrowserStorageService).getItem('local', 'fd.assistant.replyHints.owner')).toBeNull();
        http.expectNone(request => request.method === 'POST');
    });
    it('keeps a malformed response separate from status-based failures', async () => {
        const { vm } = await openAsync();
        vm.manage({ kind: 'clearHistory' });
        post('manage').flush({});
        expect(vm.problem()).toBe('NUTRITION_ASSISTANT.FAILED');
    });
    it('discards a late delivery error after switching accounts', async () => {
        const { owner, vm, draw, http } = await openAsync();
        vm.manage({ kind: 'clearHistory' });
        const old = post('manage');
        owner.set('other');
        draw();
        http.expectOne(API).flush(RESPONSE);
        old.flush(null, { status: HTTP_STATUS.Forbidden, statusText: 'Forbidden' });
        expect(vm.problem()).toBeNull();
    });
});
