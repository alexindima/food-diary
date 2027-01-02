import { HttpStatusCode } from '@angular/common/http';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { firstValueFrom, NEVER, type Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../testing/async-testing';
import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { AuthService } from '../../../services/auth.service';
import { FrontendLoggerService } from '../../../services/frontend-logger.service';
import { NavigationService } from '../../../services/navigation.service';
import { LocalizationService } from '../../../shared/i18n/localization.service';
import { AiFoodFacade } from '../../../shared/lib/ai-food.facade';
import { ImageUploadFacade } from '../../../shared/lib/image-upload.facade';
import { UserFacade } from '../../../shared/lib/user.facade';
import type { FoodNutritionResponse, FoodVisionItem, FoodVisionResponse } from '../../../shared/models/ai.data';
import type { FoodRecognitionJob } from '../../../shared/models/food-recognition.data';
import { type ImageSelection, imageSelection } from '../../../shared/models/image-upload.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { publicImageUrl } from '../../../shared/models/semantics/image-location';
import { type SpeechRecognitionFailure, SpeechRecognitionService } from '../../../shared/platform/speech-recognition.service';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { FoodRecognitionHistoryDialogComponent } from '../food-recognition-history/food-recognition-history-dialog';
import { AiInputActionBarComponent } from './ai-input-action-bar';
import { AiInputBarComponent } from './ai-input-bar';
import type { AiInputBarMealDetails, AiInputBarResult } from './ai-input-bar.types';
import { AiPhotoResultComponent } from './ai-photo-result/ai-photo-result';

const RECOGNIZED_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T/;
const VISION_ITEMS: FoodVisionItem[] = [{ nameEn: 'egg', nameLocal: null, amount: 100, unit: 'g', confidence: 1 }];
const NUTRITION: FoodNutritionResponse = {
    calories: 155,
    protein: 12,
    fat: 10,
    carbs: 1,
    fiber: 0,
    alcohol: 0,
    items: [
        {
            name: 'egg',
            amount: 100,
            unit: 'g',
            calories: 155,
            protein: 12,
            fat: 10,
            carbs: 1,
            fiber: 0,
            alcohol: 0,
        },
    ],
};
const MEAL_DETAILS: AiInputBarMealDetails = {
    date: '2026-05-17',
    time: '09:30',
    comment: 'Breakfast',
};
const RECENT_JOB: FoodRecognitionJob = {
    id: entityId<'food-recognition'>('job-1'),
    imageAssetId: entityId<'image-asset'>('asset-1'),
    imageUrl: publicImageUrl('https://example.com/photo.jpg'),
    description: null,
    status: 'Succeeded',
    createdOnUtc: utcInstant('2026-05-17T00:00:00Z'),
    updatedOnUtc: utcInstant('2026-05-17T00:00:00Z'),
    vision: { items: VISION_ITEMS },
    nutrition: NUTRITION,
    errorCode: null,
    nutritionErrorCode: null,
};

type AiInputBarTestContext = {
    aiFoodService: {
        analyzeFoodImage: ReturnType<typeof vi.fn>;
        calculateNutrition: ReturnType<typeof vi.fn>;
        parseFoodText: ReturnType<typeof vi.fn>;
        resumeRecognition: ReturnType<typeof vi.fn>;
    };
    component: AiInputBarComponent;
    dialogService: {
        open: ReturnType<typeof vi.fn>;
    };
    fixture: ComponentFixture<AiInputBarComponent>;
    isPremium: ReturnType<typeof signal<boolean>>;
    navigationService: {
        navigateToPremiumAccessAsync: ReturnType<typeof vi.fn>;
    };
    userFacade: {
        acceptAiConsent: ReturnType<typeof vi.fn>;
        getInfoSilently: ReturnType<typeof vi.fn>;
        user: ReturnType<typeof signal<{ aiConsentAcceptedAt: string | null } | null>>;
    };
    speechRecognition: SpeechRecognitionMock;
};

type SpeechRecognitionMock = {
    isSupported: boolean;
    isListening: ReturnType<typeof signal<boolean>>;
    start: Mock<SpeechRecognitionService['start']>;
    stop: Mock<SpeechRecognitionService['stop']>;
    isOwnedBy: SpeechRecognitionService['isOwnedBy'];
};

type AiInputBarTestOptions = {
    aiConsentAcceptedAt?: string | null;
    isPremium?: boolean;
    speechSupported?: boolean;
    overlayUpload?: Observable<ImageSelection>;
};

async function configureAiInputBarAsync(options: AiInputBarTestOptions): Promise<Omit<AiInputBarTestContext, 'component' | 'fixture'>> {
    const aiFoodService = {
        parseFoodText: vi.fn().mockReturnValue(of({ items: VISION_ITEMS })),
        analyzeFoodImage: vi.fn().mockReturnValue(of({ items: VISION_ITEMS })),
        calculateNutrition: vi.fn().mockReturnValue(of(NUTRITION)),
        resumeRecognition: vi
            .fn()
            .mockReturnValue(of({ items: VISION_ITEMS, recognition: { id: RECENT_JOB.id, nutrition: NUTRITION, errorCode: null } })),
    };
    const aiConsentAcceptedAt: string | null =
        options.aiConsentAcceptedAt === undefined ? '2026-05-17T00:00:00Z' : options.aiConsentAcceptedAt;
    const userFacade = {
        user: signal({ aiConsentAcceptedAt }),
        getInfoSilently: vi.fn().mockReturnValue(of(null)),
        acceptAiConsent: vi.fn().mockReturnValue(of(void 0)),
    };
    const navigationService = { navigateToPremiumAccessAsync: vi.fn() };
    const isPremium = signal(options.isPremium ?? true);
    const speechRecognition = createSpeechRecognitionMock(options.speechSupported ?? false);
    const dialogService = {
        open: vi.fn(
            (
                component: unknown,
            ): {
                afterClosed: () => Observable<boolean | FoodRecognitionJob | undefined>;
                componentInstance?: null;
                componentRef?: null;
                close?: () => void;
            } =>
                component === AiPhotoResultComponent || component === FoodRecognitionHistoryDialogComponent
                    ? { componentInstance: null, componentRef: null, close: vi.fn(), afterClosed: () => NEVER }
                    : { afterClosed: () => of(true) },
        ),
    };

    await TestBed.configureTestingModule({
        imports: [AiInputBarComponent, AiInputActionBarComponent],
        providers: [
            provideTranslateTesting(),
            { provide: AiFoodFacade, useValue: aiFoodService },
            { provide: PrivacyConsentFacade, useValue: { ensureHealthConsentAsync: vi.fn().mockResolvedValue(true) } },
            {
                provide: UserFacade,
                useValue: userFacade,
            },
            { provide: AuthService, useValue: { isPremium, getUserId: (): string => 'ai-draft-user' } },
            { provide: LocalizationService, useValue: { getCurrentLanguage: (): string => 'en' } },
            { provide: NavigationService, useValue: navigationService },
            ...(options.overlayUpload === undefined ? [{ provide: FdUiDialogService, useValue: dialogService }] : []),
            {
                provide: ImageUploadFacade,
                useValue: {
                    requestUploadUrl: vi.fn(),
                    uploadToPresignedUrl: vi.fn(),
                    upload: vi.fn().mockReturnValue(options.overlayUpload ?? NEVER),
                    deleteAsset: vi.fn().mockReturnValue(of(void 0)),
                },
            },
            { provide: FrontendLoggerService, useValue: { warn: vi.fn() } },
            { provide: SpeechRecognitionService, useValue: speechRecognition },
        ],
    }).compileComponents();

    return { aiFoodService, dialogService, isPremium, navigationService, userFacade, speechRecognition };
}

async function setupAiInputBarAsync(mode: 'create' | 'emit' = 'emit', options: AiInputBarTestOptions = {}): Promise<AiInputBarTestContext> {
    const services = await configureAiInputBarAsync(options);
    const fixture = TestBed.createComponent(AiInputBarComponent);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('mode', mode);
    return { ...services, component, fixture };
}

function createSpeechRecognitionMock(isSupported: boolean): SpeechRecognitionMock {
    const isListening = signal(false);
    let activeOwner: object | undefined;
    return {
        isSupported,
        isListening,
        start: vi.fn<SpeechRecognitionService['start']>((_locale, _onTranscript, _onError, owner) => {
            activeOwner = owner;
            isListening.set(true);
            return true;
        }),
        stop: vi.fn<SpeechRecognitionService['stop']>(owner => {
            if (owner === undefined || activeOwner === owner) {
                isListening.set(false);
            }
        }),
        isOwnedBy: owner => activeOwner === owner,
    };
}

function reportSpeechFailure(speech: SpeechRecognitionMock, failure: SpeechRecognitionFailure): void {
    speech.isListening.set(false);
    const onError = speech.start.mock.calls.at(-1)?.[2];
    if (onError === undefined) {
        throw new Error('Speech error callback was not registered');
    }
    onError(failure);
}

const SPEECH_FAILURE_CASES: Array<[SpeechRecognitionFailure, string]> = [
    ['microphone-unavailable', 'AI_INPUT_BAR.VOICE_ERROR_MICROPHONE'],
    ['permission-denied', 'AI_INPUT_BAR.VOICE_ERROR_PERMISSION'],
    ['network', 'AI_INPUT_BAR.VOICE_ERROR_NETWORK'],
    ['failed', 'AI_INPUT_BAR.VOICE_ERROR_GENERIC'],
];

describe('AiInputBarComponent speech feedback', () => {
    it.each(SPEECH_FAILURE_CASES)('announces a safe %s error without submitting a meal', async (failure, key) => {
        const { component, fixture, speechRecognition, aiFoodService } = await setupAiInputBarAsync('emit', { speechSupported: true });
        fixture.detectChanges();
        await component['toggleMicAsync']();

        reportSpeechFailure(speechRecognition, failure);
        fixture.detectChanges();

        expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain(key);
        expect(component['isListening']()).toBe(false);
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
    });

    it('explains unsupported voice input and retains the text alternative', async () => {
        const { component, fixture, speechRecognition } = await setupAiInputBarAsync();
        fixture.detectChanges();

        await component['toggleMicAsync']();
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AI_INPUT_BAR.VOICE_ERROR_UNSUPPORTED');
        expect(host.querySelector('.ai-input-bar__input')).not.toBeNull();
        expect(speechRecognition.start).not.toHaveBeenCalled();
    });

    it('clears a failure on retry and stops normally without an alert', async () => {
        const { component, fixture, speechRecognition } = await setupAiInputBarAsync('emit', { speechSupported: true });
        fixture.detectChanges();
        await component['toggleMicAsync']();
        reportSpeechFailure(speechRecognition, 'network');
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).not.toBeNull();

        await component['toggleMicAsync']();
        fixture.detectChanges();

        expect(component['isListening']()).toBe(true);
        expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).toBeNull();
        await component['toggleMicAsync']();
        fixture.detectChanges();
        expect(component['isListening']()).toBe(false);
        expect(speechRecognition.stop).toHaveBeenCalledOnce();
        expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).toBeNull();
    });
});

describe('AiInputBarComponent speech recovery', () => {
    it('allows manual text after a failure and clears the obsolete speech alert', async () => {
        const { fixture, speechRecognition, aiFoodService } = await setupAiInputBarAsync('emit', { speechSupported: true });
        fixture.detectChanges();
        selectRecognitionControl(fixture, 'button[aria-label="MEAL_LIST.VOICE_MIC_TITLE"]', HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(speechRecognition.start).toHaveBeenCalledOnce();
        });
        reportSpeechFailure(speechRecognition, 'permission-denied');
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AI_INPUT_BAR.VOICE_ERROR_PERMISSION');
        const input = selectRecognitionControl(fixture, '.ai-input-bar__input', HTMLInputElement);

        input.value = 'two eggs';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(host.querySelector('.ai-input-bar__controls--text')).not.toBeNull();
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
        enterRecognitionText(fixture, '  three eggs  ');
        await vi.waitFor(() => {
            expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: 'three eggs' });
        });
    });

    it('clears local speech failure when the parent resets the input', async () => {
        const { component, fixture, speechRecognition } = await setupAiInputBarAsync('create', { speechSupported: true });
        fixture.detectChanges();
        await component['toggleMicAsync']();
        reportSpeechFailure(speechRecognition, 'failed');
        fixture.detectChanges();

        fixture.componentRef.setInput('clearToken', 1);
        fixture.detectChanges();

        expect(component['speechErrorKey']()).toBeNull();
        expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).toBeNull();
    });

    it('waits for transcript review and submits a corrected draft as voice recognition', async () => {
        const { component, fixture, speechRecognition, aiFoodService } = await setupAiInputBarAsync('emit', { speechSupported: true });
        fixture.detectChanges();
        await component['toggleMicAsync']();
        expect(component.hasDraft()).toBe(true);
        const onTranscript = requiredItem(speechRecognition.start.mock.calls, 0)[1];

        onTranscript('two eggs');
        await fixture.whenStable();

        fixture.detectChanges();
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
        expect(selectRecognitionControl(fixture, '.ai-input-bar__input', HTMLInputElement).value).toBe('two eggs');
        expect(selectRecognitionControl(fixture, '[role="status"]', HTMLElement).textContent).toContain('AI_INPUT_BAR.VOICE_REVIEW');
        enterRecognitionText(fixture, 'three eggs');
        await vi.waitFor(() => {
            expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: 'three eggs' });
        });
        expect(component['recognition'].textSubmission()?.source).toBe('Voice');
        expect(component['speechErrorKey']()).toBeNull();

        component['onTextAddToMeal'](MEAL_DETAILS);
        expect(component.hasDraft()).toBe(false);
        expect(speechRecognition.isListening()).toBe(false);
    });
});

function createBrowserRecognition(): {
    onresult: Mock<(event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void>;
    onerror: Mock<(event: { error: string }) => void>;
    onend: Mock<() => void>;
    start: Mock;
    stop: Mock;
} {
    return { onresult: vi.fn(), onerror: vi.fn(), onend: vi.fn(), start: vi.fn(), stop: vi.fn() };
}

describe('AiInputBarComponent browser speech takeover', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('keeps manually typed text when its earlier recording delivers a final transcript', async () => {
        const recognition = createBrowserRecognition();
        vi.stubGlobal('SpeechRecognition', function BrowserRecognition() {
            return recognition;
        });
        TestBed.overrideProvider(SpeechRecognitionService, { useFactory: () => new SpeechRecognitionService() });
        const { fixture, aiFoodService } = await setupAiInputBarAsync();
        fixture.detectChanges();
        selectRecognitionControl(fixture, 'button[aria-label="MEAL_LIST.VOICE_MIC_TITLE"]', HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(recognition.start).toHaveBeenCalledOnce();
        });
        fixture.detectChanges();

        const typed = 'three eggs';
        const input = selectRecognitionControl(fixture, '.ai-input-bar__input', HTMLInputElement);
        expect(input.disabled).toBe(false);
        input.value = typed;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        recognition.onresult({ results: [[{ transcript: 'old spoken draft' }]] });
        recognition.onend();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(input.value).toBe(typed);
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
        expect(recognition.stop).toHaveBeenCalledOnce();

        selectRecognitionControl(fixture, 'button[aria-label="AI_INPUT_BAR.ADD_ACTION"]', HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: typed });
        });
    });

    it('keeps a replacement microphone active when the removed composer receives a late browser error', async () => {
        const previous = createBrowserRecognition();
        const current = createBrowserRecognition();
        const construct = vi.fn<() => typeof previous>().mockReturnValueOnce(previous).mockReturnValueOnce(current);
        vi.stubGlobal('SpeechRecognition', function BrowserRecognition() {
            return construct();
        });
        TestBed.overrideProvider(SpeechRecognitionService, { useFactory: () => new SpeechRecognitionService() });
        const { fixture } = await setupAiInputBarAsync();
        const micSelector = 'button[aria-label="MEAL_LIST.VOICE_MIC_TITLE"]';
        fixture.detectChanges();
        selectRecognitionControl(fixture, micSelector, HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(previous.start).toHaveBeenCalledOnce();
        });
        fixture.destroy();
        expect(previous.stop).toHaveBeenCalledOnce();

        const replacement = TestBed.createComponent(AiInputBarComponent);
        replacement.detectChanges();
        const mic = selectRecognitionControl(replacement, micSelector, HTMLButtonElement);
        mic.click();
        await vi.waitFor(() => {
            expect(current.start).toHaveBeenCalledOnce();
        });

        previous.onerror({ error: 'network' });
        previous.onend();
        replacement.detectChanges();
        expect(mic.getAttribute('aria-pressed')).toBe('true');
        const host = replacement.nativeElement as HTMLElement;
        expect(host.querySelector('.ai-input-bar__speech-error')).toBeNull();

        current.onerror({ error: 'audio-capture' });
        replacement.detectChanges();
        expect(mic.getAttribute('aria-pressed')).toBe('false');
        expect(host.querySelector('.ai-input-bar__speech-error')?.textContent).toContain('AI_INPUT_BAR.VOICE_ERROR_MICROPHONE');
    });
});

describe('AiInputBarComponent native microphone Stop', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it.each([
        { typedAfterStop: false, outcome: 'accepts the final transcript without manual input' },
        { typedAfterStop: true, outcome: 'ignores its final transcript after manual input' },
    ])('$outcome after the user presses Stop', async ({ typedAfterStop }) => {
        const recognition = createBrowserRecognition();
        vi.stubGlobal('SpeechRecognition', function BrowserRecognition() {
            return recognition;
        });
        TestBed.overrideProvider(SpeechRecognitionService, { useFactory: () => new SpeechRecognitionService() });
        const { fixture, aiFoodService } = await setupAiInputBarAsync();
        fixture.detectChanges();
        const microphone = selectRecognitionControl(fixture, 'button[aria-label="MEAL_LIST.VOICE_MIC_TITLE"]', HTMLButtonElement);
        microphone.click();
        await vi.waitFor(() => {
            expect(recognition.start).toHaveBeenCalledOnce();
        });
        fixture.detectChanges();
        microphone.click();
        expect(recognition.stop).toHaveBeenCalledOnce();

        const input = selectRecognitionControl(fixture, '.ai-input-bar__input', HTMLInputElement);
        const typed = 'three eggs';
        const transcript = 'spoken breakfast';
        if (typedAfterStop) {
            input.value = typed;
            input.dispatchEvent(new Event('input', { bubbles: true }));
        }

        recognition.onresult({ results: [[{ transcript }]] });
        recognition.onend();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(input.value).toBe(typedAfterStop ? typed : transcript);
        expect(recognition.stop).toHaveBeenCalledOnce();
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
        selectRecognitionControl(fixture, 'button[aria-label="AI_INPUT_BAR.ADD_ACTION"]', HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: typedAfterStop ? typed : transcript });
        });
    });
});

describe('AiInputBarComponent speech ownership', () => {
    it('stops recording when its composer is collapsed while preserving the text draft', async () => {
        const { component, fixture, speechRecognition } = await setupAiInputBarAsync('create', { speechSupported: true });
        fixture.detectChanges();
        component['voiceText'].set('Dinner draft');
        await component['toggleMicAsync']();
        expect(speechRecognition.isListening()).toBe(true);

        fixture.componentRef.setInput('active', false);
        fixture.detectChanges();

        expect(speechRecognition.isListening()).toBe(false);
        expect(component['voiceText']()).toBe('Dinner draft');
    });

    it('does not start recording if a composer is collapsed while consent is pending', async () => {
        const { component, fixture, speechRecognition, userFacade } = await setupAiInputBarAsync('create', {
            speechSupported: true,
            aiConsentAcceptedAt: null,
        });
        const user = new Subject<{ aiConsentAcceptedAt: string }>();
        userFacade.getInfoSilently.mockReturnValueOnce(user);
        fixture.detectChanges();
        const recording = component['toggleMicAsync']();
        await vi.waitUntil(() => userFacade.getInfoSilently.mock.calls.length === 1);
        fixture.componentRef.setInput('active', false);
        fixture.detectChanges();
        user.next({ aiConsentAcceptedAt: '2026-05-17T00:00:00Z' });
        await recording;

        expect(speechRecognition.start).not.toHaveBeenCalled();
    });

    it('restores typed text after the Premium action destroys and remounts the input', async () => {
        const { component, fixture, navigationService, aiFoodService } = await setupAiInputBarAsync('create', { isPremium: false });
        component['voiceText'].set('  Два яйца и чай  ');
        await component['submitTextAsync']();
        expect(navigationService.navigateToPremiumAccessAsync).toHaveBeenCalledOnce();
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
        fixture.destroy();
        const returned = TestBed.createComponent(AiInputBarComponent);
        returned.componentRef.setInput('mode', 'create');
        returned.detectChanges();
        await returned.whenStable();
        expect(returned.componentInstance['voiceText']()).toBe('  Два яйца и чай  ');
    });

    it('disables only another microphone and preserves the owner recording through unrelated cleanup', async () => {
        const { component, fixture, speechRecognition } = await setupAiInputBarAsync('emit', { speechSupported: true });
        const otherInput = TestBed.createComponent(AiInputBarComponent);
        fixture.detectChanges();
        otherInput.detectChanges();
        await component['toggleMicAsync']();
        const owner = requiredItem(speechRecognition.start.mock.calls, 0)[3];
        otherInput.detectChanges();
        const otherHost = otherInput.nativeElement as HTMLElement;
        const microphone = otherHost.querySelector<HTMLButtonElement>('button[aria-label="MEAL_LIST.VOICE_MIC_TITLE"]');
        expect(microphone?.disabled).toBe(true);
        expect(microphone?.getAttribute('title')).toBe('DISABLED_HINTS.OPERATION_BUSY');
        expect(otherHost.querySelector<HTMLInputElement>('.ai-input-bar__input')?.disabled).toBe(false);
        expect(otherHost.querySelector<HTMLButtonElement>('button[aria-label="AI_INPUT_BAR.PHOTO_TITLE"]')?.disabled).toBe(false);
        await otherInput.componentInstance['toggleMicAsync']();
        expect(speechRecognition.start).toHaveBeenCalledOnce();

        otherInput.destroy();

        expect(speechRecognition.isListening()).toBe(true);
        expect(component['isListening']()).toBe(true);
        fixture.destroy();
        expect(speechRecognition.isListening()).toBe(false);
        expect(speechRecognition.stop).toHaveBeenLastCalledWith(owner);
    });

    it('does not start recording after a pending consent check outlives the input', async () => {
        const { component, fixture, speechRecognition, userFacade } = await setupAiInputBarAsync('emit', {
            speechSupported: true,
            aiConsentAcceptedAt: null,
        });
        const user = new Subject<{ aiConsentAcceptedAt: string }>();
        userFacade.getInfoSilently.mockReturnValueOnce(user);
        fixture.detectChanges();
        const recording = component['toggleMicAsync']();
        await vi.waitUntil(() => userFacade.getInfoSilently.mock.calls.length === 1);

        fixture.destroy();
        user.next({ aiConsentAcceptedAt: '2026-05-17T00:00:00Z' });
        await recording;

        expect(speechRecognition.start).not.toHaveBeenCalled();
    });
});

describe('Rendered AI composer entry points', () => {
    it('leaves another composer’s microphone active when the first consent check returns late', async () => {
        const { fixture, speechRecognition } = await setupAiInputBarAsync('emit', { speechSupported: true });
        const firstConsent = new Subject<boolean>();
        const checkConsent = vi
            .spyOn(TestBed.inject(PrivacyConsentFacade), 'ensureHealthConsentAsync')
            .mockReturnValueOnce(firstValueFrom(firstConsent));
        const other = TestBed.createComponent(AiInputBarComponent);
        fixture.detectChanges();
        other.detectChanges();
        const selector = 'button[aria-label="MEAL_LIST.VOICE_MIC_TITLE"]';
        const firstMic = selectRecognitionControl(fixture, selector, HTMLButtonElement);
        const otherMic = selectRecognitionControl(other, selector, HTMLButtonElement);

        firstMic.click();
        expect(checkConsent).toHaveBeenCalledOnce();
        otherMic.click();
        await vi.waitFor(() => {
            expect(speechRecognition.start).toHaveBeenCalledOnce();
        });

        firstConsent.next(true);
        firstConsent.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        other.detectChanges();

        expect(speechRecognition.start).toHaveBeenCalledOnce();
        expect(firstMic.disabled).toBe(true);
        expect(otherMic.getAttribute('aria-pressed')).toBe('true');
    });

    it('ignores blank input on Enter and recognizes only the next nonempty description', async () => {
        const { fixture, aiFoodService } = await setupAiInputBarAsync();
        const checkConsent = vi.spyOn(TestBed.inject(PrivacyConsentFacade), 'ensureHealthConsentAsync');
        fixture.detectChanges();
        enterRecognitionText(fixture, '   ');
        await fixture.whenStable();

        expect(checkConsent).not.toHaveBeenCalled();
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
        enterRecognitionText(fixture, '  eggs  ');

        await vi.waitFor(() => {
            expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: 'eggs' });
        });
    });
});

describe('AiInputActionBarComponent drafts', () => {
    it('reports text immediately and keeps a pending or unadded result across collapse until dismissed', async () => {
        const { aiFoodService } = await configureAiInputBarAsync({});
        const recognition = new Subject<FoodVisionResponse>();
        aiFoodService.parseFoodText.mockReturnValueOnce(recognition);
        const fixture = TestBed.createComponent(AiInputActionBarComponent);
        const bar = fixture.componentInstance;
        fixture.detectChanges();
        const input = selectRecognitionControl(fixture, '.ai-input-bar__input', HTMLInputElement);
        input.value = '   ';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        expect(bar.hasDraft()).toBe(false);
        input.value = 'egg';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        expect(bar.hasDraft()).toBe(true);
        const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        input.dispatchEvent(enter);
        expect(enter.defaultPrevented).toBe(true);
        await vi.waitFor(() => {
            expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: 'egg' });
        });

        fixture.componentRef.setInput('active', false);
        fixture.detectChanges();
        expect(bar.hasDraft()).toBe(true);
        recognition.next({ items: VISION_ITEMS });
        recognition.complete();
        fixture.componentRef.setInput('active', true);
        fixture.detectChanges();
        expect(input.value).toBe('egg');
        expect(input.disabled).toBe(false);
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        expect(bar.hasDraft()).toBe(true);
        selectRecognitionControl(fixture, '.ai-input-bar__result-panel button[aria-label="COMMON.CANCEL"]', HTMLButtonElement).click();
        expect(bar.hasDraft()).toBe(false);
    });

    it('detaches pending recognition when an editor replaces its composer', async () => {
        const { aiFoodService, component, fixture } = await setupAiInputBarAsync();
        const recognition = new Subject<FoodVisionResponse>();
        aiFoodService.parseFoodText.mockReturnValueOnce(recognition);
        fixture.detectChanges();
        enterRecognitionText(fixture, 'egg');
        await vi.waitFor(() => {
            expect(recognition.observed).toBe(true);
        });
        expect(component.hasDraft()).toBe(true);
        fixture.destroy();
        expect(recognition.observed).toBe(false);

        const replacement = TestBed.createComponent(AiInputBarComponent);
        replacement.detectChanges();
        recognition.next({ items: VISION_ITEMS });
        recognition.complete();
        replacement.detectChanges();
        expect(aiFoodService.calculateNutrition).not.toHaveBeenCalled();
        expect(selectRecognitionControl(replacement, '.ai-input-bar__input', HTMLInputElement).value).toBe('');
        expect(replacement.componentInstance.hasDraft()).toBe(false);
    });

    it('persists the child editor when quick add requests a draft save', async () => {
        await configureAiInputBarAsync({ isPremium: true, speechSupported: true });
        const fixture = TestBed.createComponent(AiInputActionBarComponent);
        fixture.componentRef.setInput('mode', 'create');
        fixture.detectChanges();
        const save = vi.spyOn(AiInputBarComponent.prototype, 'saveDraft');
        fixture.componentInstance.saveDraft();
        expect(save).toHaveBeenCalledOnce();
        save.mockRestore();
    });
});
describe('AiInputActionBarComponent meal entry', () => {
    it('applies the widget finish only when requested by the dashboard', async () => {
        await configureAiInputBarAsync({ isPremium: false, speechSupported: true });
        const fixture = TestBed.createComponent(AiInputActionBarComponent);
        fixture.detectChanges();
        const composer = selectRecognitionControl(fixture, '.ai-input-bar__composer', HTMLDivElement);
        expect(composer.classList).toContain('fd-ui-card-surface');
        expect(composer.classList).not.toContain('fd-ui-card-surface--widget');
        fixture.componentRef.setInput('surface', 'widget');
        fixture.detectChanges();
        expect(composer.classList).toContain('fd-ui-card-surface--widget');
    });
    it.each([
        { isPremium: false, mode: 'create' },
        { isPremium: false, mode: 'emit' },
        { isPremium: true, mode: 'create' },
        { isPremium: true, mode: 'emit' },
    ])('shows the same meal entry controls in $mode mode with isPremium=$isPremium', async ({ isPremium, mode }) => {
        const { dialogService } = await configureAiInputBarAsync({ isPremium, speechSupported: true });
        const fixture = TestBed.createComponent(AiInputActionBarComponent);
        fixture.componentRef.setInput('mode', mode);
        const manualAction = vi.fn();
        fixture.componentInstance.manualAction.subscribe(manualAction);
        fixture.detectChanges();

        const input = selectRecognitionControl(fixture, '.ai-input-bar__input', HTMLInputElement);
        const camera = selectRecognitionControl(fixture, 'button[aria-label="AI_INPUT_BAR.PHOTO_TITLE"]', HTMLButtonElement);
        const microphone = selectRecognitionControl(fixture, 'button[aria-label="MEAL_LIST.VOICE_MIC_TITLE"]', HTMLButtonElement);
        for (const control of [input, camera, microphone]) {
            expect(control.closest('[hidden]')).toBeNull();
        }
        const manual = selectRecognitionControl(fixture, '.ai-input-bar__manual-actions button', HTMLButtonElement);
        const history = selectRecognitionControl(fixture, '.ai-input-bar__history button', HTMLButtonElement);
        expect(manual.closest('[hidden]')).toBeNull();
        expect(manual.getAttribute('aria-label')).toBe('AI_INPUT_BAR.MANUAL_ACTION');
        expect(manual.classList.contains('fd-ui-button--secondary')).toBe(true);
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.ai-input-bar__badge') !== null).toBe(!isPremium);
        expect(history.closest('[hidden]')).toBeNull();
        manual.click();
        expect(manualAction).toHaveBeenCalledOnce();
        expect(dialogService.open).not.toHaveBeenCalled();
        history.click();
        expect(dialogService.open).toHaveBeenCalledExactlyOnceWith(FoodRecognitionHistoryDialogComponent, expect.anything());

        fixture.componentRef.setInput('isProcessing', true);
        fixture.detectChanges();
        expect(manual.disabled).toBe(true);
        expect(history.disabled).toBe(true);
    });
});

describe('AiInputActionBarComponent meal prompt', () => {
    it('shows the meal context at rest and an example while typing without changing the accessible name', async () => {
        const { fixture } = await setupAiInputBarAsync('create');
        fixture.detectChanges();
        const input = selectRecognitionControl(fixture, '.ai-input-bar__input', HTMLInputElement);
        expect(input.placeholder).toBe('AI_INPUT_BAR.SHORT_PLACEHOLDER');

        fixture.componentRef.setInput('mealType', 'Lunch');
        fixture.detectChanges();
        expect(input.placeholder).toBe('AI_INPUT_BAR.LUNCH_PLACEHOLDER');
        const wideInput = 400;
        const narrowInput = 140;
        const inputRect = vi.spyOn(input, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, wideInput));
        fixture.componentRef.setInput('historyLabelKey', 'MEALS_PREVIEW.HISTORY_ACTION');
        input.focus();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(input.placeholder).toBe('AI_INPUT_BAR.FULL_EXAMPLE');
        fixture.componentRef.setInput('inlineMeal', 'Lunch');
        fixture.detectChanges();
        expect(input.placeholder).toBe('AI_INPUT_BAR.LUNCH_PLACEHOLDER');

        inputRect.mockReturnValue(new DOMRect(0, 0, narrowInput));
        fixture.componentRef.setInput('historyLabelKey', null);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(input.placeholder).toBe('AI_INPUT_BAR.COMPACT_LUNCH');

        const smallestInput = 86;
        inputRect.mockReturnValue(new DOMRect(0, 0, smallestInput));
        fixture.componentRef.setInput('historyLabelKey', 'MEALS_PREVIEW.HISTORY_ACTION');
        fixture.detectChanges();
        await fixture.whenStable();
        expect(input.placeholder).toBe('Lunch');
        expect(input.getAttribute('aria-label')).toBe('AI_INPUT_BAR.COMPACT_LUNCH');
        fixture.componentRef.setInput('inlineMeal', null);
        fixture.detectChanges();
        expect(input.placeholder).toBe('AI_INPUT_BAR.EXAMPLE');
        expect(input.getAttribute('aria-label')).toBe('MEAL_LIST.VOICE_PLACEHOLDER');
        input.blur();
        fixture.detectChanges();
        expect(input.placeholder).toBe('AI_INPUT_BAR.SHORT_PLACEHOLDER');

        fixture.componentRef.setInput('mode', 'emit');
        fixture.detectChanges();
        expect(input.placeholder).toBe('AI_INPUT_BAR.EDITOR_PLACEHOLDER');
    });
});

describe('AiInputBarComponent history access', () => {
    it('opens recent recognitions from the food input', async () => {
        const { dialogService, fixture } = await setupAiInputBarAsync();
        fixture.detectChanges();
        const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button'));
        const historyButton = buttons.find(button => button.textContent.includes('AI_RECOGNITION.SHOW_RECENT'));

        expect(historyButton).toBeDefined();
        expect(historyButton?.getAttribute('aria-label')).toBe('AI_RECOGNITION.SHOW_RECENT');
        historyButton?.click();

        expect(dialogService.open).toHaveBeenCalledOnce();
    });
});

describe('AiInputBarComponent diary time', () => {
    it('captures the diary clock once per new recognition and keeps it on retry', async () => {
        const { component, fixture, dialogService } = await setupAiInputBarAsync('create');
        const original = new Date('2026-12-22T10:00:00Z');
        const clock = vi.fn(() => ({ zone: 'Europe/Moscow', original }));
        fixture.componentRef.setInput('captureMealClock', clock);
        fixture.detectChanges();
        expect(clock).not.toHaveBeenCalled();
        component['voiceText'].set('eggs');
        await component['submitTextAsync']();
        expect(component['textClock']()?.original).toBe(original);
        await component['submitTextAsync']();
        expect(component['textClock']()?.original).toBe(original);
        await component['onTextReanalyzeAsync']();
        expect(clock).toHaveBeenCalledOnce();
        component['dismissTextResult']();
        component['voiceText'].set('oats');
        await component['submitTextAsync']('Voice');
        expect(clock).toHaveBeenCalledTimes(2);
        component['dismissTextResult']();
        component['onPhotoPreparationStarted']('blob:local-preview');
        const recognitionCount = 3;
        expect(clock).toHaveBeenCalledTimes(recognitionCount);
        expect(dialogService.open).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                data: expect.objectContaining({ initialMealInstant: original, initialMealTimeZone: 'Europe/Moscow' }) as unknown,
            }),
        );
    });
});

describe('AiInputBarComponent recognition identity', () => {
    it('keeps reviewed answers, source and operation until a revised query also has valid nutrition', async () => {
        const { component, fixture, aiFoodService } = await setupAiInputBarAsync('create');
        const create = vi.fn<(value: AiInputBarResult) => void>();
        component.mealCreateRequested.subscribe(create);
        fixture.detectChanges();
        const clarifications = [{ itemIndex: 0, question: 'How many eggs?', options: [] }];
        aiFoodService.parseFoodText.mockReturnValueOnce(of({ items: VISION_ITEMS, clarifications }));
        component['voiceText'].set('eggs');
        await component['submitTextAsync']('Voice');
        const amount = 150;
        component['onTextEditApplied']({ items: [{ ...requiredItem(VISION_ITEMS, 0), amount }], nutrition: NUTRITION });
        component['onTextAddToMeal'](MEAL_DETAILS);
        const original = requiredItem(create.mock.calls, 0)[0];
        expect(original).toMatchObject({ notes: 'eggs', source: 'Voice', items: [{ amount }] });

        component['onTextInput']('boiled eggs');
        aiFoodService.calculateNutrition.mockReturnValueOnce(throwError(() => new Error('offline')));
        await component['submitTextAsync']();
        expect(component['textClarifications']()).toEqual(clarifications);
        expect(component['voiceText']()).toBe('boiled eggs');
        component['onTextAddToMeal'](MEAL_DETAILS);
        expect(requiredItem(create.mock.calls, 1)[0]).toEqual(original);

        await component['submitTextAsync']();
        expect(component['textClarifications']()).toEqual([]);
        component['onTextAddToMeal'](MEAL_DETAILS);
        const updated = requiredItem(create.mock.calls, 2)[0];
        expect(updated).toMatchObject({ notes: 'boiled eggs', source: 'Text' });
        expect(updated.operationId).not.toBe(original.operationId);
    });

    it('uses one operation and recognition time when a reviewed voice result is saved again', async () => {
        const { component, fixture } = await setupAiInputBarAsync('create');
        const create = vi.fn<(value: AiInputBarResult) => void>();
        component.mealCreateRequested.subscribe(create);
        fixture.detectChanges();
        component['voiceText'].set('eggs');
        await component['submitTextAsync']('Voice');
        component['onTextAddToMeal']({ ...MEAL_DETAILS, mealType: 'LUNCH' });
        component['onTextAddToMeal']({ ...MEAL_DETAILS, mealType: 'LUNCH' });
        const first = requiredItem(create.mock.calls, 0)[0];
        expect(first.operationId).toBeTypeOf('string');
        expect(first).toMatchObject({ source: 'Voice', notes: 'eggs', mealType: 'LUNCH' });
        expect(requiredItem(create.mock.calls, 1)[0]).toEqual(first);
    });
});

describe('AiInputBarComponent text recognition', () => {
    it('provides an accessible name for the text input', async () => {
        const { fixture } = await setupAiInputBarAsync();
        fixture.detectChanges();

        const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('.ai-input-bar__input');

        expect(input?.getAttribute('aria-label')).toBeTruthy();
    });

    it('runs text recognition and nutrition calculation', async () => {
        const { aiFoodService, component, fixture } = await setupAiInputBarAsync();
        component['voiceText'].set(' eggs ');
        fixture.detectChanges();

        await component['submitTextAsync']();

        expect(aiFoodService.parseFoodText).toHaveBeenCalledWith({ text: 'eggs' });
        expect(aiFoodService.calculateNutrition).toHaveBeenCalledWith({ items: VISION_ITEMS });
        expect(component['textSubmittedQuery']()).toBe('eggs');
        expect(component['textNutrition']()).toEqual(NUTRITION);
    });

    it('emits recognized meal in emit mode and clears state', async () => {
        const { component, fixture } = await setupAiInputBarAsync('emit');
        const recognizedSpy = vi.fn<(result: AiInputBarResult) => void>();
        component['mealRecognized'].subscribe(result => {
            recognizedSpy(result);
        });
        component['recognition'].textSubmission.set({ query: 'eggs', source: 'Text' });
        component['textResults'].set(VISION_ITEMS);
        component['textNutrition'].set(NUTRITION);
        fixture.detectChanges();

        component['onTextAddToMeal'](MEAL_DETAILS);

        expect(recognizedSpy).toHaveBeenCalledOnce();
        const recognizedResult = requiredItem(recognizedSpy.mock.calls, 0)[0];
        expect(recognizedResult.source).toBe('Text');
        expect(recognizedResult.notes).toBe('eggs');
        expect(recognizedResult.date).toBe('2026-05-17');
        expect(recognizedResult.time).toBe('09:30');
        expect(recognizedResult.recognizedAtUtc).toMatch(RECOGNIZED_AT_PATTERN);
        expect(component['voiceText']()).toBe('');
        expect(component['hasTextResult']()).toBe(false);
    });

    it('emits created meal in create mode without clearing until parent confirms success', async () => {
        const { component, fixture } = await setupAiInputBarAsync('create');
        const createSpy = vi.fn<(result: AiInputBarResult) => void>();
        component['mealCreateRequested'].subscribe(result => {
            createSpy(result);
        });
        component['recognition'].textSubmission.set({ query: 'eggs', source: 'Text' });
        component['textResults'].set(VISION_ITEMS);
        component['textNutrition'].set(NUTRITION);
        fixture.detectChanges();

        component['onTextAddToMeal'](MEAL_DETAILS);

        expect(createSpy).toHaveBeenCalledOnce();
        expect(component['hasTextResult']()).toBe(true);
    });

    it('clears create mode state when clear token changes', async () => {
        const { component, fixture } = await setupAiInputBarAsync('create');
        component['recognition'].textSubmission.set({ query: 'eggs', source: 'Text' });
        component['textResults'].set(VISION_ITEMS);
        component['textNutrition'].set(NUTRITION);
        fixture.detectChanges();

        fixture.componentRef.setInput('clearToken', 1);
        fixture.detectChanges();

        expect(component['voiceText']()).toBe('');
        expect(component['hasTextResult']()).toBe(false);
    });

    it('does not request nutrition for empty edited items', async () => {
        const { aiFoodService, component, fixture } = await setupAiInputBarAsync('create');
        component['textResults'].set(VISION_ITEMS);
        component['textNutrition'].set(NUTRITION);
        fixture.detectChanges();

        component['onTextEditApplied']({ items: [], nutrition: null });

        expect(aiFoodService.calculateNutrition).not.toHaveBeenCalled();
        expect(component['textErrorKey']()).toBe('AI_INPUT_BAR.EMPTY_ITEMS_ERROR');
    });
});

describe('AiInputBarComponent access gates and errors', () => {
    it('stops recording and ignores a late transcript when Premium access ends', async () => {
        const { component, dialogService, fixture, isPremium, speechRecognition, aiFoodService } = await setupAiInputBarAsync('create', {
            speechSupported: true,
        });
        fixture.detectChanges();
        await component['toggleMicAsync']();
        const onTranscript = requiredItem(speechRecognition.start.mock.calls, 0)[1];
        expect(speechRecognition.isListening()).toBe(true);

        isPremium.set(false);
        fixture.detectChanges();
        expect(speechRecognition.isListening()).toBe(false);
        onTranscript('two eggs');
        expect(component['voiceText']()).toBe('');
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
    });

    it('opens premium dialog and navigates when non-premium user confirms upgrade', async () => {
        const { aiFoodService, component, dialogService, fixture, navigationService } = await setupAiInputBarAsync('emit', {
            isPremium: false,
        });
        component['voiceText'].set('eggs');
        fixture.detectChanges();

        await component['submitTextAsync']();

        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(navigationService.navigateToPremiumAccessAsync).toHaveBeenCalledOnce();
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
    });

    it('asks for AI consent when cached and fresh user do not have it', async () => {
        const { aiFoodService, component, dialogService, fixture, userFacade } = await setupAiInputBarAsync('emit', {
            aiConsentAcceptedAt: null,
        });
        component['voiceText'].set('eggs');
        fixture.detectChanges();

        await component['submitTextAsync']();

        expect(userFacade.getInfoSilently).toHaveBeenCalledOnce();
        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(userFacade.acceptAiConsent).toHaveBeenCalledOnce();
        expect(aiFoodService.parseFoodText).toHaveBeenCalledWith({ text: 'eggs' });
    });

    it('maps text analysis quota errors to text error key', async () => {
        const { aiFoodService, component, fixture } = await setupAiInputBarAsync();
        aiFoodService.parseFoodText.mockReturnValueOnce(throwError(() => ({ status: HttpStatusCode.TooManyRequests })));
        component['voiceText'].set('eggs');
        fixture.detectChanges();

        await component['submitTextAsync']();

        expect(component['textErrorKey']()).toBe('AI_INPUT_BAR.TEXT_ERROR_QUOTA');
        expect(component['textIsAnalyzing']()).toBe(false);
        expect(aiFoodService.calculateNutrition).not.toHaveBeenCalled();
    });
});

describe('Premium prompts from the rendered AI composer', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('dismisses the camera upgrade prompt without opening the file picker or requesting consent', async () => {
        vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
        const { fixture, navigationService } = await setupAiInputBarAsync('emit', { isPremium: false, overlayUpload: NEVER });
        const askHealthConsent = vi.spyOn(TestBed.inject(PrivacyConsentFacade), 'ensureHealthConsentAsync');
        const dialogs = TestBed.inject(FdUiDialogService);
        fixture.detectChanges();
        const camera = selectRecognitionControl(fixture, 'button[aria-label="AI_INPUT_BAR.PHOTO_TITLE"]', HTMLButtonElement);
        const fileInput = selectRecognitionControl(fixture, 'input[type="file"]', HTMLInputElement);
        const openNativePicker = vi.spyOn(fileInput, 'click').mockImplementation(() => {});

        try {
            camera.click();
            await vi.waitFor(() => {
                expect(document.querySelector('fd-premium-required-dialog')?.textContent).toContain('AI.PREMIUM_DIALOG.TITLE');
            });
            const cancel = Array.from(document.querySelectorAll<HTMLButtonElement>('fd-premium-required-dialog button')).find(button =>
                button.textContent.includes('AI.PREMIUM_DIALOG.CANCEL'),
            );
            expect(cancel).toBeDefined();
            cancel?.click();
            await vi.waitFor(() => {
                expect(document.querySelector('fd-premium-required-dialog')).toBeNull();
            });
            expect(askHealthConsent).not.toHaveBeenCalled();
            expect(openNativePicker).not.toHaveBeenCalled();
            expect(navigationService.navigateToPremiumAccessAsync).not.toHaveBeenCalled();
        } finally {
            dialogs.closeAll();
        }
    });

    it('closes the microphone upgrade prompt when the composer is removed', async () => {
        vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
        const { fixture, navigationService, speechRecognition } = await setupAiInputBarAsync('emit', {
            isPremium: false,
            speechSupported: true,
            overlayUpload: NEVER,
        });
        const askHealthConsent = vi.spyOn(TestBed.inject(PrivacyConsentFacade), 'ensureHealthConsentAsync');
        const dialogs = TestBed.inject(FdUiDialogService);
        fixture.detectChanges();
        const microphone = selectRecognitionControl(fixture, 'button[aria-label="MEAL_LIST.VOICE_MIC_TITLE"]', HTMLButtonElement);

        try {
            microphone.click();
            await vi.waitFor(() => {
                expect(document.querySelector('fd-premium-required-dialog')?.textContent).toContain('AI.PREMIUM_DIALOG.TITLE');
            });
            fixture.destroy();
            await vi.waitFor(() => {
                expect(document.querySelector('fd-premium-required-dialog')).toBeNull();
            });
            expect(askHealthConsent).not.toHaveBeenCalled();
            expect(speechRecognition.start).not.toHaveBeenCalled();
            expect(navigationService.navigateToPremiumAccessAsync).not.toHaveBeenCalled();
        } finally {
            dialogs.closeAll();
        }
    });
});

describe('AiInputBarComponent recognition recovery', () => {
    it('retries only a failed nutrition calculation and ignores repeated retries after success', async () => {
        const { component, aiFoodService, fixture } = await setupAiInputBarAsync();
        fixture.detectChanges();
        aiFoodService.calculateNutrition.mockReturnValueOnce(throwError(() => new Error('offline')));
        component['voiceText'].set('eggs');
        await component['submitTextAsync']();
        expect(component['textNutrition']()).toBeNull();
        await component['onTextRetryNutritionAsync']();
        await component['onTextRetryNutritionAsync']();
        expect(component['textNutrition']()).toEqual(NUTRITION);
        expect(aiFoodService.parseFoodText).toHaveBeenCalledOnce();
        expect(aiFoodService.calculateNutrition).toHaveBeenCalledTimes(2);
    });

    it('rejects a pending retry when the user has dismissed the text review', async () => {
        const { component, aiFoodService, fixture } = await setupAiInputBarAsync();
        fixture.detectChanges();
        aiFoodService.calculateNutrition.mockReturnValueOnce(throwError(() => new Error('offline')));
        component['voiceText'].set('eggs');
        await component['submitTextAsync']();
        const retry = component['onTextRetryNutritionAsync']();
        component['dismissTextResult']();
        await retry;
        expect(aiFoodService.calculateNutrition).toHaveBeenCalledOnce();
        expect(component['textNutrition']()).toBeNull();
    });

    it('ignores photo confirmations during and after dismissal', async () => {
        const { component, aiFoodService, fixture } = await setupAiInputBarAsync();
        fixture.detectChanges();
        component['onPhotoSelected'](imageSelection('https://example.com/photo.jpg', 'asset-1'));
        const confirmation = component['onPhotoConfirmedAsync']('');
        component['dismissPhotoResult']();
        await confirmation;
        await component['onPhotoConfirmedAsync']('');
        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
    });

    it('stops dictation and defaults an edited result without a submitted query to text', async () => {
        const { component, fixture, speechRecognition } = await setupAiInputBarAsync('emit', { speechSupported: true });
        const emit = vi.fn<(value: AiInputBarResult) => void>();
        component.mealRecognized.subscribe(emit);
        fixture.detectChanges();
        await component['toggleMicAsync']();
        expect(speechRecognition.isListening()).toBe(true);
        component['onTextEditApplied']({ items: VISION_ITEMS, nutrition: NUTRITION });
        component['onTextAddToMeal'](MEAL_DETAILS);
        expect(emit).toHaveBeenCalledWith(expect.objectContaining({ source: 'Text' }));
        expect(speechRecognition.isListening()).toBe(false);
    });
});

describe('AiInputBarComponent saved meal recovery', () => {
    it('recalculates only nutrition for a saved meal and retains its original description and operation', async () => {
        const { component, aiFoodService, dialogService, fixture } = await setupAiInputBarAsync('create');
        const create = vi.fn<(value: AiInputBarResult) => void>();
        component.mealCreateRequested.subscribe(create);
        const job = { ...RECENT_JOB, description: 'egg without oil', nutrition: null, nutritionErrorCode: 'Ai.CalculationFailed' };
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(job) });
        const review = TestBed.createComponent(AiPhotoResultComponent);
        dialogService.open.mockReturnValueOnce({ componentInstance: review.componentInstance, close: vi.fn(), afterClosed: () => NEVER });
        aiFoodService.resumeRecognition.mockReturnValueOnce(
            of({
                items: VISION_ITEMS,
                recognition: { id: job.id, nutrition: null, errorCode: job.nutritionErrorCode, recognizedAtUtc: job.updatedOnUtc },
            }),
        );
        fixture.detectChanges();
        component['openRecognitionHistory']();
        expect(aiFoodService.calculateNutrition).not.toHaveBeenCalled();
        review.componentInstance.retryNutritionRequested.emit();
        await fixture.whenStable();
        expect(aiFoodService.calculateNutrition).toHaveBeenCalledExactlyOnceWith({ items: VISION_ITEMS });
        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
        component['onPhotoAddToMeal']({ ...MEAL_DETAILS, mealType: 'DINNER' });
        expect(create).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                source: 'Photo',
                notes: job.description,
                operationId: job.id,
                recognizedAtUtc: job.updatedOnUtc,
                mealType: 'DINNER',
            }),
        );
    });
});

describe('AiInputBarComponent recognition history', () => {
    it('resumes stored nutrition without premium, new consent, or another AI request', async () => {
        const { aiFoodService, component, dialogService, fixture, userFacade } = await setupAiInputBarAsync('create', {
            isPremium: false,
            aiConsentAcceptedAt: null,
        });
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(RECENT_JOB) });
        fixture.detectChanges();
        const createSpy = vi.fn();
        component.mealCreateRequested.subscribe(createSpy);

        component['openRecognitionHistory']();

        expect(dialogService.open).toHaveBeenNthCalledWith(1, FoodRecognitionHistoryDialogComponent, { preset: 'list', size: 'lg' });
        expect(aiFoodService.resumeRecognition).toHaveBeenCalledWith(RECENT_JOB.id);
        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
        expect(aiFoodService.calculateNutrition).not.toHaveBeenCalled();
        expect(userFacade.getInfoSilently).not.toHaveBeenCalled();
        expect(userFacade.acceptAiConsent).not.toHaveBeenCalled();
        expect(component['photoSelection']()).toEqual(imageSelection(RECENT_JOB.imageUrl, RECENT_JOB.imageAssetId));
        expect(component['photoNutrition']()).toEqual(NUTRITION);
        expect(createSpy).not.toHaveBeenCalled();

        component['onPhotoAddToMeal'](MEAL_DETAILS);

        expect(createSpy).toHaveBeenCalledWith(
            expect.objectContaining({ source: 'Photo', imageAssetId: RECENT_JOB.imageAssetId, operationId: RECENT_JOB.id }),
        );
    });

    it('preserves the unsubmitted text when history is dismissed', async () => {
        const { aiFoodService, component, dialogService, fixture } = await setupAiInputBarAsync();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(undefined) });
        component['voiceText'].set('unfinished breakfast');
        fixture.detectChanges();

        component['openRecognitionHistory']();

        expect(component['voiceText']()).toBe('unfinished breakfast');
        expect(aiFoodService.resumeRecognition).not.toHaveBeenCalled();
    });

    it('prevents duplicate dialogs and ignores pending history after component destruction', async () => {
        const { aiFoodService, component, dialogService, fixture } = await setupAiInputBarAsync();
        const selected = new Subject<FoodRecognitionJob>();
        const close = vi.fn();
        dialogService.open.mockReturnValueOnce({ close, afterClosed: () => selected });
        fixture.detectChanges();
        component['openRecognitionHistory']();
        component['openRecognitionHistory']();

        expect(dialogService.open).toHaveBeenCalledOnce();
        fixture.destroy();
        selected.next(RECENT_JOB);

        expect(close).toHaveBeenCalledOnce();
        expect(selected.observed).toBe(false);
        expect(aiFoodService.resumeRecognition).not.toHaveBeenCalled();
    });

    it('does not open history while recognition is already processing', async () => {
        const { component, dialogService, fixture } = await setupAiInputBarAsync();
        fixture.componentRef.setInput('isProcessing', true);
        fixture.detectChanges();

        component['openRecognitionHistory']();

        expect(dialogService.open).not.toHaveBeenCalled();
    });

    it('does not resume a product label as a meal photo', async () => {
        const { aiFoodService, component, dialogService, fixture } = await setupAiInputBarAsync();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of({ ...RECENT_JOB, isProductLabel: true }) });
        fixture.detectChanges();

        component['openRecognitionHistory']();

        expect(aiFoodService.resumeRecognition).not.toHaveBeenCalled();
    });
});

describe('AiInputBarComponent saved photo reanalysis', () => {
    it('requires premium for a new analysis of a stored photo', async () => {
        const { aiFoodService, component, fixture } = await setupAiInputBarAsync('create', { isPremium: false });
        component['photoSelection'].set(imageSelection(RECENT_JOB.imageUrl, RECENT_JOB.imageAssetId));
        fixture.detectChanges();

        await component['onPhotoReanalyzeAsync']();

        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
    });

    it('preserves the saved result when consent for another analysis is declined', async () => {
        const { aiFoodService, component, dialogService, fixture, userFacade } = await setupAiInputBarAsync('create', {
            aiConsentAcceptedAt: null,
        });
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(false) });
        component['photoSelection'].set(imageSelection(RECENT_JOB.imageUrl, RECENT_JOB.imageAssetId));
        component['photoNutrition'].set(NUTRITION);
        fixture.detectChanges();

        await component['onPhotoReanalyzeAsync']();

        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
        expect(userFacade.acceptAiConsent).not.toHaveBeenCalled();
        expect(component['photoNutrition']()).toBe(NUTRITION);
    });

    it('does not start a new analysis if the photo was dismissed during consent', async () => {
        const { aiFoodService, component, fixture, userFacade } = await setupAiInputBarAsync('create', {
            aiConsentAcceptedAt: null,
        });
        const user = new Subject<{ aiConsentAcceptedAt: string }>();
        userFacade.getInfoSilently.mockReturnValueOnce(user);
        component['photoSelection'].set(imageSelection(RECENT_JOB.imageUrl, RECENT_JOB.imageAssetId));
        fixture.detectChanges();
        const reanalysis = component['onPhotoReanalyzeAsync']();
        await vi.waitUntil(() => userFacade.getInfoSilently.mock.calls.length === 1);
        component['dismissPhotoResult']();
        user.next({ aiConsentAcceptedAt: '2026-05-17T00:00:00Z' });
        await reanalysis;

        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
    });
});

describe('AiInputBarComponent repeated photo recognition', () => {
    it('keeps the next photo modal open after a successful create clears the previous result', async () => {
        const { component, dialogService, fixture } = await setupAiInputBarAsync('create');
        fixture.detectChanges();

        fixture.componentRef.setInput('clearToken', 1);
        fixture.detectChanges();

        component['onPhotoPreparationStarted']('blob:second-photo');
        fixture.detectChanges();

        expect(dialogService.open).toHaveBeenCalledWith(
            AiPhotoResultComponent,
            expect.objectContaining({ panelClass: 'fd-ai-photo-result-dialog-panel' }),
        );
        expect(component['photoSelection']()).toEqual(imageSelection('blob:second-photo', null));
        expect(component['photoDialogRef']()).not.toBeNull();
    });
});

describe('AiInputBarComponent photo lifecycle', () => {
    it.each(['preparation', 'analysis', 'nutrition', 'complete'] as const)(
        'closes the photo overlay and clears private data on owner destruction during %s',
        async stage => {
            const { aiFoodService, component, dialogService, fixture } = await setupAiInputBarAsync();
            const close = vi.fn();
            const closed = new Subject<boolean | FoodRecognitionJob | undefined>();
            const analysis = new Subject<FoodVisionResponse>();
            const nutrition = new Subject<FoodNutritionResponse>();
            dialogService.open.mockReturnValueOnce({ componentInstance: null, close, afterClosed: () => closed });
            if (stage === 'analysis') {
                aiFoodService.analyzeFoodImage.mockReturnValueOnce(analysis);
            } else if (stage === 'nutrition') {
                aiFoodService.calculateNutrition.mockReturnValueOnce(nutrition);
            }
            fixture.detectChanges();
            component['onPhotoPreparationStarted']('blob:private-photo');
            if (stage !== 'preparation') {
                component['onPhotoSelected'](imageSelection('https://example.com/private-photo.jpg', 'asset-1'));
                await component['onPhotoConfirmedAsync']('');
            }
            const dialogConfig = requiredItem(dialogService.open.mock.calls, 0)[1] as {
                data: {
                    imageUrl: () => string | null;
                    results: () => FoodVisionItem[];
                    nutrition: () => FoodNutritionResponse | null;
                    isPreparing: () => boolean;
                };
            };

            fixture.destroy();
            analysis.next({ items: VISION_ITEMS });
            nutrition.next(NUTRITION);
            closed.next(undefined);

            expect(close).toHaveBeenCalledOnce();
            expect(component['photoDialogRef']()).toBeNull();
            expect(dialogConfig.data.imageUrl()).toBeNull();
            expect(dialogConfig.data.results()).toEqual([]);
            expect(dialogConfig.data.nutrition()).toBeNull();
            expect(dialogConfig.data.isPreparing()).toBe(false);
            expect(analysis.observed).toBe(false);
            expect(nutrition.observed).toBe(false);
            expect(closed.observed).toBe(false);
        },
    );

    it('does not close an already dismissed photo overlay again on owner destruction', async () => {
        const { component, dialogService, fixture } = await setupAiInputBarAsync();
        const close = vi.fn();
        dialogService.open.mockReturnValueOnce({ componentInstance: null, close, afterClosed: () => NEVER });
        fixture.detectChanges();
        component['onPhotoPreparationStarted']('blob:private-photo');

        component['dismissPhotoResult']();
        fixture.destroy();

        expect(close).toHaveBeenCalledOnce();
        expect(component['photoDialogRef']()).toBeNull();
        expect(component['hasPhotoResult']()).toBe(false);
    });
});

describe('AiInputBarComponent photo preparation', () => {
    it('opens the modal immediately with the local preview while the image is being prepared', async () => {
        const { aiFoodService, component, dialogService, fixture } = await setupAiInputBarAsync();
        fixture.detectChanges();

        component['onPhotoPreparationStarted']('blob:local-preview');
        fixture.detectChanges();

        expect(dialogService.open).toHaveBeenCalledWith(
            AiPhotoResultComponent,
            expect.objectContaining({ size: 'xl', panelClass: 'fd-ai-photo-result-dialog-panel' }),
        );
        expect(component['photoSelection']()).toEqual(imageSelection('blob:local-preview', null));
        expect(component['photoIsPreparing']()).toBe(true);
        expect(component.hasDraft()).toBe(true);
        expect(component['isDisabled']()).toBe(true);
        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
    });

    it('ignores photo selections without asset id', async () => {
        const { aiFoodService, component, fixture } = await setupAiInputBarAsync();
        fixture.detectChanges();

        component['onPhotoSelected'](imageSelection('https://example.com/photo.jpg', null));

        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
        expect(component['hasPhotoResult']()).toBe(false);
    });
});

describe('AiInputBarComponent photo recognition', () => {
    it('waits for confirmation before recognizing a photo and keeps its explanation on reanalysis', async () => {
        const { aiFoodService, component, dialogService, fixture } = await setupAiInputBarAsync();
        fixture.detectChanges();

        component['onPhotoSelected'](imageSelection('https://example.com/photo.jpg', 'asset-1'));

        expect(dialogService.open).toHaveBeenCalledWith(
            AiPhotoResultComponent,
            expect.objectContaining({ size: 'xl', panelClass: 'fd-ai-photo-result-dialog-panel' }),
        );
        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
        await component['onPhotoConfirmedAsync']('  no butter  ');
        expect(aiFoodService.analyzeFoodImage).toHaveBeenCalledExactlyOnceWith({ imageAssetId: 'asset-1', description: 'no butter' });
        await component['onPhotoReanalyzeAsync']();
        expect(aiFoodService.analyzeFoodImage).toHaveBeenNthCalledWith(2, { imageAssetId: 'asset-1', description: 'no butter' });
        expect(component['photoIsPreparing']()).toBe(false);
        expect(aiFoodService.calculateNutrition).toHaveBeenCalledWith({ items: VISION_ITEMS });
        expect(component['photoNutrition']()).toEqual(NUTRITION);
    });

    it('keeps the preparation modal open and replaces its preview URL after upload', async () => {
        const { component, dialogService, fixture } = await setupAiInputBarAsync();
        fixture.detectChanges();

        component['onPhotoPreparationStarted']('blob:local-preview');
        const dialogConfig = requiredItem(dialogService.open.mock.calls, 0)[1] as {
            data: { imageUrl: () => string | null; isPreparing: () => boolean };
        };

        expect(dialogConfig.data.imageUrl()).toBe('blob:local-preview');
        expect(dialogConfig.data.isPreparing()).toBe(true);

        component['onPhotoSelected'](imageSelection('https://cdn.example.com/photo.jpg', 'asset-1'));

        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(component['photoSelection']()).toEqual(imageSelection('https://cdn.example.com/photo.jpg', 'asset-1'));
        expect(dialogConfig.data.imageUrl()).toBe('https://cdn.example.com/photo.jpg');
        expect(dialogConfig.data.isPreparing()).toBe(false);
    });

    it('emits recognized photo meal with image metadata', async () => {
        const { component, fixture } = await setupAiInputBarAsync();
        const recognizedSpy = vi.fn<(result: AiInputBarResult) => void>();
        component['mealRecognized'].subscribe(result => {
            recognizedSpy(result);
        });
        component['photoSelection'].set(imageSelection('https://example.com/photo.jpg', 'asset-1'));
        component['photoResults'].set(VISION_ITEMS);
        component['photoNutrition'].set(NUTRITION);
        fixture.detectChanges();

        expect(component.hasDraft()).toBe(true);
        component['onPhotoAddToMeal'](MEAL_DETAILS);

        expect(component.hasDraft()).toBe(false);
        expect(recognizedSpy).toHaveBeenCalledOnce();
        const result = requiredItem(recognizedSpy.mock.calls, 0)[0];
        expect(result.source).toBe('Photo');
        expect(result.imageAssetId).toBe('asset-1');
        expect(result.imageUrl).toBe('https://example.com/photo.jpg');
        expect(component['hasPhotoResult']()).toBe(false);
    });

    it('maps photo nutrition failures to nutrition error key', async () => {
        const { aiFoodService, component, fixture } = await setupAiInputBarAsync();
        aiFoodService.calculateNutrition.mockReturnValueOnce(throwError(() => ({ status: HttpStatusCode.TooManyRequests })));
        fixture.detectChanges();

        component['onPhotoSelected'](imageSelection('https://example.com/photo.jpg', 'asset-1'));
        await component['onPhotoConfirmedAsync']('');

        expect(component['photoNutritionErrorKey']()).toBe('MEAL_MANAGE.PHOTO_AI_DIALOG.ERROR_QUOTA');
        expect(component['photoIsNutritionLoading']()).toBe(false);
    });
});

describe('AI input native recognition controls', () => {
    it('uses consent already recorded on the freshly loaded account', async () => {
        const { aiFoodService, dialogService, fixture, userFacade } = await setupAiInputBarAsync('emit', { aiConsentAcceptedAt: null });
        userFacade.getInfoSilently.mockReturnValueOnce(of({ aiConsentAcceptedAt: '2026-05-17T00:00:00Z' }));
        fixture.detectChanges();

        enterRecognitionText(fixture, ' eggs ');

        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: 'eggs' });
            expect(selectRecognitionControl(fixture, '.ai-input-bar__result-panel', HTMLElement).textContent).toContain('eggs');
        });
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(userFacade.acceptAiConsent).not.toHaveBeenCalled();
    });

    it('keeps typed food when health consent is declined', async () => {
        const { aiFoodService, dialogService, fixture, userFacade } = await setupAiInputBarAsync('emit', { aiConsentAcceptedAt: null });
        const askHealthConsent = vi.spyOn(TestBed.inject(PrivacyConsentFacade), 'ensureHealthConsentAsync').mockResolvedValueOnce(false);
        fixture.detectChanges();

        const input = enterRecognitionText(fixture, 'eggs');
        await fixture.whenStable();

        expect(input.value).toBe('eggs');
        expect(askHealthConsent).toHaveBeenCalledExactlyOnceWith(true);
        expect(userFacade.getInfoSilently).not.toHaveBeenCalled();
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
    });

    it('opens the native photo picker only after recognition consent succeeds', async () => {
        const { aiFoodService, fixture } = await setupAiInputBarAsync();
        const askHealthConsent = vi.spyOn(TestBed.inject(PrivacyConsentFacade), 'ensureHealthConsentAsync').mockResolvedValueOnce(false);
        fixture.detectChanges();
        const fileInput = selectRecognitionControl(fixture, 'input[type="file"]', HTMLInputElement);
        const openNativePicker = vi.spyOn(fileInput, 'click').mockImplementation(() => {});
        const camera = selectRecognitionControl(fixture, 'button[aria-label="AI_INPUT_BAR.PHOTO_TITLE"]', HTMLButtonElement);

        fixture.componentRef.setInput('isProcessing', true);
        expect(camera.disabled).toBe(false);
        camera.click();
        expect(askHealthConsent).not.toHaveBeenCalled();
        expect(openNativePicker).not.toHaveBeenCalled();
        fixture.detectChanges();
        expect(camera.disabled).toBe(true);

        fixture.componentRef.setInput('isProcessing', false);
        fixture.detectChanges();
        camera.click();
        await fixture.whenStable();

        expect(openNativePicker).not.toHaveBeenCalled();

        camera.click();

        await vi.waitFor(() => {
            expect(openNativePicker).toHaveBeenCalledOnce();
        });
        expect(askHealthConsent).toHaveBeenCalledTimes(2);
        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
    });

    it('ignores a product label selected from meal recognition history', async () => {
        const { aiFoodService, dialogService, fixture } = await setupAiInputBarAsync();
        const selectedJob = new Subject<FoodRecognitionJob>();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => selectedJob });
        fixture.detectChanges();
        const history = selectRecognitionControl(fixture, 'button[aria-label="AI_RECOGNITION.SHOW_RECENT"]', HTMLButtonElement);

        history.click();
        history.click();
        selectedJob.next({ ...RECENT_JOB, isProductLabel: true });
        selectedJob.complete();

        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(aiFoodService.resumeRecognition).not.toHaveBeenCalled();

        history.click();

        expect(dialogService.open).toHaveBeenCalledTimes(2);
    });
});

describe('AI input consent and result ownership', () => {
    it('does not open AI consent when the account response arrives after leaving the composer', async () => {
        const { aiFoodService, dialogService, fixture, userFacade } = await setupAiInputBarAsync('emit', { aiConsentAcceptedAt: null });
        const currentUser = new Subject<{ aiConsentAcceptedAt: string | null }>();
        userFacade.getInfoSilently.mockReturnValueOnce(currentUser);
        fixture.detectChanges();

        enterRecognitionText(fixture, 'eggs');
        await vi.waitFor(() => {
            expect(userFacade.getInfoSilently).toHaveBeenCalledOnce();
        });
        fixture.destroy();
        currentUser.next({ aiConsentAcceptedAt: null });
        await waitForAsyncTasksAsync();

        expect(currentUser.observed).toBe(false);
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(userFacade.acceptAiConsent).not.toHaveBeenCalled();
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
    });

    it('closes the AI consent prompt when leaving and ignores any late confirmation', async () => {
        const { aiFoodService, dialogService, fixture, userFacade } = await setupAiInputBarAsync('emit', { aiConsentAcceptedAt: null });
        const accepted = new Subject<boolean>();
        const close = vi.fn();
        dialogService.open.mockReturnValueOnce({ close, afterClosed: () => accepted });
        fixture.detectChanges();

        enterRecognitionText(fixture, 'eggs');
        await vi.waitFor(() => {
            expect(dialogService.open).toHaveBeenCalledOnce();
        });
        fixture.destroy();
        accepted.next(true);
        await waitForAsyncTasksAsync();

        expect(close).toHaveBeenCalledOnce();
        expect(accepted.observed).toBe(false);
        expect(userFacade.acceptAiConsent).not.toHaveBeenCalled();
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
    });

    it('reruns analysis for the text shown in the result even if the input is edited', async () => {
        const { aiFoodService, fixture } = await setupAiInputBarAsync();
        fixture.detectChanges();
        const input = enterRecognitionText(fixture, 'eggs');
        await vi.waitFor(() => {
            expect(aiFoodService.parseFoodText).toHaveBeenCalledOnce();
        });
        fixture.detectChanges();

        input.value = 'salad';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        selectRecognitionControl(fixture, 'button[aria-label="MEAL_MANAGE.PHOTO_AI_DIALOG.REANALYZE_ACTION"]', HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(aiFoodService.parseFoodText).toHaveBeenCalledTimes(2);
        });

        expect(aiFoodService.parseFoodText).toHaveBeenNthCalledWith(2, { text: 'eggs' });
        expect(input.value).toBe('salad');
    });
});

describe('AI input deferred actions after closing the composer', () => {
    it('preserves a collapsed draft without analyzing it after account consent is loaded', async () => {
        const { aiFoodService, fixture, userFacade } = await setupAiInputBarAsync('create', { aiConsentAcceptedAt: null });
        const currentUser = new Subject<{ aiConsentAcceptedAt: string }>();
        const acceptedConsent = { aiConsentAcceptedAt: '2026-05-17T00:00:00Z' };
        userFacade.getInfoSilently.mockReturnValueOnce(currentUser);
        fixture.detectChanges();

        const input = enterRecognitionText(fixture, 'eggs');
        await vi.waitFor(() => {
            expect(userFacade.getInfoSilently).toHaveBeenCalledOnce();
        });
        fixture.componentRef.setInput('active', false);
        fixture.detectChanges();
        currentUser.next(acceptedConsent);
        currentUser.complete();
        await waitForAsyncTasksAsync();

        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
        expect(input.value).toBe('eggs');
        userFacade.user.set(acceptedConsent);
        fixture.componentRef.setInput('active', true);
        fixture.detectChanges();
        enterRecognitionText(fixture, 'eggs');
        await vi.waitFor(() => {
            expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: 'eggs' });
        });
    });

    it('keeps the native photo picker closed when health consent arrives after collapse', async () => {
        const { fixture } = await setupAiInputBarAsync('create');
        const permission = new Subject<boolean>();
        const requestConsent = vi
            .spyOn(TestBed.inject(PrivacyConsentFacade), 'ensureHealthConsentAsync')
            .mockImplementationOnce(async () => firstValueFrom(permission));
        fixture.detectChanges();
        const photo = selectRecognitionControl(fixture, 'button[aria-label="AI_INPUT_BAR.PHOTO_TITLE"]', HTMLButtonElement);
        const input = selectRecognitionControl(fixture, 'input[type="file"]', HTMLInputElement);
        const picker = vi.spyOn(input, 'click').mockImplementation(() => {});

        photo.click();
        expect(requestConsent).toHaveBeenCalledOnce();
        fixture.componentRef.setInput('active', false);
        fixture.detectChanges();
        permission.next(true);
        permission.complete();
        await waitForAsyncTasksAsync();

        expect(picker).not.toHaveBeenCalled();
        fixture.componentRef.setInput('active', true);
        fixture.detectChanges();
        photo.click();
        await vi.waitFor(() => {
            expect(picker).toHaveBeenCalledOnce();
        });
    });
});

it('discards the final transcript of a collapsed composer and accepts manual stop in a new recording', async () => {
    const { aiFoodService, fixture, speechRecognition } = await setupAiInputBarAsync('create', { speechSupported: true });
    fixture.detectChanges();
    const microphone = selectRecognitionControl(fixture, 'button[aria-label="MEAL_LIST.VOICE_MIC_TITLE"]', HTMLButtonElement);

    microphone.click();
    await fixture.whenStable();
    expect(speechRecognition.start).toHaveBeenCalledOnce();
    const firstTranscript = requiredItem(speechRecognition.start.mock.calls, 0)[1];

    fixture.componentRef.setInput('active', false);
    fixture.detectChanges();
    expect(speechRecognition.isListening()).toBe(false);
    fixture.componentRef.setInput('active', true);
    fixture.detectChanges();
    firstTranscript('abandoned snack');
    await waitForAsyncTasksAsync();
    fixture.detectChanges();

    expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
    expect(selectRecognitionControl(fixture, '.ai-input-bar__input', HTMLInputElement).value).toBe('');

    microphone.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(speechRecognition.start).toHaveBeenCalledTimes(2);
    microphone.click();
    expect(speechRecognition.isListening()).toBe(false);
    requiredItem(speechRecognition.start.mock.calls, 1)[1]('two eggs');
    fixture.detectChanges();
    expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
    selectRecognitionControl(fixture, 'button[aria-label="AI_INPUT_BAR.ADD_ACTION"]', HTMLButtonElement).click();
    await vi.waitFor(() => {
        expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: 'two eggs' });
    });
});

it('disables sending while text recognition is pending and recovers the control after an error', async () => {
    const { aiFoodService, fixture } = await setupAiInputBarAsync();
    const recognition = new Subject<FoodVisionResponse>();
    aiFoodService.parseFoodText.mockReturnValueOnce(recognition);
    fixture.detectChanges();
    const input = enterRecognitionText(fixture, 'breakfast');
    await vi.waitFor(() => {
        expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: 'breakfast' });
    });
    fixture.detectChanges();
    const send = selectRecognitionControl(fixture, 'button[aria-label="AI_INPUT_BAR.ADD_ACTION"]', HTMLButtonElement);
    expect(send.disabled).toBe(true);
    expect(send.querySelector('fd-ui-icon')?.textContent).toContain('hourglass_empty');
    expect(input.disabled).toBe(true);

    recognition.error(new Error('Recognition is temporarily unavailable'));
    fixture.detectChanges();
    expect(send.disabled).toBe(false);
    expect(send.querySelector('fd-ui-icon')?.textContent).toContain('arrow_upward');
    expect(input.value).toBe('breakfast');
});

describe('Recognition actions while health consent is pending', () => {
    it('starts one recognition when the user submits the same draft again before consent completes', async () => {
        const { aiFoodService, fixture } = await setupAiInputBarAsync();
        const permission = new Subject<boolean>();
        const recognition = new Subject<FoodVisionResponse>();
        vi.spyOn(TestBed.inject(PrivacyConsentFacade), 'ensureHealthConsentAsync').mockImplementation(async () =>
            firstValueFrom(permission),
        );
        aiFoodService.parseFoodText.mockReturnValue(recognition);
        fixture.detectChanges();

        enterRecognitionText(fixture, 'oatmeal and blueberries');
        fixture.detectChanges();
        selectRecognitionControl(fixture, 'button[aria-label="AI_INPUT_BAR.ADD_ACTION"]', HTMLButtonElement).click();
        expect(aiFoodService.parseFoodText).not.toHaveBeenCalled();
        permission.next(true);
        permission.complete();
        await vi.waitFor(() => {
            expect(aiFoodService.parseFoodText).toHaveBeenCalled();
        });

        expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: 'oatmeal and blueberries' });
    });

    it('opens one native file picker for repeated photo clicks before health consent completes', async () => {
        const { fixture } = await setupAiInputBarAsync();
        const permission = new Subject<boolean>();
        vi.spyOn(TestBed.inject(PrivacyConsentFacade), 'ensureHealthConsentAsync').mockImplementation(async () =>
            firstValueFrom(permission),
        );
        fixture.detectChanges();
        const photo = selectRecognitionControl(fixture, 'button[aria-label="AI_INPUT_BAR.PHOTO_TITLE"]', HTMLButtonElement);
        const fileInput = selectRecognitionControl(fixture, 'input[type="file"]', HTMLInputElement);
        const picker = vi.spyOn(fileInput, 'click').mockImplementation(() => {});

        photo.click();
        photo.click();
        expect(picker).not.toHaveBeenCalled();
        permission.next(true);
        permission.complete();
        await vi.waitFor(() => {
            expect(picker).toHaveBeenCalled();
        });

        expect(picker).toHaveBeenCalledOnce();
    });

    it('keeps the native photo picker closed when saving starts during health consent', async () => {
        const { fixture } = await setupAiInputBarAsync();
        const permission = new Subject<boolean>();
        const requestConsent = vi
            .spyOn(TestBed.inject(PrivacyConsentFacade), 'ensureHealthConsentAsync')
            .mockImplementationOnce(async () => firstValueFrom(permission));
        fixture.detectChanges();
        const photo = selectRecognitionControl(fixture, 'button[aria-label="AI_INPUT_BAR.PHOTO_TITLE"]', HTMLButtonElement);
        const fileInput = selectRecognitionControl(fixture, 'input[type="file"]', HTMLInputElement);
        const picker = vi.spyOn(fileInput, 'click').mockImplementation(() => {});

        photo.click();
        expect(requestConsent).toHaveBeenCalledOnce();
        fixture.componentRef.setInput('isProcessing', true);
        fixture.detectChanges();
        expect(photo.disabled).toBe(true);
        permission.next(true);
        permission.complete();
        await new Promise<void>(resolve => {
            setTimeout(resolve, 0);
        });

        expect(picker).not.toHaveBeenCalled();
        fixture.componentRef.setInput('isProcessing', false);
        fixture.detectChanges();
        photo.click();
        await vi.waitFor(() => {
            expect(picker).toHaveBeenCalledOnce();
        });
    });
});

describe('AI input dismissal during reanalysis', () => {
    it('does not request another analysis after the user closes the result while consent is pending', async () => {
        const { aiFoodService, fixture } = await setupAiInputBarAsync();
        fixture.detectChanges();
        enterRecognitionText(fixture, 'eggs');
        await vi.waitFor(() => {
            expect(aiFoodService.parseFoodText).toHaveBeenCalledOnce();
        });
        fixture.detectChanges();
        const permission = new Subject<boolean>();
        const requestConsent = vi
            .spyOn(TestBed.inject(PrivacyConsentFacade), 'ensureHealthConsentAsync')
            .mockClear()
            .mockImplementationOnce(async () => firstValueFrom(permission));
        const result = '.ai-input-bar__result-panel';

        selectRecognitionControl(fixture, 'button[aria-label="MEAL_MANAGE.PHOTO_AI_DIALOG.REANALYZE_ACTION"]', HTMLButtonElement).click();
        expect(requestConsent).toHaveBeenCalledOnce();
        selectRecognitionControl(fixture, `${result} button[aria-label="COMMON.CANCEL"]`, HTMLButtonElement).click();
        fixture.detectChanges();
        permission.next(true);
        permission.complete();
        await new Promise<void>(resolve => {
            setTimeout(resolve);
        });
        fixture.detectChanges();

        expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: 'eggs' });
        expect((fixture.nativeElement as HTMLElement).querySelector(result)).toBeNull();
    });

    it('ignores queued Add and retry actions before a dismissed text result is removed', async () => {
        const { aiFoodService, component, fixture } = await setupAiInputBarAsync();
        const recognized = vi.fn<(value: AiInputBarResult) => void>();
        component.mealRecognized.subscribe(recognized);
        fixture.detectChanges();
        const input = enterRecognitionText(fixture, 'egg');
        const panel = '.ai-input-bar__result-panel';
        const add = await vi.waitFor(() => {
            fixture.detectChanges();
            const button = selectRecognitionControl(fixture, `${panel} .ai-photo-result__submit-action button`, HTMLButtonElement);
            expect(button.disabled).toBe(false);
            return button;
        });
        const retry = selectRecognitionControl(
            fixture,
            `${panel} button[aria-label="MEAL_MANAGE.PHOTO_AI_DIALOG.REANALYZE_ACTION"]`,
            HTMLButtonElement,
        );
        selectRecognitionControl(fixture, `${panel} button[aria-label="COMMON.CANCEL"]`, HTMLButtonElement).click();

        expect(add.disabled || retry.disabled).toBe(false);
        add.click();
        retry.click();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(recognized).not.toHaveBeenCalled();
        expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: 'egg' });
        expect(input.value).toBe('egg');
        expect((fixture.nativeElement as HTMLElement).querySelector(panel)).toBeNull();
    });
});

function enterRecognitionText(fixture: ComponentFixture<AiInputBarComponent>, text: string): HTMLInputElement {
    const input = selectRecognitionControl(fixture, '.ai-input-bar__input', HTMLInputElement);
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return input;
}

function selectRecognitionControl<T extends HTMLElement>(
    fixture: ComponentFixture<AiInputBarComponent> | ComponentFixture<AiInputActionBarComponent>,
    selector: string,
    elementType: typeof HTMLElement & { prototype: T },
): T {
    const host = fixture.nativeElement as HTMLElement;
    const element = host.querySelector<T>(selector);
    if (!(element instanceof elementType)) {
        throw new Error(`Expected a rendered recognition control matching ${selector}`);
    }
    return element;
}

describe('AI input photo result overlay', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('uses the uploaded photo in the rendered result, then returns one reviewed meal', async () => {
        const uploaded = new Subject<ImageSelection>();
        vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:food-preview');
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        const { aiFoodService, component, fixture } = await setupAiInputBarAsync('emit', { overlayUpload: uploaded });
        const recognized = vi.fn<(value: AiInputBarResult) => void>();
        component.mealRecognized.subscribe(recognized);
        fixture.detectChanges();
        const fileInput = selectRecognitionControl(fixture, 'input[type="file"]', HTMLInputElement);

        Object.defineProperty(fileInput, 'files', { configurable: true, value: [new File(['sample'], 'food.gif', { type: 'image/gif' })] });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));

        await vi.waitFor(() => {
            TestBed.tick();
            expect(document.querySelector('fd-ai-photo-result img')?.getAttribute('src')).toBe('blob:food-preview');
            expect(photoPreviewButton('button[aria-label="AI_INPUT_BAR.START_RECOGNITION"]').disabled).toBe(true);
        });
        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();

        const description = document.querySelector('fd-ai-photo-review textarea');
        if (!(description instanceof HTMLTextAreaElement)) {
            throw new Error('Expected the optional photo description');
        }
        description.value = '  boiled egg  ';
        description.dispatchEvent(new Event('input', { bubbles: true }));
        uploaded.next(imageSelection(RECENT_JOB.imageUrl, RECENT_JOB.imageAssetId));
        uploaded.complete();
        await waitForPhotoPreviewAsync(RECENT_JOB.imageUrl);
        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
        await confirmPhotoAsync();
        expect(aiFoodService.analyzeFoodImage).toHaveBeenCalledExactlyOnceWith({
            imageAssetId: RECENT_JOB.imageAssetId,
            description: 'boiled egg',
        });
        await vi.waitFor(() => {
            TestBed.tick();
            expect(document.querySelector('fd-ai-photo-result img')?.getAttribute('src')).toBe(RECENT_JOB.imageUrl);
            expect(document.querySelector<HTMLButtonElement>('fd-ai-photo-result .ai-photo-result__submit-action button')?.disabled).toBe(
                false,
            );
        });

        const retry = document.querySelector<HTMLButtonElement>(
            'fd-ai-photo-result button[aria-label="MEAL_MANAGE.PHOTO_AI_DIALOG.REANALYZE_ACTION"]',
        );
        if (retry === null) {
            throw new Error('Expected the rendered photo retry action');
        }
        retry.click();
        await vi.waitFor(() => {
            TestBed.tick();
            expect(aiFoodService.analyzeFoodImage).toHaveBeenCalledTimes(2);
        });
        document.querySelector<HTMLButtonElement>('fd-ai-photo-result .ai-photo-result__submit-action button')?.click();

        expect(recognized).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                source: 'Photo',
                imageAssetId: RECENT_JOB.imageAssetId,
                imageUrl: RECENT_JOB.imageUrl,
                notes: 'boiled egg',
                items: [expect.objectContaining({ nameEn: 'egg', calories: NUTRITION.calories })],
            }),
        );
        await vi.waitFor(() => {
            expect(document.querySelector('fd-ai-photo-result')).toBeNull();
        });
    });
});

describe('AI input photo upload dismissal', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it.each(['before the next render', 'after the next render'])(
        'ignores an abandoned upload that resolves %s and accepts the next file',
        async completion => {
            const abandoned = new Subject<ImageSelection>();
            const nextUpload = new Subject<ImageSelection>();
            const { fixture, aiFoodService } = await setupPhotoUploadPreviewAsync(abandoned, nextUpload);
            selectPreviewImage(fixture, 'abandoned.gif');
            await waitForPhotoPreviewAsync('blob:food-preview');
            expect(abandoned.observed).toBe(true);

            const cancel = photoPreviewButton('button[aria-label="COMMON.CANCEL"]');
            cancel.click();
            if (completion === 'after the next render') {
                TestBed.tick();
                expect(abandoned.observed).toBe(false);
            }
            abandoned.next(imageSelection('https://example.test/abandoned.gif', 'abandoned-asset'));
            abandoned.complete();
            TestBed.tick();
            expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
            expect(document.querySelector('fd-ai-photo-result')).toBeNull();

            selectPreviewImage(fixture, 'retained.gif');
            await waitForPhotoPreviewAsync('blob:food-preview');
            expect(nextUpload.observed).toBe(true);
            nextUpload.next(imageSelection(RECENT_JOB.imageUrl, RECENT_JOB.imageAssetId));
            nextUpload.complete();
            await waitForPhotoPreviewAsync(RECENT_JOB.imageUrl);
            await confirmPhotoAsync();
            expect(aiFoodService.analyzeFoodImage).toHaveBeenCalledExactlyOnceWith({ imageAssetId: RECENT_JOB.imageAssetId });
        },
    );

    it('announces an upload error without analyzing the failed file and re-enables the camera after dismissal', async () => {
        const failedUpload = new Subject<ImageSelection>();
        const { fixture, aiFoodService } = await setupPhotoUploadPreviewAsync(failedUpload);
        const revokePreview = vi.spyOn(URL, 'revokeObjectURL');
        const camera = selectRecognitionControl(fixture, 'button[aria-label="AI_INPUT_BAR.PHOTO_TITLE"]', HTMLButtonElement);
        selectPreviewImage(fixture, 'failed.gif');
        await waitForPhotoPreviewAsync('blob:food-preview');

        failedUpload.error(new Error('Upload unavailable'));
        await vi.waitFor(() => {
            TestBed.tick();
            expect(document.querySelector('fd-ai-photo-result [role="alert"]')?.textContent).toContain(
                'IMAGE_UPLOAD_FIELD.ERRORS.UPLOAD_FAILED',
            );
        });
        expect(revokePreview).toHaveBeenCalledExactlyOnceWith('blob:food-preview');
        expect(document.querySelector('fd-ai-photo-result img')).toBeNull();
        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();
        expect(document.querySelector('fd-ai-photo-result .ai-photo-result__submit-action button:not(:disabled)')).toBeNull();
        photoPreviewButton('button[aria-label="COMMON.CANCEL"]').click();
        TestBed.tick();
        expect(document.querySelector('fd-ai-photo-result')).toBeNull();
        expect(camera.disabled).toBe(false);
    });
});

describe('AI input photo overlay keyboard dismissal', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('closes a pending photo with Escape and analyzes only the next selected file', async () => {
        const abandoned = new Subject<ImageSelection>();
        const nextUpload = new Subject<ImageSelection>();
        const { fixture, aiFoodService } = await setupPhotoUploadPreviewAsync(abandoned, nextUpload);
        selectPreviewImage(fixture, 'abandoned.gif');
        await waitForPhotoPreviewAsync('blob:food-preview');
        expect(abandoned.observed).toBe(true);

        const escapeKeyCode = 27;
        const cancel = photoPreviewButton('button[aria-label="COMMON.CANCEL"]');
        cancel.focus();
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- CDK Dialog uses keyCode to handle Escape.
        cancel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: escapeKeyCode, bubbles: true, cancelable: true }));
        await vi.waitFor(() => {
            TestBed.tick();
            expect(document.querySelector('fd-ai-photo-result')).toBeNull();
            expect(abandoned.observed).toBe(false);
        });
        expect(aiFoodService.analyzeFoodImage).not.toHaveBeenCalled();

        selectPreviewImage(fixture, 'next.gif');
        await waitForPhotoPreviewAsync('blob:food-preview');
        expect(nextUpload.observed).toBe(true);
        nextUpload.next(imageSelection(RECENT_JOB.imageUrl, RECENT_JOB.imageAssetId));
        nextUpload.complete();
        await waitForPhotoPreviewAsync(RECENT_JOB.imageUrl);
        await confirmPhotoAsync();

        expect(aiFoodService.analyzeFoodImage).toHaveBeenCalledExactlyOnceWith({ imageAssetId: RECENT_JOB.imageAssetId });
        photoPreviewButton('button[aria-label="COMMON.CANCEL"]').click();
        TestBed.tick();
        expect(document.querySelector('fd-ai-photo-result')).toBeNull();
    });
});

describe('AI input uploaded asset retention', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('keeps the asset submitted with the previous meal when a later upload is dismissed', async () => {
        const first = new Subject<ImageSelection>();
        const next = new Subject<ImageSelection>();
        const { fixture, component } = await setupPhotoUploadPreviewAsync(first, next);
        const accepted = vi.fn<(value: AiInputBarResult) => void>();
        component.mealRecognized.subscribe(accepted);
        const deleteAsset = vi.spyOn(TestBed.inject(ImageUploadFacade), 'deleteAsset');
        selectPreviewImage(fixture, 'accepted.gif');
        await waitForPhotoPreviewAsync('blob:food-preview');
        first.next(imageSelection(RECENT_JOB.imageUrl, RECENT_JOB.imageAssetId));
        first.complete();
        await waitForPhotoPreviewAsync(RECENT_JOB.imageUrl);
        await confirmPhotoAsync();
        photoPreviewButton('.ai-photo-result__submit-action button').click();
        expect(accepted).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ imageAssetId: RECENT_JOB.imageAssetId }));

        selectPreviewImage(fixture, 'dismissed.gif');
        await waitForPhotoPreviewAsync('blob:food-preview');
        expect(next.observed).toBe(true);
        photoPreviewButton('button[aria-label="COMMON.CANCEL"]').click();
        TestBed.tick();
        expect(next.observed).toBe(false);
        expect(deleteAsset).not.toHaveBeenCalled();
    });
});

async function setupPhotoUploadPreviewAsync(
    upload: Subject<ImageSelection>,
    nextUpload?: Subject<ImageSelection>,
): Promise<AiInputBarTestContext> {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:food-preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const context = await setupAiInputBarAsync('emit', { overlayUpload: upload });
    if (nextUpload !== undefined) {
        vi.spyOn(TestBed.inject(ImageUploadFacade), 'upload').mockReturnValueOnce(upload).mockReturnValueOnce(nextUpload);
    }
    context.fixture.detectChanges();
    return context;
}

function selectPreviewImage(fixture: ComponentFixture<AiInputBarComponent>, name: string): void {
    const input = selectRecognitionControl(fixture, 'input[type="file"]', HTMLInputElement);
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['sample'], name, { type: 'image/gif' })] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
}

async function waitForPhotoPreviewAsync(src: string): Promise<void> {
    await vi.waitFor(() => {
        TestBed.tick();
        expect(document.querySelector('fd-ai-photo-result img')?.getAttribute('src')).toBe(src);
    });
}

function photoPreviewButton(selector: string): HTMLButtonElement {
    const button = document.querySelector(`fd-ai-photo-result ${selector}`);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Expected a photo preview button matching ${selector}`);
    }
    return button;
}

async function confirmPhotoAsync(): Promise<void> {
    await waitForPhotoPreviewAsync(RECENT_JOB.imageUrl);
    photoPreviewButton('button[aria-label="AI_INPUT_BAR.START_RECOGNITION"]').click();
    await vi.waitFor(() => {
        TestBed.tick();
        expect(document.querySelector('fd-ai-photo-review')).toBeNull();
    });
}

describe('AI input meal review before submission', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it.each(['text', 'photo'] as const)('recalculates a renamed %s item before submitting the reviewed meal', async source => {
        const uploaded = new Subject<ImageSelection>();
        const { aiFoodService, component, fixture } =
            source === 'photo' ? await setupPhotoUploadPreviewAsync(uploaded) : await setupAiInputBarAsync();
        const recognized = vi.fn<(value: AiInputBarResult) => void>();
        component.mealRecognized.subscribe(recognized);
        const recalculation = new Subject<FoodNutritionResponse>();
        aiFoodService.calculateNutrition.mockReturnValueOnce(of(NUTRITION)).mockReturnValueOnce(recalculation);
        if (source === 'photo') {
            selectPreviewImage(fixture, 'meal-to-review.gif');
            await waitForPhotoPreviewAsync('blob:food-preview');
            uploaded.next(imageSelection(RECENT_JOB.imageUrl, RECENT_JOB.imageAssetId));
            uploaded.complete();
            await confirmPhotoAsync();
        } else {
            enterRecognitionText(fixture, 'egg');
        }

        const owner: ParentNode = source === 'photo' ? document : (fixture.nativeElement as HTMLElement);
        const result = await vi.waitFor(() => {
            TestBed.tick();
            fixture.detectChanges();
            const panel = owner.querySelector<HTMLElement>('fd-ai-photo-result');
            expect(panel?.querySelector<HTMLButtonElement>('.ai-photo-result__submit-action button')?.disabled).toBe(false);
            if (panel === null) {
                throw new Error('Expected a rendered recognition result');
            }
            return panel;
        });
        reviewAction(result, 'MEAL_MANAGE.PHOTO_AI_DIALOG.EDIT_BUTTON').click();
        TestBed.tick();
        fixture.detectChanges();
        const name = result.querySelector<HTMLInputElement>('fd-ai-photo-edit-list input[type="text"]');
        if (name === null) {
            throw new Error('Expected the recognized food name input');
        }
        expect(name.value).toBe('egg');
        name.value = 'oatmeal';
        name.dispatchEvent(new Event('input', { bubbles: true }));
        reviewAction(result, 'MEAL_MANAGE.PHOTO_AI_DIALOG.SAVE').click();
        TestBed.tick();
        fixture.detectChanges();

        expect(aiFoodService.calculateNutrition).toHaveBeenCalledTimes(2);
        expect(aiFoodService.calculateNutrition).toHaveBeenLastCalledWith({
            items: [expect.objectContaining({ nameEn: 'oatmeal' })],
        });
        expect(recalculation.observed).toBe(true);
        const waitingSubmit = result.querySelector<HTMLButtonElement>('.ai-photo-result__submit-action button');
        expect(waitingSubmit?.disabled).toBe(true);
        waitingSubmit?.click();
        expect(recognized).not.toHaveBeenCalled();

        const correctedCalories = 68;
        recalculation.next({
            ...NUTRITION,
            calories: correctedCalories,
            items: [{ ...requiredItem(NUTRITION.items, 0), name: 'oatmeal', calories: correctedCalories }],
        });
        recalculation.complete();
        TestBed.tick();
        fixture.detectChanges();
        const submit = result.querySelector<HTMLButtonElement>('.ai-photo-result__submit-action button');
        expect(submit?.disabled).toBe(false);
        submit?.click();
        expect(recognized).toHaveBeenCalledOnce();
        expect(requiredItem(recognized.mock.calls, 0)[0].items).toMatchObject([{ nameEn: 'oatmeal', calories: correctedCalories }]);
    });
});

describe('AI input photo reanalysis', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('ignores the previous Add action as soon as new photo analysis starts', async () => {
        const uploaded = new Subject<ImageSelection>();
        const { aiFoodService, component, fixture } = await setupPhotoUploadPreviewAsync(uploaded);
        const recognized = vi.fn<(value: AiInputBarResult) => void>();
        component.mealRecognized.subscribe(recognized);
        selectPreviewImage(fixture, 'reanalyze.gif');
        await waitForPhotoPreviewAsync('blob:food-preview');
        uploaded.next(imageSelection(RECENT_JOB.imageUrl, RECENT_JOB.imageAssetId));
        uploaded.complete();
        await confirmPhotoAsync();
        const addSelector = '.ai-photo-result__submit-action button';
        const add = await vi.waitFor(() => {
            TestBed.tick();
            const button = photoPreviewButton(addSelector);
            expect(button.disabled).toBe(false);
            return button;
        });
        const analysis = new Subject<FoodVisionResponse>();
        const started = new Promise<void>(resolve => {
            aiFoodService.analyzeFoodImage.mockImplementationOnce(() => {
                resolve();
                return analysis;
            });
        });
        photoPreviewButton('button[aria-label="MEAL_MANAGE.PHOTO_AI_DIALOG.REANALYZE_ACTION"]').click();
        await started;

        expect(analysis.observed).toBe(true);
        expect(add.disabled).toBe(false);
        add.click();
        expect(recognized).not.toHaveBeenCalled();

        analysis.next({ items: VISION_ITEMS });
        analysis.complete();
        TestBed.tick();
        photoPreviewButton(addSelector).click();
        expect(recognized).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ source: 'Photo', imageAssetId: RECENT_JOB.imageAssetId }),
        );
    });
});

describe('AI input after an empty recognition result', () => {
    it('skips calculation when the text response has no items and accepts a new description', async () => {
        const { aiFoodService, fixture } = await setupAiInputBarAsync();
        aiFoodService.parseFoodText.mockReturnValueOnce(of({ items: [] }));
        enterRecognitionText(fixture, 'no recognized food');
        const host = fixture.nativeElement as HTMLElement;
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(aiFoodService.parseFoodText).toHaveBeenCalledExactlyOnceWith({ text: 'no recognized food' });
            expect(host.querySelector('fd-ai-photo-result')).not.toBeNull();
        });

        expect(aiFoodService.calculateNutrition).not.toHaveBeenCalled();
        expect(selectRecognitionControl(fixture, 'fd-ai-photo-result [role="alert"]', HTMLElement).textContent).toContain(
            'AI_RECOGNITION.NO_FOOD',
        );
        expect(host.querySelector('.ai-photo-result__submit-action button:not(:disabled)')).toBeNull();

        enterRecognitionText(fixture, 'egg');
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(aiFoodService.calculateNutrition).toHaveBeenCalledExactlyOnceWith({ items: VISION_ITEMS });
            expect(host.querySelector<HTMLButtonElement>('.ai-photo-result__submit-action button')?.disabled).toBe(false);
        });
    });
});

function reviewAction(result: HTMLElement, label: string): HTMLButtonElement {
    const button = [...result.querySelectorAll<HTMLButtonElement>('fd-ai-photo-result-actions button')].find(
        action => action.textContent.trim() === label,
    );
    if (button === undefined) {
        throw new Error(`Expected the recognition review action ${label}`);
    }
    return button;
}

describe('AI input history label space', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it.each([
        { observesResize: true, browser: 'a browser with resize observation' },
        { observesResize: false, browser: 'a browser without resize observation' },
    ])('keeps the history action accessible when space is tight in $browser', async ({ observesResize }) => {
        const resize = new Subject<void>();
        const observe = vi.fn();
        const disconnect = vi.fn();
        class HistoryResizeObserver implements ResizeObserver {
            public constructor(callback: ResizeObserverCallback) {
                resize.subscribe(() => {
                    callback([], this);
                });
            }

            public observe = observe;
            public unobserve = vi.fn();
            public disconnect = disconnect;
        }
        vi.stubGlobal('ResizeObserver', observesResize ? HistoryResizeObserver : undefined);
        const { dialogService, fixture } = await setupAiInputBarAsync();
        fixture.detectChanges();
        const space = selectRecognitionControl(fixture, '.ai-input-bar__history-space', HTMLElement);
        const history = selectRecognitionControl(fixture, '.ai-input-bar__history', HTMLElement);
        const button = selectRecognitionControl(fixture, '.ai-input-bar__history button', HTMLButtonElement);
        const label = selectRecognitionControl(fixture, '.ai-input-bar__history-label', HTMLElement);
        const overhead = selectRecognitionControl(fixture, '.ai-input-bar__history-overhead', HTMLElement);
        const roomyWidth = 180;
        const crampedWidth = 60;
        const labelWidth = 88;
        const overheadWidth = 32;
        const spaceRect = vi
            .spyOn(space, 'getBoundingClientRect')
            .mockReturnValue(new DOMRect(0, 0, observesResize ? roomyWidth : crampedWidth));
        vi.spyOn(label, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, labelWidth));
        vi.spyOn(overhead, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, overheadWidth));

        fixture.componentRef.setInput('historyLabelKey', 'AI_RECOGNITION.SHOW_RECENT');
        fixture.detectChanges();

        if (!observesResize) {
            expect(history.classList.contains('ai-input-bar__history--compact')).toBe(true);
            expect(button.getAttribute('aria-label')).toBe('AI_RECOGNITION.SHOW_RECENT');
            button.click();
            expect(dialogService.open).toHaveBeenCalledExactlyOnceWith(FoodRecognitionHistoryDialogComponent, expect.anything());

            fixture.componentRef.setInput('active', false);
            fixture.detectChanges();
            spaceRect.mockReturnValue(new DOMRect(0, 0, roomyWidth));
            fixture.componentRef.setInput('active', true);
            fixture.detectChanges();

            expect(history.classList.contains('ai-input-bar__history--compact')).toBe(false);
            return;
        }

        expect(history.classList.contains('ai-input-bar__history--compact')).toBe(false);
        const textInput = selectRecognitionControl(fixture, '.ai-input-bar__input', HTMLInputElement);
        expect(observe.mock.calls).toEqual([[textInput], [textInput], [space], [label], [overhead]]);

        spaceRect.mockReturnValue(new DOMRect(0, 0, crampedWidth));
        resize.next();
        fixture.detectChanges();

        expect(history.classList.contains('ai-input-bar__history--compact')).toBe(true);
        expect(button.getAttribute('aria-label')).toBe('AI_RECOGNITION.SHOW_RECENT');

        spaceRect.mockReturnValue(new DOMRect(0, 0, roomyWidth));
        resize.next();
        fixture.detectChanges();

        expect(history.classList.contains('ai-input-bar__history--compact')).toBe(false);
        fixture.destroy();
        expect(disconnect).toHaveBeenCalledTimes(2);
        resize.complete();
    });
});

it('ignores speech errors from a collapsed composer', async () => {
    const { fixture, component, speechRecognition } = await setupAiInputBarAsync('emit', { speechSupported: true });
    fixture.detectChanges();
    await component['toggleMicAsync']();
    fixture.componentRef.setInput('active', false);
    fixture.detectChanges();
    reportSpeechFailure(speechRecognition, 'network');
    expect(component['speechErrorKey']()).toBeNull();
});
