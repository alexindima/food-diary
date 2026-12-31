import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    type ElementRef,
    inject,
    input,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent, FdUiInlineAlertComponent, FdUiTextEnterDirective } from 'fd-ui-kit';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { finalize, firstValueFrom } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { NavigationService } from '../../../services/navigation.service';
import { AiMealInputDraftService } from '../../../shared/forms/ai-meal-input-draft.service';
import { LocalizationService } from '../../../shared/i18n/localization.service';
import { resolveAppLocale } from '../../../shared/lib/locale.constants';
import { type MealTypeOption, normalizeMealType } from '../../../shared/lib/meal-type.util';
import { UserFacade } from '../../../shared/lib/user.facade';
import type { FoodRecognitionJob } from '../../../shared/models/food-recognition.data';
import type { ImageSelection } from '../../../shared/models/image-upload.data';
import { imageSelection } from '../../../shared/models/image-upload.data';
import type { ImageAssetId } from '../../../shared/models/semantics/entity-id';
import { BrowserWindowService } from '../../../shared/platform/browser-window.service';
import { type SpeechRecognitionFailure, SpeechRecognitionService } from '../../../shared/platform/speech-recognition.service';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { AiConsentDialogComponent } from '../ai-consent-dialog/ai-consent-dialog';
import { FoodRecognitionHistoryDialogComponent } from '../food-recognition-history/food-recognition-history-dialog';
import { ImageUploadFieldComponent } from '../image-upload-field/image-upload-field';
import { PremiumRequiredDialogComponent } from '../premium-required-dialog/premium-required-dialog';
import { AiInputBarFacade } from './ai-input-bar.facade';
import { buildPhotoAiInputBarResult, buildTextAiInputBarResult } from './ai-input-bar.mapper';
import type { AiInputBarMealDetails, AiInputBarMode, AiInputBarResult, AiMealClock, AiRecognitionSource } from './ai-input-bar.types';
import { AiPhotoResultComponent } from './ai-photo-result/ai-photo-result';
import type { AiPhotoEditApplied } from './ai-photo-result/ai-photo-result-lib/ai-photo-result.types';

const SLOT_LABEL_WIDTH = 122;
const CONTEXT_PLACEHOLDER_WIDTH = 256;
const EXAMPLE_PLACEHOLDER_WIDTH = 320;
const MEAL_PLACEHOLDERS: Record<MealTypeOption, { full: string; compact: string }> = {
    BREAKFAST: { full: 'AI_INPUT_BAR.BREAKFAST_PLACEHOLDER', compact: 'AI_INPUT_BAR.COMPACT_BREAKFAST' },
    LUNCH: { full: 'AI_INPUT_BAR.LUNCH_PLACEHOLDER', compact: 'AI_INPUT_BAR.COMPACT_LUNCH' },
    DINNER: { full: 'AI_INPUT_BAR.DINNER_PLACEHOLDER', compact: 'AI_INPUT_BAR.COMPACT_DINNER' },
    SNACK: { full: 'AI_INPUT_BAR.SNACK_PLACEHOLDER', compact: 'AI_INPUT_BAR.COMPACT_SNACK' },
    OTHER: { full: 'AI_INPUT_BAR.SHORT_PLACEHOLDER', compact: 'AI_INPUT_BAR.SHORT_PLACEHOLDER' },
};

const SPEECH_ERROR_KEYS: Record<SpeechRecognitionFailure, string> = {
    unsupported: 'AI_INPUT_BAR.VOICE_ERROR_UNSUPPORTED',
    'microphone-unavailable': 'AI_INPUT_BAR.VOICE_ERROR_MICROPHONE',
    'permission-denied': 'AI_INPUT_BAR.VOICE_ERROR_PERMISSION',
    network: 'AI_INPUT_BAR.VOICE_ERROR_NETWORK',
    failed: 'AI_INPUT_BAR.VOICE_ERROR_GENERIC',
};

@Component({
    selector: 'fd-ai-input-bar',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiHintDirective,
        FdUiIconComponent,
        FdUiInlineAlertComponent,
        FdUiTextEnterDirective,
        AiPhotoResultComponent,
        ImageUploadFieldComponent,
    ],
    templateUrl: './ai-input-bar.html',
    styleUrl: './ai-input-bar.scss',
    providers: [AiInputBarFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AiInputBarComponent {
    private readonly recognition = inject(AiInputBarFacade);
    private readonly userFacade = inject(UserFacade);
    private readonly localizationService = inject(LocalizationService);
    private readonly authService = inject(AuthService);
    private readonly drafts = inject(AiMealInputDraftService);
    private readonly browserWindow = inject(BrowserWindowService);
    private readonly navigationService = inject(NavigationService);
    private readonly fdDialogService = inject(FdUiDialogService);
    private readonly privacy = inject(PrivacyConsentFacade);
    private readonly destroyRef = inject(DestroyRef);
    private readonly speechRecognition = inject(SpeechRecognitionService);
    private readonly speechOwner = {};
    private readonly textInput = viewChild.required<ElementRef<HTMLInputElement>>('textInput');
    private readonly inputWidth = signal(0);
    private readonly historySpaceElement = viewChild.required<ElementRef<HTMLElement>>('historySpaceElement');
    private readonly historyLabelElement = viewChild.required<ElementRef<HTMLElement>>('historyLabelElement');
    private readonly historyButtonOverhead = viewChild.required<ElementRef<HTMLElement>>('historyButtonOverhead');
    private readonly photoDialogRef = signal<FdUiDialogRef<AiPhotoResultComponent> | null>(null);
    private readonly historyDialogRef = signal<FdUiDialogRef<FoodRecognitionHistoryDialogComponent, FoodRecognitionJob> | null>(null);
    private recognitionActionVersion = 0;
    private pendingRecognitionConsentVersion: number | null = null;

    public readonly isProcessing = input<boolean>(false);
    public readonly active = input(true);
    public readonly clearToken = input(0);
    public readonly mode = input<AiInputBarMode>('emit');
    public readonly captureMealClock = input<() => AiMealClock>();
    public readonly mealType = input<string | null>(null);
    public readonly inlineMeal = input<string | null>(null);
    public readonly historyLabelKey = input<string | null>(null);
    public readonly mealRecognized = output<AiInputBarResult>();
    public readonly mealCreateRequested = output<AiInputBarResult>();

    private readonly draftSlot = computed(() => (this.mode() === 'create' ? normalizeMealType(this.mealType()) : null));
    protected readonly isPremium = this.authService.isPremium;
    protected readonly inputFocused = signal(false);
    protected readonly shortSlotLabel = computed(() => {
        const width = this.inputWidth();
        return width > 0 && width < SLOT_LABEL_WIDTH ? this.inlineMeal() : null;
    });
    protected readonly placeholderKey = computed(() => {
        const width = this.inputWidth();
        const compact = width > 0 && width < CONTEXT_PLACEHOLDER_WIDTH;
        const placeholder = MEAL_PLACEHOLDERS[normalizeMealType(this.mealType()) ?? 'OTHER'];
        if (this.inlineMeal() !== null) {
            return compact ? placeholder.compact : placeholder.full;
        }
        if (this.inputFocused()) {
            return width >= EXAMPLE_PLACEHOLDER_WIDTH ? 'AI_INPUT_BAR.FULL_EXAMPLE' : 'AI_INPUT_BAR.EXAMPLE';
        }
        if (this.mode() === 'emit') {
            return 'AI_INPUT_BAR.EDITOR_PLACEHOLDER';
        }
        return compact ? 'AI_INPUT_BAR.SHORT_PLACEHOLDER' : placeholder.full;
    });
    protected readonly voiceText = signal('');
    protected readonly isHistoryLabelCompact = signal(false);
    protected readonly speechErrorKey = signal<string | null>(null);
    protected readonly textSubmittedQuery = signal<string | null>(null);
    protected readonly textClock = signal<AiMealClock | undefined>(undefined);
    protected readonly textIsAnalyzing = this.recognition.text.analyzing;
    protected readonly textResults = this.recognition.text.results;
    protected readonly textIsNutritionLoading = this.recognition.text.nutritionLoading;
    protected readonly textNutrition = this.recognition.text.nutrition;
    protected readonly textErrorKey = this.recognition.text.errorKey;
    protected readonly textNutritionErrorKey = this.recognition.text.nutritionErrorKey;
    protected readonly hasTextResult = computed(() => this.textSubmittedQuery() !== null);
    protected readonly isSubmittingMeal = signal(false);
    protected readonly isListening = computed(
        () => this.speechRecognition.isListening() && this.speechRecognition.isOwnedBy(this.speechOwner),
    );
    protected readonly isSpeechSupported = this.speechRecognition.isSupported;
    private lastTextSource: AiRecognitionSource = 'Text';

    protected readonly photoSelection = signal<ImageSelection | null>(null);
    protected readonly photoIsPreparing = signal(false);
    protected readonly photoUploadClearRequest = signal(0);
    private photoUploadDismissed = false;
    protected readonly photoIsAnalyzing = this.recognition.photo.analyzing;
    protected readonly photoResults = this.recognition.photo.results;
    protected readonly photoIsNutritionLoading = this.recognition.photo.nutritionLoading;
    protected readonly photoNutrition = this.recognition.photo.nutrition;
    protected readonly photoErrorKey = this.recognition.photo.errorKey;
    protected readonly photoNutritionErrorKey = this.recognition.photo.nutritionErrorKey;
    protected readonly hasPhotoResult = computed(() => this.photoSelection() !== null);
    // Both result panels own their draft from the start of recognition until Add or dismissal.
    // eslint-disable-next-line local/prefer-protected-template-members -- The enclosing action bar checks for unsaved input before navigation.
    public readonly hasDraft = computed(
        () => this.voiceText().trim().length > 0 || this.isListening() || this.hasTextResult() || this.hasPhotoResult(),
    );
    protected readonly hasAttachedResult = this.hasTextResult;
    protected readonly microphoneIcon = computed(() => (this.isListening() ? 'mic' : 'mic_none'));
    protected readonly textSubmitIcon = computed(() =>
        this.textIsAnalyzing() || this.textIsNutritionLoading() ? 'hourglass_empty' : 'arrow_upward',
    );

    protected readonly isDisabled = computed(
        () =>
            this.isProcessing() ||
            this.textIsAnalyzing() ||
            this.textIsNutritionLoading() ||
            this.photoIsAnalyzing() ||
            this.photoIsPreparing() ||
            this.photoIsNutritionLoading() ||
            this.isSubmittingMeal(),
    );
    protected readonly isMicrophoneDisabled = computed(
        () => this.isDisabled() || (this.speechRecognition.isListening() && !this.isListening()),
    );
    protected readonly aiConsentSaveFailed = signal(false);

    protected readonly showDetails = computed(() => this.mode() === 'create');
    protected readonly submitLabelKey = computed(() =>
        this.mode() === 'create' ? 'MEAL_LIST.VOICE_CREATE_MEAL' : 'AI_INPUT_BAR.ADD_ACTION',
    );

    public constructor() {
        // Wait for the slot inputs so quick add cannot consume another composer's draft.
        afterNextRender(() => {
            const draft = this.drafts.take(this.authService.getUserId(), this.browserWindow.getPathname(), this.draftSlot());
            if (draft.length > 0) {
                this.voiceText.set(draft);
            }
        });
        this.destroyRef.onDestroy(() => {
            this.speechRecognition.stop(this.speechOwner);
            this.historyDialogRef()?.close();
            this.dismissPhotoResult();
        });
        effect(() => {
            if (!this.isPremium()) {
                this.speechErrorKey.set(null);
                this.aiConsentSaveFailed.set(false);
            }
            if (!this.active() || !this.isPremium()) {
                this.recognitionActionVersion++;
                this.speechRecognition.stop(this.speechOwner);
            }
        });
        effect(() => {
            const clearToken = this.clearToken();
            untracked(() => {
                if (clearToken > 0) {
                    this.clearState();
                }
            });
        });
        afterRenderEffect(onCleanup => {
            if (!this.active()) {
                return;
            }
            const inputElement = this.textInput().nativeElement;
            const showHistoryLabel = this.historyLabelKey() !== null;
            const space = this.historySpaceElement().nativeElement;
            const label = this.historyLabelElement().nativeElement;
            const overhead = this.historyButtonOverhead().nativeElement;
            const Observer = space.ownerDocument.defaultView?.ResizeObserver;
            const update = (): void => {
                this.inputWidth.set(inputElement.getBoundingClientRect().width);
                if (!showHistoryLabel) {
                    return;
                }
                const historyWidth = label.getBoundingClientRect().width + overhead.getBoundingClientRect().width;
                this.isHistoryLabelCompact.set(historyWidth > space.getBoundingClientRect().width);
            };
            update();
            if (Observer !== undefined) {
                const observer = new Observer(update);
                for (const element of showHistoryLabel ? [inputElement, space, label, overhead] : [inputElement]) {
                    observer.observe(element);
                }
                onCleanup(() => {
                    observer.disconnect();
                });
            }
        });
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- The enclosing action bar focuses the newly opened meal slot.
    public focus(): void {
        this.textInput().nativeElement.focus();
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- The action bar can request a save without reading private input text.
    public saveDraft(): void {
        this.drafts.save(this.authService.getUserId(), this.browserWindow.getPathname(), this.voiceText(), this.draftSlot());
    }

    protected onTextInput(value: string): void {
        if (this.speechRecognition.isOwnedBy(this.speechOwner)) {
            // An owned recording can emit a final transcript even after Stop.
            this.recognitionActionVersion++;
            if (this.speechRecognition.isListening()) {
                this.speechRecognition.stop(this.speechOwner);
            }
        }
        this.speechErrorKey.set(null);
        this.voiceText.set(value);
    }

    protected async submitTextAsync(source: AiRecognitionSource = 'Text'): Promise<void> {
        const text = this.voiceText().trim();
        if (text.length === 0 || this.isDisabled()) {
            return;
        }

        if (!this.ensurePremium()) {
            return;
        }

        if (!(await this.ensureRecognitionConsentAsync())) {
            return;
        }

        this.dismissPhotoResult();
        this.dismissTextResult();
        this.lastTextSource = source;
        // Capture once per new entry. Reanalysis must preserve the user's edited date and time.
        this.textClock.set(this.captureMealClock()?.());
        this.textSubmittedQuery.set(text);
        this.runTextAnalysis(text);
    }

    protected async toggleMicAsync(): Promise<void> {
        if (!this.active() || this.isMicrophoneDisabled()) {
            return;
        }
        this.speechErrorKey.set(null);
        if (this.isListening()) {
            this.speechRecognition.stop(this.speechOwner);
            return;
        }

        if (!this.ensurePremium()) {
            return;
        }

        if (!(await this.ensureRecognitionConsentAsync())) {
            return;
        }

        if (this.destroyRef.destroyed || !this.active() || this.isMicrophoneDisabled()) {
            return;
        }

        if (!this.isSpeechSupported) {
            this.speechErrorKey.set(SPEECH_ERROR_KEYS.unsupported);
            return;
        }

        const version = this.recognitionActionVersion;
        this.speechRecognition.start(
            resolveAppLocale(this.localizationService.getCurrentLanguage()),
            transcript => {
                this.onSpeechTranscript(transcript, version);
            },
            failure => {
                this.onSpeechError(failure, version);
            },
            this.speechOwner,
        );
    }

    private onSpeechTranscript(transcript: string, version: number): void {
        if (transcript.length > 0 && this.isCurrentRecognitionAction(version)) {
            this.voiceText.set(transcript);
            void this.submitTextAsync('Voice');
        }
    }

    private onSpeechError(failure: SpeechRecognitionFailure, version: number): void {
        if (this.isCurrentRecognitionAction(version)) {
            this.speechErrorKey.set(SPEECH_ERROR_KEYS[failure]);
        }
    }

    protected onTextAddToMeal(details: AiInputBarMealDetails): void {
        const nutrition = this.textNutrition();
        if (nutrition === null) {
            return;
        }

        this.submitMeal(
            buildTextAiInputBarResult({
                source: this.lastTextSource,
                mealType: this.mealType(),
                recognizedAtUtc: new Date().toISOString(),
                query: this.textSubmittedQuery(),
                details,
                nutrition,
                results: this.textResults(),
            }),
        );
    }

    protected async onPhotoClickAsync(photoUpload: ImageUploadFieldComponent): Promise<void> {
        if (this.isDisabled()) {
            return;
        }

        if (!this.ensurePremium()) {
            return;
        }

        const version = this.recognitionActionVersion;
        if (!(await this.ensureRecognitionConsentAsync()) || !this.isCurrentRecognitionAction(version) || this.isDisabled()) {
            return;
        }

        this.dismissTextResult();
        photoUpload.openFilePicker();
    }

    protected openRecognitionHistory(): void {
        if (this.isDisabled() || this.historyDialogRef() !== null) {
            return;
        }
        const dialogRef = this.fdDialogService.open<FoodRecognitionHistoryDialogComponent, never, FoodRecognitionJob>(
            FoodRecognitionHistoryDialogComponent,
            { preset: 'list', size: 'lg' },
        );
        this.historyDialogRef.set(dialogRef);
        dialogRef
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(job => {
                this.historyDialogRef.set(null);
                if (job !== undefined && job.isProductLabel !== true && !this.isDisabled()) {
                    this.dismissTextResult();
                    this.dismissPhotoResult();
                    this.photoSelection.set(imageSelection(job.imageUrl, job.imageAssetId));
                    this.openPhotoResultDialog();
                    this.recognition.resumePhoto(job.id);
                }
            });
    }

    protected onPhotoSelected(selection: ImageSelection | null): void {
        if (this.photoUploadDismissed || selection?.assetId === null || selection?.assetId === undefined) {
            return;
        }

        this.photoSelection.set(selection);
        this.photoIsPreparing.set(false);
        this.photoErrorKey.set(null);
        this.photoResults.set([]);
        this.photoNutrition.set(null);
        this.photoNutritionErrorKey.set(null);
        if (this.photoDialogRef() === null) {
            this.openPhotoResultDialog();
        }
        this.runPhotoAnalysis(selection.assetId);
    }

    protected onPhotoPreparationStarted(previewUrl: string): void {
        this.photoUploadDismissed = false;
        this.photoSelection.set(imageSelection(previewUrl, null));
        this.photoIsPreparing.set(true);
        this.photoErrorKey.set(null);
        this.photoResults.set([]);
        this.photoNutrition.set(null);
        this.photoNutritionErrorKey.set(null);
        this.openPhotoResultDialog();
    }

    protected onPhotoPreparationFailed(): void {
        this.photoSelection.set(null);
        this.photoIsPreparing.set(false);
        this.photoErrorKey.set('IMAGE_UPLOAD_FIELD.ERRORS.UPLOAD_FAILED');
    }

    protected onPhotoAddToMeal(details: AiInputBarMealDetails): void {
        const nutrition = this.photoNutrition();
        if (nutrition === null) {
            return;
        }

        const selection = this.photoSelection();
        this.submitMeal(
            buildPhotoAiInputBarResult({
                mealType: this.mealType(),
                selection,
                recognizedAtUtc: new Date().toISOString(),
                details,
                nutrition,
                results: this.photoResults(),
            }),
        );
    }

    protected dismissTextResult(): void {
        this.recognitionActionVersion++;
        this.textSubmittedQuery.set(null);
        this.recognition.clear(this.recognition.text);
    }

    protected onTextEditApplied(result: AiPhotoEditApplied): void {
        this.recognition.setEditResult(this.recognition.text, result.items, result.nutrition);
    }

    protected async onTextReanalyzeAsync(): Promise<void> {
        const query = this.textSubmittedQuery();
        if (query === null || query.length === 0 || this.textIsAnalyzing()) {
            return;
        }

        if (await this.ensureRecognitionConsentAsync()) {
            this.runTextAnalysis(query);
        }
    }

    protected dismissPhotoResult(): void {
        const dialogRef = this.photoDialogRef();
        this.photoDialogRef.set(null);
        dialogRef?.close();
        this.clearPhotoResult();
    }

    private clearPhotoResult(): void {
        if (this.photoIsPreparing()) {
            // The upload can finish before the field receives its clear request.
            this.photoUploadDismissed = true;
            this.photoUploadClearRequest.update(request => request + 1);
        }
        this.photoSelection.set(null);
        this.photoIsPreparing.set(false);
        this.recognition.clear(this.recognition.photo);
    }

    protected onPhotoEditApplied(result: AiPhotoEditApplied): void {
        this.recognition.setEditResult(this.recognition.photo, result.items, result.nutrition);
    }

    protected async onPhotoReanalyzeAsync(): Promise<void> {
        const assetId = this.photoSelection()?.assetId;
        if (assetId === null || assetId === undefined || this.isDisabled() || !this.ensurePremium()) {
            return;
        }
        if (!(await this.ensureRecognitionConsentAsync()) || this.photoSelection()?.assetId !== assetId || this.isDisabled()) {
            return;
        }

        this.photoErrorKey.set(null);
        this.photoResults.set([]);
        this.photoNutrition.set(null);
        this.photoNutritionErrorKey.set(null);
        this.runPhotoAnalysis(assetId);
    }

    protected clearState(): void {
        this.speechErrorKey.set(null);
        this.aiConsentSaveFailed.set(false);
        this.voiceText.set('');
        this.dismissTextResult();
        this.dismissPhotoResult();
    }

    private submitMeal(result: AiInputBarResult): void {
        if (this.mode() === 'emit') {
            this.mealRecognized.emit(result);
            this.clearState();
            if (this.isListening()) {
                this.speechRecognition.stop(this.speechOwner);
            }
            return;
        }

        this.mealCreateRequested.emit(result);
    }

    private runTextAnalysis(text: string): void {
        this.recognition.analyzeText(text);
    }

    private runPhotoAnalysis(assetId: ImageAssetId): void {
        this.recognition.analyzePhoto(assetId);
    }

    private openPhotoResultDialog(): void {
        const clock = this.captureMealClock()?.();
        const previousDialog = this.photoDialogRef();
        this.photoDialogRef.set(null);
        previousDialog?.close();
        const dialogRef = this.fdDialogService.open(AiPhotoResultComponent, {
            size: 'xl',
            width: '94vw',
            height: '92vh',
            maxWidth: '94vw',
            panelClass: 'fd-ai-photo-result-dialog-panel',
            data: {
                imageUrl: () => this.photoSelection()?.url ?? null,
                submitLabelKey: () => this.submitLabelKey(),
                initialMealInstant: clock?.original,
                initialMealTimeZone: clock?.zone,
                showDetails: () => this.showDetails(),
                results: () => this.photoResults(),
                isAnalyzing: () => this.photoIsAnalyzing(),
                isPreparing: () => this.photoIsPreparing(),
                isNutritionLoading: () => this.photoIsNutritionLoading(),
                nutrition: () => this.photoNutrition(),
                errorKey: () => this.photoErrorKey(),
                nutritionErrorKey: () => this.photoNutritionErrorKey(),
                isProcessing: () => this.isProcessing(),
            },
        });
        this.bindPhotoDialog(dialogRef);
    }

    private bindPhotoDialog(dialogRef: FdUiDialogRef<AiPhotoResultComponent>): void {
        const component = dialogRef.componentInstance;
        component?.dismissed.subscribe(() => {
            this.dismissPhotoResult();
        });
        component?.addToMeal.subscribe(details => {
            this.onPhotoAddToMeal(details);
        });
        component?.editApplied.subscribe(result => {
            this.onPhotoEditApplied(result);
        });
        component?.reanalyzeRequested.subscribe(() => {
            void this.onPhotoReanalyzeAsync();
        });
        this.photoDialogRef.set(dialogRef);
        dialogRef
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                if (this.photoDialogRef() === dialogRef) {
                    this.photoDialogRef.set(null);
                    this.clearPhotoResult();
                }
            });
    }

    private ensurePremium(): boolean {
        if (this.isPremium()) {
            return true;
        }

        const dialog = this.fdDialogService.open<PremiumRequiredDialogComponent, never, boolean>(PremiumRequiredDialogComponent, {
            preset: 'confirm',
        });
        const unregisterClose = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        dialog
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef), finalize(unregisterClose))
            .subscribe(confirmed => {
                if (confirmed === true) {
                    this.saveDraft();
                    void this.navigationService.navigateToPremiumAccessAsync();
                }
            });

        return false;
    }

    private async ensureRecognitionConsentAsync(): Promise<boolean> {
        const version = this.recognitionActionVersion;
        if (this.pendingRecognitionConsentVersion === version) {
            return false;
        }

        this.pendingRecognitionConsentVersion = version;
        this.aiConsentSaveFailed.set(false);
        try {
            return (
                this.isCurrentRecognitionAction(version) &&
                (await this.privacy.ensureHealthConsentAsync(true)) &&
                this.isCurrentRecognitionAction(version) &&
                (await this.ensureAiConsentAsync(version)) &&
                this.isCurrentRecognitionAction(version)
            );
        } finally {
            if (this.pendingRecognitionConsentVersion === version) {
                this.pendingRecognitionConsentVersion = null;
            }
        }
    }

    private isCurrentRecognitionAction(version: number): boolean {
        return !this.destroyRef.destroyed && this.active() && this.isPremium() && version === this.recognitionActionVersion;
    }

    private async ensureAiConsentAsync(version: number): Promise<boolean> {
        const cachedUser = this.userFacade.user();
        if (cachedUser?.aiConsentAcceptedAt !== null && cachedUser?.aiConsentAcceptedAt !== undefined) {
            return true;
        }

        const freshUser = await firstValueFrom(this.userFacade.getInfoSilently().pipe(takeUntilDestroyed(this.destroyRef)), {
            defaultValue: null,
        });
        if (!this.isCurrentRecognitionAction(version)) {
            return false;
        }
        if (freshUser?.aiConsentAcceptedAt !== null && freshUser?.aiConsentAcceptedAt !== undefined) {
            return true;
        }

        return this.requestAiConsentAsync(version);
    }

    private async requestAiConsentAsync(version: number): Promise<boolean> {
        const dialog = this.fdDialogService.open<AiConsentDialogComponent, never, boolean>(AiConsentDialogComponent, {
            size: 'lg',
            disableClose: true,
        });
        const unregister = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        const accepted = await firstValueFrom(dialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)), {
            defaultValue: false,
        }).finally(unregister);
        if (accepted !== true || this.destroyRef.destroyed) {
            return false;
        }

        try {
            await firstValueFrom(this.userFacade.acceptAiConsent());
            return true;
        } catch {
            if (this.isCurrentRecognitionAction(version)) {
                this.aiConsentSaveFailed.set(true);
            }
            return false;
        }
    }
}
