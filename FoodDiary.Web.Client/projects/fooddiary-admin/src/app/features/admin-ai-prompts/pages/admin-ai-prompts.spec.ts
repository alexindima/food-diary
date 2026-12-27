import { HttpErrorResponse, HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FormRoot } from '@angular/forms/signals';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { assert, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubScrollIntoView } from '../../../../../../../src/testing/dom-testing';
import { requiredItem } from '../../../../../../../src/testing/required-item';
import { provideTranslateTesting } from '../../../../../../../src/testing/translate-testing.module';
import { adminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { AdminTemplateHistoryService } from '../../admin-template-history/api/admin-template-history.service';
import { AdminAiPromptsService } from '../api/admin-ai-prompts.service';
import { AdminAiPromptWorkbenchComponent } from '../components/admin-ai-prompt-workbench';
import type { AdminAiPrompt } from '../models/admin-ai-prompt';
import type { AdminAiPromptKey, AdminAiPromptScenario } from '../models/admin-ai-prompt-scenario';
import { AdminAiPromptsPageComponent } from './admin-ai-prompts';

const scenarios: AdminAiPromptScenario[] = (
    ['vision', 'text-parse', 'nutrition', 'product-label', 'weekly_nutrition_analysis'] as AdminAiPromptKey[]
).flatMap(key =>
    (key === 'weekly_nutrition_analysis' ? ['en'] : ['en', 'ru']).map(locale => ({
        key,
        locale,
        promptText: 'Built-in {{languageHint}}',
        source: 'built-in',
        sourceLocale: 'en',
        inheritedPromptText: 'Built-in {{languageHint}}',
        inheritedSource: 'built-in',
        template: null,
        variables: ['languageHint'],
        responseFormatJson: JSON.stringify({ name: key === 'nutrition' ? 'food_nutrition' : 'food_vision', strict: true }),
    })),
);

const promptPageApi = { getScenarios: vi.fn(), preview: vi.fn(), test: vi.fn(), save: vi.fn() };
const confirmDiscard = vi.fn<() => Observable<boolean>>();

async function setupPromptPageAsync(): Promise<void> {
    vi.clearAllMocks();
    confirmDiscard.mockReset().mockReturnValue(of(false));
    promptPageApi.getScenarios.mockReturnValue(of(scenarios));
    promptPageApi.preview.mockReturnValue(of({ text: 'Resolved text' }));
    await TestBed.configureTestingModule({
        imports: [AdminAiPromptsPageComponent],
        providers: [
            provideRouter([]),
            provideHttpClient(),
            provideHttpClientTesting(),
            ...provideTranslateTesting(),
            { provide: AdminAiPromptsService, useValue: promptPageApi },
            { provide: AdminTemplateHistoryService, useValue: { getRevisions: vi.fn().mockReturnValue(of([])) } },
            {
                provide: FdUiDialogService,
                useValue: {
                    open: (): { afterClosed: typeof confirmDiscard } => ({ afterClosed: confirmDiscard }),
                },
            },
        ],
    }).compileComponents();
}

describe('Weekly nutrition prompt preview', () => {
    beforeEach(setupPromptPageAsync);

    it('keeps a shared English template while changing the synthetic diary language', async () => {
        const fixture = TestBed.createComponent(AdminAiPromptsPageComponent);
        fixture.detectChanges();
        const page = fixture.componentInstance;
        page['selectScenario']('weekly_nutrition_analysis', 'ru');
        fixture.detectChanges();
        const workbench: AdminAiPromptWorkbenchComponent = fixture.debugElement
            .query(By.directive(AdminAiPromptWorkbenchComponent))
            .injector.get(AdminAiPromptWorkbenchComponent);
        const root = fixture.nativeElement as HTMLElement;
        expect(root.textContent).toContain('ADMIN_PROMPTS.SYNTHETIC_WEEK');
        expect(page['editor']()?.item.locale).toBe('en');
        page['setCustom'](true);
        page['formModel'].update(value => ({ ...value, promptText: 'Review the completed diary' }));
        fixture.detectChanges();
        await workbench['inspectAsync'](false);
        expect(promptPageApi.preview).toHaveBeenCalledWith(expect.objectContaining({ locale: 'ru' }));
        await workbench['inspectAsync'](true);
        expect(promptPageApi.test).not.toHaveBeenCalled();
        page['selectScenario']('weekly_nutrition_analysis', 'en');
        fixture.detectChanges();
        expect(page['editor']()?.promptText).toBe('Review the completed diary');
        expect(workbench['preview']()).toBe('');
        expect(confirmDiscard).not.toHaveBeenCalled();
    });
});

describe('AdminAiPromptsPageComponent', () => {
    beforeEach(setupPromptPageAsync);

    it('shows supported scenarios even without saved templates and requires a preview before applying', async () => {
        const fixture = TestBed.createComponent(AdminAiPromptsPageComponent);
        fixture.detectChanges();
        const page = fixture.componentInstance;
        expect((fixture.nativeElement as HTMLElement).querySelectorAll('nav fd-ui-button')).toHaveLength(
            new Set(scenarios.map(item => item.key)).size,
        );
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('ADMIN_PROMPTS.SOURCE_built-in');
        page['setCustom'](true);
        fixture.detectChanges();
        expect(page['canApply']()).toBe(false);
        const workbench: AdminAiPromptWorkbenchComponent = fixture.debugElement
            .query(By.directive(AdminAiPromptWorkbenchComponent))
            .injector.get(AdminAiPromptWorkbenchComponent);
        await workbench['inspectAsync'](false);
        fixture.detectChanges();
        expect(page['canApply']()).toBe(true);
        expect(promptPageApi.save).not.toHaveBeenCalled();
        expect(promptPageApi.test).not.toHaveBeenCalled();
        page['formModel'].update(value => ({ ...value, promptText: 'A different draft' }));
        fixture.detectChanges();
        expect(page['canApply']()).toBe(false);
    });

    it('restores the visible language and draft after cancel, then switches after discarding the draft', () => {
        stubScrollIntoView();
        const fixture = TestBed.createComponent(AdminAiPromptsPageComponent);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        root.querySelector<HTMLInputElement>('form input[type="checkbox"]')?.click();
        fixture.detectChanges();
        const draft = root.querySelector<HTMLTextAreaElement>('form textarea');
        if (draft === null) {
            throw new Error('Expected an editable prompt draft');
        }
        draft.value = 'Unsaved prompt';
        draft.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        expect(chooseRussianLocale(fixture).textContent).toContain('English');
        button(root, 'ADMIN_PROMPTS.SCENARIOS_nutrition').click();
        fixture.detectChanges();
        expect(draft.value).toBe('Unsaved prompt');
        expect(root.querySelector('nav button[aria-pressed="true"]')?.textContent).toContain('ADMIN_PROMPTS.SCENARIOS_vision');
        confirmDiscard.mockReturnValueOnce(of(true));
        expect(chooseRussianLocale(fixture).textContent).toContain('Русский');
        expect(root.querySelector('form textarea')).toBeNull();
        expect(promptPageApi.save).not.toHaveBeenCalled();
    });

    it('shows a load error and supports retry', () => {
        promptPageApi.getScenarios.mockReturnValueOnce(throwError(() => new Error('offline')));
        const fixture = TestBed.createComponent(AdminAiPromptsPageComponent);
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-admin-load-error')).not.toBeNull();
        fixture.componentInstance['load']();
        fixture.detectChanges();
        expect(fixture.componentInstance['selected']()?.key).toBe('vision');
    });

    it('keeps a superseded prompt result out of the editor before the new request starts', () => {
        const previous = new Subject<AdminAiPromptScenario[]>();
        const current = scenarios.map(item => ({ ...item, promptText: 'Current published prompt' }));
        promptPageApi.getScenarios.mockReturnValueOnce(previous).mockReturnValueOnce(of(current));
        const fixture = TestBed.createComponent(AdminAiPromptsPageComponent);
        fixture.detectChanges();
        expect(previous.observed).toBe(true);

        fixture.componentInstance['load']();
        previous.next(scenarios);
        expect(fixture.componentInstance['items']()).toEqual([]);
        fixture.detectChanges();

        expect(previous.observed).toBe(false);
        expect((fixture.nativeElement as HTMLElement).querySelector('.prompt-current pre')?.textContent).toBe('Current published prompt');
    });
});

function chooseRussianLocale(fixture: ComponentFixture<AdminAiPromptsPageComponent>): HTMLButtonElement {
    const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.prompt-heading fd-ui-select button');
    if (select === null) {
        throw new Error('Expected the prompt language selector');
    }
    select.click();
    fixture.detectChanges();
    const russian = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(option => option.textContent.trim() === 'Русский');
    if (russian === undefined) {
        throw new Error('Expected Russian in the prompt language menu');
    }
    russian.click();
    fixture.detectChanges();
    return select;
}

it('keeps scenario navigation usable when the service returns no scenarios', async () => {
    const getScenarios = vi.fn<AdminAiPromptsService['getScenarios']>().mockReturnValue(of([]));
    const save = vi.fn<AdminAiPromptsService['save']>();
    await TestBed.configureTestingModule({
        imports: [AdminAiPromptsPageComponent],
        providers: [provideRouter([]), ...provideTranslateTesting(), { provide: AdminAiPromptsService, useValue: { getScenarios, save } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminAiPromptsPageComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    button(root, 'ADMIN_PROMPTS.SCENARIOS_nutrition').click();
    fixture.detectChanges();

    expect(root.querySelector('nav button[aria-pressed="true"]')?.textContent).toContain('ADMIN_PROMPTS.SCENARIOS_nutrition');
    expect(root.querySelector('form')).toBeNull();
    expect(root.querySelector('fd-admin-ai-prompt-workbench')).toBeNull();
    expect(save).not.toHaveBeenCalled();
});

it('verifies the inherited prompt after disabling a custom draft and removes the editor for a missing scenario', async () => {
    const vision = requiredItem(scenarios, 0);
    const custom = savedPrompt('Saved custom instructions');
    const preview = vi.fn<AdminAiPromptsService['preview']>().mockReturnValue(of({ text: 'Inherited preview' }));
    const save = vi.fn<AdminAiPromptsService['save']>();
    const discard = vi.fn<() => Observable<boolean>>().mockReturnValue(of(true));
    const getScenarios = vi
        .fn<AdminAiPromptsService['getScenarios']>()
        .mockReturnValue(of([{ ...vision, promptText: custom.promptText, source: 'custom', template: custom }]));
    await TestBed.configureTestingModule({
        imports: [AdminAiPromptsPageComponent],
        providers: [
            provideRouter([]),
            ...provideTranslateTesting(),
            { provide: AdminAiPromptsService, useValue: { getScenarios, preview, save } },
            { provide: AdminTemplateHistoryService, useValue: { getRevisions: vi.fn().mockReturnValue(of([])) } },
            { provide: FdUiDialogService, useValue: { open: (): { afterClosed: typeof discard } => ({ afterClosed: discard }) } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminAiPromptsPageComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector<HTMLTextAreaElement>('form textarea')?.value).toBe(custom.promptText);
    root.querySelector<HTMLInputElement>('form input[type="checkbox"]')?.click();
    fixture.detectChanges();
    expect(root.querySelector('form pre')?.textContent).toBe(vision.inheritedPromptText);
    expect(button(root, 'ADMIN_PROMPTS.APPLY').disabled).toBe(true);

    button(root, 'ADMIN_PROMPTS.PREVIEW').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(preview).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ key: 'vision', locale: 'en', promptText: vision.inheritedPromptText }),
    );
    expect(button(root, 'ADMIN_PROMPTS.APPLY').disabled).toBe(false);

    button(root, 'ADMIN_PROMPTS.SCENARIOS_nutrition').click();
    fixture.detectChanges();
    expect(discard).toHaveBeenCalledOnce();
    expect(root.querySelector('form')).toBeNull();
    expect(root.querySelector('fd-admin-ai-prompt-workbench')).toBeNull();
    expect(save).not.toHaveBeenCalled();
});

function button(root: HTMLElement, text: string): HTMLButtonElement {
    const result = Array.from(root.querySelectorAll('button')).find(control => control.textContent.trim() === text);
    if (result === undefined) {
        throw new Error(`Missing prompt editor button ${text}`);
    }
    return result;
}

function savedPrompt(promptText: string): AdminAiPrompt {
    return {
        id: adminId<'ai-prompt'>('vision-prompt'),
        key: 'vision',
        locale: 'en',
        promptText,
        version: 1,
        revision: 'r1',
        isActive: true,
        createdOnUtc: adminUtcInstant('2026-10-01T00:00:00Z'),
        updatedOnUtc: null,
    };
}

describe('AdminAiPromptsPageComponent saves through the prompt editor', () => {
    const api = {
        getScenarios: vi.fn<AdminAiPromptsService['getScenarios']>(),
        preview: vi.fn<AdminAiPromptsService['preview']>(),
        save: vi.fn<AdminAiPromptsService['save']>(),
    };
    let fixture: ComponentFixture<AdminAiPromptsPageComponent>;
    let root: HTMLElement;

    beforeEach(async () => {
        vi.resetAllMocks();
        api.getScenarios.mockReturnValue(of(scenarios));
        api.preview.mockReturnValue(of({ text: 'Verified draft' }));
        await TestBed.configureTestingModule({
            imports: [AdminAiPromptsPageComponent],
            providers: [
                provideRouter([]),
                ...provideTranslateTesting(),
                { provide: AdminAiPromptsService, useValue: api },
                { provide: AdminTemplateHistoryService, useValue: { getRevisions: vi.fn().mockReturnValue(of([])) } },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(AdminAiPromptsPageComponent);
        fixture.detectChanges();
        root = fixture.nativeElement as HTMLElement;
    });

    it('keeps the checked draft after a failed save and refreshes the saved scenario on retry', async () => {
        const promptText = 'Identify only the foods mentioned by the user';
        const saved = savedPrompt(promptText);
        const saving = new Subject<AdminAiPrompt>();
        api.save.mockReturnValueOnce(saving).mockReturnValueOnce(of(saved));
        root.querySelector<HTMLInputElement>('form input[type="checkbox"]')?.click();
        fixture.detectChanges();
        const draft = root.querySelector('form textarea');
        assert.instanceOf(draft, HTMLTextAreaElement);
        draft.value = promptText;
        draft.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        expect(button(root, 'ADMIN_PROMPTS.APPLY').disabled).toBe(true);
        assert.instanceOf(draft.form, HTMLFormElement);
        draft.form.requestSubmit();
        await fixture.whenStable();
        expect(api.save).not.toHaveBeenCalled();
        button(root, 'ADMIN_PROMPTS.PREVIEW').click();
        await fixture.whenStable();
        fixture.detectChanges();

        button(root, 'ADMIN_PROMPTS.APPLY').click();
        fixture.detectChanges();
        const request = { key: 'vision', locale: 'en', promptText, isActive: true, expectedRevision: null };
        expect(api.save).toHaveBeenCalledExactlyOnceWith(request);
        expect(draft.readOnly).toBe(true);
        button(root, 'ADMIN_PROMPTS.SCENARIOS_nutrition').click();
        fixture.detectChanges();
        expect(root.querySelector('.prompt-heading h2')?.textContent).toContain('ADMIN_PROMPTS.SCENARIOS_vision');
        saving.error(new Error('Save temporarily failed'));
        await fixture.whenStable();
        fixture.detectChanges();

        expect(root.querySelector('form [role="alert"]:not([hidden])')?.textContent).toContain('ADMIN_PROMPTS.SAVE_ERROR');
        expect(draft.value).toBe(promptText);
        expect(draft.readOnly).toBe(false);
        expect(button(root, 'ADMIN_PROMPTS.APPLY').disabled).toBe(false);
        const refreshedScenarios = scenarios.map<AdminAiPromptScenario>(item =>
            item.key === 'vision' && item.locale === 'en' ? { ...item, promptText, source: 'custom', template: saved } : item,
        );
        api.getScenarios.mockReturnValueOnce(of(refreshedScenarios));
        const form = fixture.debugElement.query(By.directive(FormRoot)).injector.get(FormRoot);
        await vi.waitFor(() => {
            expect(form.fieldTree()().submitting()).toBe(false);
        });
        button(root, 'ADMIN_PROMPTS.APPLY').click();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(api.save).toHaveBeenLastCalledWith(request);
        expect(api.save).toHaveBeenCalledTimes(2);
        expect(root.querySelector('form [role="alert"]:not([hidden])')).toBeNull();
        expect(root.querySelector('form [role="status"]:not([hidden])')?.textContent).toContain('ADMIN_PROMPTS.SAVED');
        expect(root.querySelector('.prompt-current pre')?.textContent).toBe(promptText);
        expect(button(root, 'ADMIN_PROMPTS.APPLY').disabled).toBe(true);
    });
});

it('preserves a conflicting draft until explicit reload and retries with the latest template revision', async () => {
    await setupPromptPageAsync();
    const fixture = TestBed.createComponent(AdminAiPromptsPageComponent);
    const page = fixture.componentInstance;
    const root = fixture.nativeElement as HTMLElement;
    const initial = savedPrompt('Initial');
    const latest = { ...initial, revision: 'r2', isActive: false };
    promptPageApi.getScenarios.mockReturnValueOnce(of([{ ...scenarios[0], template: initial }]));
    fixture.detectChanges();
    page['formModel'].set({ promptText: 'My draft', isActive: true });
    page['verifiedText'].set('My draft');
    promptPageApi.save.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
    await page['saveAsync']();
    fixture.detectChanges();
    expect(promptPageApi.save).toHaveBeenCalledExactlyOnceWith({
        key: 'vision',
        locale: 'en',
        promptText: 'My draft',
        isActive: true,
        expectedRevision: 'r1',
    });
    expect(root.querySelector('form [role="alert"]:not([hidden])')?.textContent).toContain('ADMIN_PROMPTS.REVISION_CONFLICT');
    expect(button(root, 'ADMIN_PROMPTS.APPLY').disabled).toBe(true);
    await page['saveAsync']();
    expect(promptPageApi.save).toHaveBeenCalledTimes(1);

    confirmDiscard.mockReturnValueOnce(of(false)).mockReturnValueOnce(of(true));
    button(root, 'ADMIN_PROMPTS.RELOAD').click();
    fixture.detectChanges();
    expect(page['formModel']().promptText).toBe('My draft');
    promptPageApi.getScenarios.mockReturnValueOnce(of([{ ...scenarios[0], template: latest }]));
    button(root, 'ADMIN_PROMPTS.RELOAD').click();
    fixture.detectChanges();
    expect(page['formModel']()).toEqual({ promptText: 'Initial', isActive: false });
    expect(page['verifiedText']()).toBeNull();
    expect(root.querySelector('form [role="alert"]:not([hidden])')).toBeNull();
    page['setCustom'](true);
    page['verifiedText'].set('Initial');
    promptPageApi.save.mockReturnValueOnce(of({ ...initial, revision: 'r3' }));
    await page['saveAsync']();
    expect(promptPageApi.save).toHaveBeenLastCalledWith({
        key: 'vision',
        locale: 'en',
        promptText: 'Initial',
        isActive: true,
        expectedRevision: 'r2',
    });
});

it('drops the previous template revision when switching to a new key and locale after a conflict', async () => {
    await setupPromptPageAsync();
    const fixture = TestBed.createComponent(AdminAiPromptsPageComponent);
    const page = fixture.componentInstance;
    const items = scenarios.map(item =>
        item.key === 'vision' && item.locale === 'en' ? { ...item, template: savedPrompt('Saved') } : item,
    );
    promptPageApi.getScenarios.mockReturnValueOnce(of(items));
    fixture.detectChanges();
    page['formModel'].set({ promptText: 'My draft', isActive: true });
    page['verifiedText'].set('My draft');
    promptPageApi.save.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
    await page['saveAsync']();
    confirmDiscard.mockReturnValueOnce(of(true));
    page['selectScenario']('nutrition', 'ru');
    expect(page['verifiedText']()).toBeNull();
    page['setCustom'](true);
    page['verifiedText'].set(page['formModel']().promptText);
    promptPageApi.save.mockReturnValueOnce(of(savedPrompt('Created')));
    await page['saveAsync']();
    expect(promptPageApi.save).toHaveBeenLastCalledWith({
        key: 'nutrition',
        locale: 'ru',
        promptText: 'Built-in {{languageHint}}',
        isActive: true,
        expectedRevision: null,
    });
});
