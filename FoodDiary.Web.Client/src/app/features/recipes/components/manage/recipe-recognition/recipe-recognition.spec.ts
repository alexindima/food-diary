import { HttpErrorResponse } from '@angular/common/http';
import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { firstValueFrom, Observable, of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../../testing/async-testing';
import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../../services/auth.service';
import { AiFoodService } from '../../../../../shared/api/ai-food.service';
import { UserFacade } from '../../../../../shared/lib/user.facade';
import type { RecipeImportResult } from '../../../../../shared/models/recipe-import.data';
import { BrowserClipboardService } from '../../../../../shared/platform/browser-clipboard.service';
import { BrowserStorageService } from '../../../../../shared/platform/browser-storage.service';
import { RecipeRecognitionComponent } from './recipe-recognition';

const reportedUrl = 'https://www.youtube.com/watch?v=ncD_3gaRKbM';
const caption = 'Ingredients: 100 g flour. Mix and cook.';
const draft: RecipeImportResult = {
    name: 'Pancakes',
    description: null,
    ingredients: [{ name: 'flour', amount: '100 g' }],
    steps: ['Mix and cook.'],
    servings: 1,
    prepMinutes: null,
    cookMinutes: null,
    authorNutrition: null,
    sourceUrl: reportedUrl,
};
const ai = { importRecipe: vi.fn<AiFoodService['importRecipe']>(), importRecipeVideo: vi.fn<AiFoodService['importRecipeVideo']>() };
const clipboardRead = vi.fn<BrowserClipboardService['readTextAsync']>();
const clipboardPermission = vi.fn<BrowserClipboardService['canReadWithoutPromptAsync']>();
const onClipboardReturn = vi.fn<BrowserClipboardService['onReturn']>();
const storePreference = vi.fn<BrowserStorageService['setItem']>();
let fixture: ComponentFixture<RecipeRecognitionComponent>;
let sourceUrlDraft: WritableSignal<string>;

beforeEach(async () => {
    ai.importRecipe.mockReset().mockReturnValue(of(draft));
    ai.importRecipeVideo.mockReset().mockReturnValue(of(draft));
    clipboardRead.mockReset().mockResolvedValue('');
    clipboardPermission.mockReset().mockResolvedValue(false);
    onClipboardReturn.mockClear().mockReturnValue(vi.fn());
    storePreference.mockClear();
    await TestBed.configureTestingModule({
        imports: [RecipeRecognitionComponent],
        providers: [
            provideTranslateTesting(),
            { provide: AiFoodService, useValue: ai },
            { provide: AuthService, useValue: { isPremium: vi.fn().mockReturnValue(true) } },
            {
                provide: UserFacade,
                useValue: { user: signal({ aiConsentAcceptedAt: 'accepted' }), acceptAiConsent: vi.fn().mockReturnValue(of(undefined)) },
            },
            {
                provide: FdUiDialogService,
                useValue: { open: vi.fn().mockReturnValue({ afterClosed: vi.fn().mockReturnValue(of(false)) }) },
            },
            {
                provide: BrowserClipboardService,
                useValue: {
                    onReturn: onClipboardReturn,
                    readTextAsync: clipboardRead,
                    canReadWithoutPromptAsync: clipboardPermission,
                },
            },
            { provide: BrowserStorageService, useValue: { getItem: vi.fn().mockReturnValue(null), setItem: storePreference } },
        ],
    }).compileComponents();
    fixture = TestBed.createComponent(RecipeRecognitionComponent);
    sourceUrlDraft = signal('');
    fixture.componentRef.setInput('sourceUrl', sourceUrlDraft.asReadonly());
    fixture.detectChanges();
});

describe('RecipeRecognitionComponent clipboard and review', () => {
    it('applies a copied recipe only once when the accept action is clicked repeatedly', async () => {
        const link = 'https://www.instagram.com/reel/example/';
        const suggested = vi.fn();
        fixture.componentInstance.sourceUrlSuggested.subscribe(suggested);
        clipboardRead.mockResolvedValueOnce(`${link}?igsh=sharing`);
        const host = fixture.nativeElement as HTMLElement;
        clipboardCheckbox().click();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(host.textContent).toContain('RECIPE_MANAGE.IMPORT.CLIPBOARD_FOUND');
        expect(suggested).not.toHaveBeenCalled();
        expect(storePreference).toHaveBeenCalledWith('local', 'recipe.clipboardSuggestions', 'true');
        const accept = recipeAction('RECIPE_MANAGE.IMPORT.USE_LINK');
        accept.click();
        accept.click();
        fixture.detectChanges();

        expect(suggested).toHaveBeenCalledExactlyOnceWith(link);
        expect(storePreference.mock.calls.filter(([scope]) => scope === 'session')).toEqual([
            ['session', 'recipe.dismissedClipboardUrl', link],
        ]);
        expect(host.textContent).not.toContain('RECIPE_MANAGE.IMPORT.CLIPBOARD_FOUND');
        expect(ai.importRecipe).not.toHaveBeenCalled();
    });
});

describe('RecipeRecognitionComponent clipboard opt-out', () => {
    it('keeps the clipboard unread after opting out during a permission check and still allows an explicit paste', async () => {
        const permission = new Subject<boolean>();
        clipboardPermission.mockReturnValueOnce(firstValueFrom(permission));
        const suggested = vi.fn();
        fixture.componentInstance.sourceUrlSuggested.subscribe(suggested);
        const checkbox = clipboardCheckbox();
        checkbox.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(checkbox.checked).toBe(true);
        expect(clipboardRead).toHaveBeenCalledOnce();

        expect(onClipboardReturn).toHaveBeenCalledOnce();
        requiredItem(onClipboardReturn.mock.calls, 0)[0]();
        expect(clipboardPermission).toHaveBeenCalledOnce();
        checkbox.click();
        fixture.detectChanges();
        expect(checkbox.checked).toBe(false);
        expect(storePreference).toHaveBeenLastCalledWith('local', 'recipe.clipboardSuggestions', 'false');
        permission.next(true);
        await fixture.whenStable();
        fixture.detectChanges();

        expect(clipboardRead).toHaveBeenCalledOnce();
        expect(suggested).not.toHaveBeenCalled();

        clipboardRead.mockResolvedValueOnce(reportedUrl);
        recipeAction('RECIPE_MANAGE.IMPORT.PASTE_LINK').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(suggested).toHaveBeenCalledExactlyOnceWith(reportedUrl);
    });

    it('does not show a clipboard warning when a pending suggestion read is rejected after opting out', async () => {
        const pendingRead = new Subject<string>();
        clipboardRead.mockReturnValueOnce(firstValueFrom(pendingRead));
        const checkbox = clipboardCheckbox();
        checkbox.click();
        fixture.detectChanges();
        expect(clipboardRead).toHaveBeenCalledOnce();

        checkbox.click();
        fixture.detectChanges();
        pendingRead.error(new DOMException('Permission denied', 'NotAllowedError'));
        await fixture.whenStable();
        fixture.detectChanges();

        expect(checkbox.checked).toBe(false);
        expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('RECIPE_MANAGE.IMPORT.CLIPBOARD_UNAVAILABLE');
    });
});

describe('RecipeRecognitionComponent clipboard re-enablement', () => {
    it.each(['a stale link', 'a permission denial'])('uses a fresh suggestion after toggling off and on despite %s', async outcome => {
        const previousRead = new Subject<string>();
        const freshLink = 'https://www.instagram.com/reel/fresh/';
        const suggested = vi.fn();
        fixture.componentInstance.sourceUrlSuggested.subscribe(suggested);
        clipboardRead.mockReturnValueOnce(firstValueFrom(previousRead)).mockResolvedValueOnce(freshLink);
        const host = fixture.nativeElement as HTMLElement;
        const checkbox = clipboardCheckbox();

        checkbox.click();
        fixture.detectChanges();
        expect(checkbox.checked).toBe(true);
        checkbox.click();
        fixture.detectChanges();
        expect(checkbox.checked).toBe(false);
        checkbox.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(checkbox.checked).toBe(true);
        const freshSuggestionWhilePending = host.textContent.includes('RECIPE_MANAGE.IMPORT.CLIPBOARD_FOUND');

        if (outcome === 'a permission denial') {
            previousRead.error(new DOMException('Permission denied', 'NotAllowedError'));
        } else {
            previousRead.next('https://www.instagram.com/reel/previous/');
            previousRead.complete();
        }
        await fixture.whenStable();
        fixture.detectChanges();

        expect(host.textContent).not.toContain('RECIPE_MANAGE.IMPORT.CLIPBOARD_UNAVAILABLE');
        recipeAction('RECIPE_MANAGE.IMPORT.USE_LINK').click();
        expect(suggested).toHaveBeenCalledExactlyOnceWith(freshLink);
        expect(freshSuggestionWhilePending).toBe(true);
        expect(clipboardRead).toHaveBeenCalledTimes(2);
    });

    it.each([
        { action: 'changing the opt-in', readCount: 2 },
        { action: 'leaving the editor', readCount: 1 },
    ])('does not read for an old return permission after $action', async ({ action, readCount }) => {
        const permission = new Subject<boolean>();
        clipboardPermission.mockReturnValueOnce(firstValueFrom(permission));
        const checkbox = clipboardCheckbox();

        checkbox.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(checkbox.checked).toBe(true);
        expect(clipboardRead).toHaveBeenCalledOnce();
        requiredItem(onClipboardReturn.mock.calls, 0)[0]();
        expect(clipboardPermission).toHaveBeenCalledOnce();

        if (action === 'leaving the editor') {
            fixture.destroy();
        } else {
            checkbox.click();
            fixture.detectChanges();
            checkbox.click();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(checkbox.checked).toBe(true);
        }
        expect(clipboardRead).toHaveBeenCalledTimes(readCount);
        permission.next(true);
        permission.complete();
        await waitForAsyncTasksAsync();

        expect(clipboardRead).toHaveBeenCalledTimes(readCount);
    });
});

describe('RecipeRecognitionComponent manual paste and review', () => {
    it('reacts to clipboard permission denial and allows a later explicit paste', async () => {
        const suggested = vi.fn();
        fixture.componentInstance.sourceUrlSuggested.subscribe(suggested);
        clipboardRead
            .mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'))
            .mockResolvedValueOnce(` ${reportedUrl} `);
        const paste = recipeAction('RECIPE_MANAGE.IMPORT.PASTE_LINK');
        const host = fixture.nativeElement as HTMLElement;

        paste.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector('[role="status"]')?.textContent).toContain('RECIPE_MANAGE.IMPORT.CLIPBOARD_UNAVAILABLE');
        expect(suggested).not.toHaveBeenCalled();

        paste.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(suggested).toHaveBeenCalledExactlyOnceWith(reportedUrl);
        expect(host.textContent).not.toContain('RECIPE_MANAGE.IMPORT.CLIPBOARD_UNAVAILABLE');
    });

    it('only shows review prompts once the editor confirms the recognized result', async () => {
        const incomplete: RecipeImportResult = { ...draft, servings: null, steps: [] };
        ai.importRecipe.mockReturnValueOnce(of(incomplete));
        setInputs('', caption);
        const host = fixture.nativeElement as HTMLElement;
        await recognizeAsync();

        expect(host.textContent).not.toContain('RECIPE_MANAGE.IMPORT.REVIEW_HINT');
        expect(host.textContent).not.toContain('RECIPE_MANAGE.IMPORT.SERVINGS_HINT');
        fixture.componentRef.setInput('reviewKeys', [
            'RECIPE_MANAGE.IMPORT.REVIEW_HINT',
            'RECIPE_MANAGE.IMPORT.SERVINGS_HINT',
            'RECIPE_MANAGE.IMPORT.STEPS_HINT',
        ]);
        fixture.detectChanges();
        expect(host.textContent).toContain('RECIPE_MANAGE.IMPORT.REVIEW_HINT');
        expect(host.textContent).toContain('RECIPE_MANAGE.IMPORT.SERVINGS_HINT');
        expect(host.textContent).toContain('RECIPE_MANAGE.IMPORT.STEPS_HINT');
        fixture.componentRef.setInput('reviewKeys', ['RECIPE_MANAGE.IMPORT.REVIEW_HINT']);
        fixture.detectChanges();
        expect(host.textContent).toContain('RECIPE_MANAGE.IMPORT.REVIEW_HINT');
        expect(host.textContent).not.toContain('RECIPE_MANAGE.IMPORT.SERVINGS_HINT');
        expect(host.textContent).not.toContain('RECIPE_MANAGE.IMPORT.STEPS_HINT');
    });
});

describe('RecipeRecognitionComponent clipboard return', () => {
    it('finishes the current clipboard read without starting duplicate reads on return', async () => {
        const pendingRead = new Subject<string>();
        clipboardRead.mockReturnValueOnce(firstValueFrom(pendingRead));
        clipboardPermission.mockResolvedValue(true);
        clipboardCheckbox().click();
        fixture.detectChanges();
        const onReturn = requiredItem(onClipboardReturn.mock.calls, 0)[0];
        onReturn();
        onReturn();
        await waitForAsyncTasksAsync();
        expect(clipboardRead).toHaveBeenCalledOnce();

        pendingRead.next('https://www.instagram.com/reel/fresh/');
        pendingRead.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('RECIPE_MANAGE.IMPORT.CLIPBOARD_FOUND');
    });

    it('ignores an incomplete shared VK redirect and offers the next valid Instagram link', async () => {
        const link = 'https://www.instagram.com/reel/example/';
        const suggested = vi.fn();
        fixture.componentInstance.sourceUrlSuggested.subscribe(suggested);
        clipboardRead
            .mockResolvedValueOnce('https://vk.ru/away.php')
            .mockResolvedValueOnce(`https://vk.ru/away.php?to=${encodeURIComponent(link)}`);

        clipboardCheckbox().click();
        await fixture.whenStable();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).not.toContain('RECIPE_MANAGE.IMPORT.CLIPBOARD_FOUND');

        clipboardPermission.mockResolvedValueOnce(true);
        requiredItem(onClipboardReturn.mock.calls, 0)[0]();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.textContent).toContain('RECIPE_MANAGE.IMPORT.CLIPBOARD_FOUND');
        });
        recipeAction('RECIPE_MANAGE.IMPORT.USE_LINK').click();
        expect(suggested).toHaveBeenCalledExactlyOnceWith(link);
    });

    it('keeps a delayed clipboard result hidden after opt-out and lets the user paste it explicitly', async () => {
        const pendingRead = new Subject<string>();
        const link = 'https://www.instagram.com/reel/example/';
        const suggested = vi.fn();
        fixture.componentInstance.sourceUrlSuggested.subscribe(suggested);
        clipboardRead.mockReturnValueOnce(firstValueFrom(pendingRead)).mockResolvedValueOnce(link);
        const host = fixture.nativeElement as HTMLElement;
        const checkbox = clipboardCheckbox();

        checkbox.click();
        fixture.detectChanges();
        expect(clipboardRead).toHaveBeenCalledOnce();
        checkbox.click();
        fixture.detectChanges();
        pendingRead.next(link);
        pendingRead.complete();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(checkbox.checked).toBe(false);
        expect(host.textContent).not.toContain('RECIPE_MANAGE.IMPORT.CLIPBOARD_FOUND');
        expect(suggested).not.toHaveBeenCalled();
        recipeAction('RECIPE_MANAGE.IMPORT.PASTE_LINK').click();
        await fixture.whenStable();
        expect(suggested).toHaveBeenCalledExactlyOnceWith(link);
    });
});

describe('RecipeRecognitionComponent recognition recovery', () => {
    it('ignores a late file selection during video recognition and allows retry after failure', async () => {
        const pending = new Subject<RecipeImportResult>();
        const recognized = vi.fn();
        fixture.componentInstance.draftRecognized.subscribe(recognized);
        ai.importRecipeVideo.mockReturnValueOnce(pending);
        setInputs(reportedUrl);
        recipeAction('RECIPE_MANAGE.IMPORT.RECOGNIZE').click();
        await vi.waitFor(() => {
            expect(ai.importRecipeVideo).toHaveBeenCalledOnce();
        });
        fixture.detectChanges();

        expect(videoCheckbox().disabled).toBe(true);
        const fileInput = inputElement('#recipe-video-file');
        const lateFile = new File(['replacement video'], 'replacement.mp4', { type: 'video/mp4' });
        expect(fileInput.disabled).toBe(true);
        Object.defineProperty(fileInput, 'files', { value: { item: () => lateFile } });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        fixture.detectChanges();

        pending.error(new HttpErrorResponse({ status: 502, error: { error: 'Ai.RecipeVideoUnavailable' } }));
        await fixture.whenStable();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('#recipe-video-file-name')?.textContent).toContain('RECIPE_MANAGE.IMPORT.VIDEO_NO_FILE');
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('RECIPE_MANAGE.IMPORT.VIDEO_SOURCE_ERROR');
        expect(host.textContent).not.toContain('RECIPE_MANAGE.IMPORT.REVIEW_HINT');
        expect(recognized).not.toHaveBeenCalled();

        expect(videoCheckbox().disabled).toBe(false);
        setVideoEnabled(false);
        setInputs(reportedUrl, caption);
        await recognizeAsync();
        expect(ai.importRecipe).toHaveBeenCalledExactlyOnceWith({ sourceUrl: reportedUrl, text: caption });
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(recognized).toHaveBeenCalledExactlyOnceWith(draft);
    });

    it('unsubscribes from recognition if the recipe editor leaves with a request pending', async () => {
        const cancel = vi.fn();
        const recognized = vi.fn();
        fixture.componentInstance.draftRecognized.subscribe(recognized);
        ai.importRecipe.mockReturnValueOnce(new Observable<RecipeImportResult>(() => cancel));
        setInputs('', caption);
        recipeAction('RECIPE_MANAGE.IMPORT.RECOGNIZE').click();
        await vi.waitFor(() => {
            expect(ai.importRecipe).toHaveBeenCalledExactlyOnceWith({ sourceUrl: null, text: caption });
        });
        expect(cancel).not.toHaveBeenCalled();

        fixture.destroy();
        await waitForAsyncTasksAsync();

        expect(cancel).toHaveBeenCalledOnce();
        expect(recognized).not.toHaveBeenCalled();
    });
});

describe('RecipeRecognitionComponent source selection', () => {
    it('visibly selects video speech for supported YouTube links and waits for Recognize before submitting', async () => {
        const recognized: RecipeImportResult[] = [];
        fixture.componentInstance.draftRecognized.subscribe(value => recognized.push(value));
        const urls = [
            reportedUrl,
            'https://www.youtube.com/shorts/ncD_3gaRKbM',
            'https://youtu.be/ncD_3gaRKbM?si=share',
            'https://m.youtube.com/watch?v=ncD_3gaRKbM',
        ];

        for (const sourceUrl of urls) {
            ai.importRecipe.mockClear();
            ai.importRecipeVideo.mockClear();
            setInputs(sourceUrl);

            expect(videoCheckbox().checked, sourceUrl).toBe(true);
            expect(ai.importRecipe).not.toHaveBeenCalled();
            expect(ai.importRecipeVideo).not.toHaveBeenCalled();

            await recognizeAsync();

            expect(ai.importRecipeVideo).toHaveBeenCalledExactlyOnceWith({ sourceUrl, text: null }, null);
            expect(ai.importRecipe).not.toHaveBeenCalled();
        }
        expect(recognized).toEqual(urls.map(() => draft));
    });

    it('uses pasted recipe text before YouTube speech until the user explicitly selects video', async () => {
        setInputs(` ${reportedUrl} `, ` ${caption} `);
        expect(videoCheckbox().checked).toBe(false);

        await recognizeAsync();

        expect(ai.importRecipe).toHaveBeenCalledExactlyOnceWith({ sourceUrl: reportedUrl, text: caption });
        expect(ai.importRecipeVideo).not.toHaveBeenCalled();

        setInputs(reportedUrl);
        expect(videoCheckbox().checked).toBe(true);
        setInputs(reportedUrl, caption);
        expect(videoCheckbox().checked).toBe(false);
    });
});

describe('RecipeRecognitionComponent manual video selection', () => {
    it('keeps a manual opt-out for the same URL through text fallback and a later retry', async () => {
        setInputs(reportedUrl);
        setVideoEnabled(false);
        setInputs(reportedUrl, caption);

        await recognizeAsync();

        expect(ai.importRecipe).toHaveBeenCalledExactlyOnceWith({ sourceUrl: reportedUrl, text: caption });
        expect(ai.importRecipeVideo).not.toHaveBeenCalled();

        setInputs(reportedUrl);
        expect(videoCheckbox().checked).toBe(false);
        await recognizeAsync();

        expect(ai.importRecipe).toHaveBeenLastCalledWith({ sourceUrl: reportedUrl, text: null });
        expect(ai.importRecipeVideo).not.toHaveBeenCalled();
    });

    it('resets the manual opt-out when a different source URL is pasted', async () => {
        setInputs(reportedUrl);
        setVideoEnabled(false);
        const nextUrl = 'https://www.youtube.com/shorts/yNgjOzU3QaU';
        setInputs(nextUrl);

        expect(videoCheckbox().checked).toBe(true);
        await recognizeAsync();
        expect(ai.importRecipeVideo).toHaveBeenCalledExactlyOnceWith({ sourceUrl: nextUrl, text: null }, null);

        setInputs(reportedUrl);
        expect(videoCheckbox().checked).toBe(true);
    });

    it('preserves explicit video selection when the caption or source URL changes', async () => {
        setInputs(reportedUrl, caption);
        setVideoEnabled(true);
        const sourceUrl = 'https://example.org/recipe.mp4';
        setInputs(sourceUrl, `${caption} Add a pinch of salt.`);

        expect(videoCheckbox().checked).toBe(true);
        await recognizeAsync();

        expect(ai.importRecipeVideo).toHaveBeenCalledExactlyOnceWith({ sourceUrl, text: `${caption} Add a pinch of salt.` }, null);
        expect(ai.importRecipe).not.toHaveBeenCalled();
    });
});

describe('RecipeRecognitionComponent other inputs', () => {
    it('keeps ordinary, invalid and lookalike URLs on the ordinary import route', async () => {
        const urls = [
            'https://example.org/recipe',
            'http://www.youtube.com/watch?v=ncD_3gaRKbM',
            'https://www.youtube.com.evil.test/watch?v=ncD_3gaRKbM',
            'https://user@www.youtube.com/watch?v=ncD_3gaRKbM',
            'https://www.youtube.com:444/watch?v=ncD_3gaRKbM',
            'https://www.youtube.com/@recipe-channel',
            'https://www.youtube.com/watch?v=invalid',
            'https://www.youtube.com/watch?v=ncD_3gaRKbM&v=zHY7PKWZ31k',
            'https://www.youtube.com/watch?v=ncD_3gaRKbM&v=',
            'https://www.youtube.com/watch',
        ];

        for (const sourceUrl of urls) {
            ai.importRecipe.mockClear();
            setInputs(sourceUrl);

            expect(videoCheckbox().checked, sourceUrl).toBe(false);
            await recognizeAsync();
            expect(ai.importRecipe).toHaveBeenCalledExactlyOnceWith({ sourceUrl, text: null });
        }
        expect(ai.importRecipeVideo).not.toHaveBeenCalled();
    });

    it('submits a selected file in explicit video mode and clears it when video is turned off', async () => {
        const sourceUrl = 'https://example.org/recipe';
        setInputs(sourceUrl, caption);
        setVideoEnabled(true);
        const file = new File(['video'], 'recipe.mp4', { type: 'video/mp4' });
        const fileInput = inputElement('fd-recipe-video-input input[type="file"]');
        Object.defineProperty(fileInput, 'files', { value: { item: () => file } });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        fixture.detectChanges();

        await recognizeAsync();

        expect(ai.importRecipeVideo).toHaveBeenCalledExactlyOnceWith({ sourceUrl, text: caption }, file);
        setVideoEnabled(false);
        expect((fixture.nativeElement as HTMLElement).querySelector('input[type="file"]')).toBeNull();
        await recognizeAsync();

        expect(ai.importRecipe).toHaveBeenCalledExactlyOnceWith({ sourceUrl, text: caption });
        expect(ai.importRecipeVideo).toHaveBeenCalledOnce();
    });
});

it('uses the recipe link after an empty file selection replaces a previously selected video', async () => {
    setInputs(reportedUrl);
    expect(videoCheckbox().checked).toBe(true);
    const fileInput = inputElement('fd-recipe-video-input input[type="file"]');
    const emptySelection = fileInput.files;
    const file = new File(['video'], 'recipe.mp4', { type: 'video/mp4' });
    let selection: Pick<FileList, 'item'> | null = { item: () => file };
    Object.defineProperty(fileInput, 'files', { get: () => selection });
    const selectedName = (fixture.nativeElement as HTMLElement).querySelector('#recipe-video-file-name');
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(selectedName?.textContent).toContain(file.name);

    expect(emptySelection?.length).toBe(0);
    selection = emptySelection;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(selectedName?.textContent).toContain('RECIPE_MANAGE.IMPORT.VIDEO_NO_FILE');
    expect(videoCheckbox().checked).toBe(true);
    await recognizeAsync();

    expect(ai.importRecipeVideo).toHaveBeenCalledExactlyOnceWith({ sourceUrl: reportedUrl, text: null }, null);
    expect(ai.importRecipe).not.toHaveBeenCalled();
});

function setInputs(sourceUrl: string, text = ''): void {
    sourceUrlDraft.set(sourceUrl);
    fixture.componentRef.setInput('text', text);
    fixture.detectChanges();
}

function videoCheckbox(): HTMLInputElement {
    return inputElement('fd-recipe-video-input input[type="checkbox"]');
}

function clipboardCheckbox(): HTMLInputElement {
    const labels = (fixture.nativeElement as HTMLElement).querySelectorAll('label');
    const label = Array.from(labels).find(candidate => candidate.textContent.includes('RECIPE_MANAGE.IMPORT.CLIPBOARD_LABEL'));
    if (!(label?.control instanceof HTMLInputElement)) {
        throw new Error('Expected the clipboard suggestions checkbox');
    }
    return label.control;
}

function setVideoEnabled(enabled: boolean): void {
    const checkbox = videoCheckbox();
    checkbox.checked = enabled;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
}

async function recognizeAsync(): Promise<void> {
    recipeAction('RECIPE_MANAGE.IMPORT.RECOGNIZE').click();
    await fixture.whenStable();
    fixture.detectChanges();
}

function recipeAction(label: string): HTMLButtonElement {
    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button');
    const button = Array.from(buttons).find(control => control.textContent.trim().endsWith(label));
    if (button === undefined) {
        throw new Error(`Expected the recipe action "${label}"`);
    }
    return button;
}

function inputElement(selector: string): HTMLInputElement {
    const result = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(selector);
    if (result === null) {
        throw new Error(`Missing recipe recognition control: ${selector}`);
    }
    return result;
}
