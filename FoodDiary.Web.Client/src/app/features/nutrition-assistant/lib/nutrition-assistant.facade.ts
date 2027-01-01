import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, DOCUMENT, inject, Injectable, linkedSignal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { HTTP_STATUS } from 'fd-api/http-status';
import { finalize, map, type Observable, tap } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { FeatureAccessService } from '../../../shared/api/feature-access.service';
import { getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { NutritionAssistantService } from '../api/nutrition-assistant.service';
import { ASSISTANT_AVAILABLE } from '../contracts/assistant-availability';
import {
    ANALYSIS_DAYS,
    type AssistantChange,
    type AssistantReportId,
    type AssistantSendRequest,
    type AssistantSettings,
    type AssistantState,
    type DiaryDays,
    MESSAGE_LENGTH,
} from '../models/nutrition-assistant.data';

type Panel = 'chat' | 'settings' | 'memory';
type Composer = { text: string; onceDiaryDays: DiaryDays; attachReport: boolean };
type ChatOwner = { id: string; session: string | null };

function contextLimitMessage(days: DiaryDays): string {
    if (days === ANALYSIS_DAYS) {
        return 'NUTRITION_ASSISTANT.CONTEXT_WEEK';
    }
    return days > 1 ? 'NUTRITION_ASSISTANT.CONTEXT_TODAY' : 'NUTRITION_ASSISTANT.CONTEXT_SHORTEN';
}

function readReport(value: string | null): AssistantReportId | null {
    return value !== null && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu.test(value)
        ? entityId<'weekly-analysis'>(value.toLowerCase())
        : null;
}

@Injectable()
export class NutritionAssistantFacade {
    private readonly auth = inject(AuthService);
    private readonly document = inject(DOCUMENT);
    private readonly api = inject(NutritionAssistantService);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly destroyRef = inject(DestroyRef);
    private readonly storage = inject(BrowserStorageService);

    private readonly access = inject(FeatureAccessService);
    private readonly available = inject(ASSISTANT_AVAILABLE);
    public readonly accessDenied = computed(() => !this.available() && !this.access.pending());
    // Keep the draft during a same-session recheck, but never carry it over to another session or a new grant.
    private readonly owner = linkedSignal({
        source: () => ({
            id: this.auth.getUserId(),
            session: this.auth.getSessionKey(),
            allowed: this.available(),
            denied: this.accessDenied(),
        }),
        computation: ({ id, session, allowed, denied }, previous): ChatOwner | undefined => {
            if (denied || id === null || id.length === 0) {
                return undefined;
            }
            const existing = previous?.value;
            if (existing?.id === id && existing.session === session) {
                return existing;
            }
            return allowed ? { id, session } : undefined;
        },
    });
    private readonly hintKey = computed(() => `fd.assistant.replyHints.${this.owner()?.id}`);
    private readonly hints = linkedSignal(() => this.storage.getItem('local', this.hintKey()) !== 'off');
    public readonly replyHints = this.hints.asReadonly();
    private readonly conversation = rxResource({
        params: this.owner,
        stream: ({ params }) =>
            this.api.load().pipe(
                tap({
                    error: (error: unknown) => {
                        if (params === this.owner() && error instanceof HttpErrorResponse && error.status === HTTP_STATUS.Forbidden) {
                            this.access.refresh();
                        }
                    },
                }),
            ),
    });
    public readonly state = computed(() => (this.available() && this.conversation.hasValue() ? this.conversation.value() : null));
    public readonly loading = computed(() => this.access.pending() || this.conversation.isLoading());
    public readonly loadError = computed(() => this.conversation.error() !== undefined);
    private readonly operation = linkedSignal({ source: this.owner, computation: (): AssistantSendRequest | null => null });
    private readonly working = linkedSignal({ source: this.owner, computation: (): 'sending' | 'saving' | null => null });
    public readonly busy = computed(() => this.working() !== null || this.conversation.isLoading());
    public readonly sending = computed(() => this.working() === 'sending');
    public readonly problem = linkedSignal({ source: this.owner, computation: (): string | null => null });
    private readonly settingsRequested = toSignal(this.route.queryParamMap.pipe(map(params => params.get('section') === 'settings')), {
        requireSync: true,
    });
    public readonly panel = linkedSignal({
        source: () => ({ owner: this.owner(), settings: this.settingsRequested() }),
        computation: ({ settings }): Panel => (settings ? 'settings' : 'chat'),
    });
    public readonly report = toSignal(this.route.queryParamMap.pipe(map(params => readReport(params.get('report')))), {
        initialValue: null,
    });
    public readonly draft = linkedSignal({
        source: () => ({ owner: this.owner(), report: this.report() }),
        computation: (current, previous): Composer => ({
            text: previous !== undefined && current.owner === previous.source.owner ? previous.value.text : '',
            onceDiaryDays: 0,
            attachReport: false,
        }),
    });
    public readonly reviewRequired = computed(() => {
        const state = this.state();
        return (
            state?.settings.accepted === true &&
            ((!state.diaryEnabled && (state.settings.diaryDays > 0 || state.settings.includeGoals)) ||
                (!state.memoryEnabled && state.settings.memoryEnabled) ||
                (!state.initiativesEnabled && state.settings.initiativeMode !== 'off'))
        );
    });
    public readonly canChat = computed(() => {
        const state = this.state();
        return state?.enabled === true && state.canChat && state.settings.accepted && !this.reviewRequired();
    });
    public readonly hasAllowance = computed(() => {
        const state = this.state();
        return state !== null && state.remaining > 0 && state.dailyRemaining > 0;
    });
    public readonly days = computed(() =>
        this.draft().onceDiaryDays > 0 ? this.draft().onceDiaryDays : (this.state()?.settings.diaryDays ?? 0),
    );
    private readonly allowedContext = computed(
        () =>
            (this.days() === 0 || this.state()?.diaryEnabled === true) &&
            (!this.draft().attachReport || (this.days() > 0 && this.report() !== null)),
    );
    public readonly canSend = computed(() => {
        const { text } = this.draft();
        return (
            this.canChat() &&
            !this.busy() &&
            this.hasAllowance() &&
            this.allowedContext() &&
            text.trim().length > 0 &&
            text.length <= MESSAGE_LENGTH
        );
    });

    public refresh(): void {
        if (!this.busy()) {
            this.problem.set(null);
            this.conversation.reload();
        }
    }

    public save(settings: AssistantSettings, showHints = this.replyHints()): void {
        if (this.busy() || this.state()?.revision !== settings.revision || (settings.accepted && this.state()?.canChat !== true)) {
            return;
        }
        if (showHints !== this.replyHints() && this.displayOnly(settings)) {
            // A display-only change must not renew consent or reset the conversation.
            this.setHints(showHints);
            this.panel.set('chat');
            return;
        }
        this.update(this.api.save(settings), () => {
            this.setHints(showHints);
            this.panel.set('chat');
            this.resetAttachment();
            if (!settings.accepted) {
                this.resetDraft();
            }
        });
    }

    private displayOnly(settings: AssistantSettings): boolean {
        const current = this.state()?.settings;
        return (
            current !== undefined &&
            settings.accepted &&
            this.canChat() &&
            current.diaryDays === settings.diaryDays &&
            current.includeGoals === settings.includeGoals &&
            current.memoryEnabled === settings.memoryEnabled &&
            current.initiativeMode === settings.initiativeMode &&
            current.language === settings.language
        );
    }

    private setHints(enabled: boolean): void {
        if (enabled === this.replyHints()) {
            return;
        }
        this.hints.set(enabled);
        if (enabled) {
            this.storage.removeItem('local', this.hintKey());
        } else {
            this.storage.setItem('local', this.hintKey(), 'off');
        }
    }

    public download(): void {
        const state = this.state();
        if (state?.enabled !== true || this.busy()) {
            return;
        }
        const { settings, memories, messages, experiment } = state;
        const json = JSON.stringify({ settings, memories, messages, experiment }, null, 2);
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        try {
            const anchor = this.document.createElement('a');
            anchor.href = url;
            anchor.download = 'food-diary-assistant.json';
            anchor.click();
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    public manage(change: AssistantChange, success?: () => void): void {
        const state = this.state();
        if (state?.enabled !== true || this.busy()) {
            return;
        }
        this.update(this.api.change(state.revision, change), () => {
            if (change.kind === 'eraseAll' || change.kind === 'clearHistory') {
                this.resetDraft();
                this.panel.set('chat');
            }
            success?.();
        });
    }

    public send(): void {
        const state = this.state();
        if (state === null || !this.canSend()) {
            return;
        }
        const draft = this.draft();
        const text = draft.text.trim();
        const reportId = draft.attachReport ? this.report() : null;
        const { onceDiaryDays } = draft;
        const previous = this.operation();
        const request =
            previous?.revision === state.revision &&
            previous.text === text &&
            previous.reportId === reportId &&
            previous.onceDiaryDays === onceDiaryDays
                ? previous
                : { operationId: crypto.randomUUID(), revision: state.revision, text, reportId, onceDiaryDays };
        this.operation.set(request);
        this.update(
            this.api.send(request),
            () => {
                this.resetDraft();
                if (this.report() !== null) {
                    void this.router.navigate([], {
                        relativeTo: this.route,
                        queryParams: { report: null },
                        queryParamsHandling: 'merge',
                        replaceUrl: true,
                    });
                }
            },
            true,
        );
    }

    private resetDraft(): void {
        this.draft.set({ text: '', onceDiaryDays: 0, attachReport: false });
    }

    private resetAttachment(): void {
        this.draft.update(({ text }) => ({ text, onceDiaryDays: 0, attachReport: false }));
    }

    private update(request: Observable<AssistantState>, success: () => void, sending = false): void {
        const owner = this.owner();
        this.working.set(sending ? 'sending' : 'saving');
        this.problem.set(null);
        request
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    if (this.owner() === owner) {
                        this.working.set(null);
                    }
                }),
            )
            .subscribe({
                next: updated => {
                    if (owner !== this.owner()) {
                        return;
                    }
                    this.operation.set(null);
                    this.conversation.set(updated);
                    success();
                },
                error: (error: unknown) => {
                    if (owner === this.owner()) {
                        this.handleFailure(error);
                    }
                },
            });
    }

    private handleFailure(error: unknown): void {
        const status = error instanceof HttpErrorResponse ? error.status : 0;
        const code = getStringProperty(getRecordProperty(error, 'error'), 'error');
        if (code === 'Assistant.ContextLimit' && status === HTTP_STATUS.BadRequest) {
            // The server settled this operation. Refresh the revision without changing the question or one-time scope.
            this.problem.set(contextLimitMessage(this.days()));
            this.operation.set(null);
            this.conversation.reload();
            return;
        }
        if (status === HTTP_STATUS.Forbidden) {
            this.owner.set(undefined);
            this.access.refresh();
            return;
        }
        if (status === HTTP_STATUS.Conflict || status === HTTP_STATUS.TooManyRequests) {
            this.problem.set(status === HTTP_STATUS.Conflict ? 'NUTRITION_ASSISTANT.CONFLICT' : 'NUTRITION_ASSISTANT.ACCESS_CHANGED');
            this.resetAttachment();
            this.conversation.reload();
            return;
        }
        this.problem.set(status === HTTP_STATUS.BadRequest ? 'NUTRITION_ASSISTANT.CHECK_DATA' : 'NUTRITION_ASSISTANT.FAILED');
    }
}
