import { Directive, effect, input, output, signal, untracked } from '@angular/core';

import type { AiInputBarResult } from '../ai-input-bar/ai-input-bar.types';

/** Each slot keeps its own draft. Only a successful save clears the submitted slot. */
@Directive()
export abstract class MealSlotControls {
    private submittedAiSlot: string | null = null;
    private lastClearToken = 0;
    public readonly isAiMealSaving = input(false);
    public readonly aiMealClearToken = input(0);
    public readonly add = output<string | null | undefined>();
    public readonly aiMealCreateRequested = output<AiInputBarResult>();
    protected readonly expandedAiSlot = signal<string | null>(null);
    protected readonly aiMealClearTokens = signal<ReadonlyMap<string, number>>(new Map());

    public constructor() {
        effect(() => {
            const clearToken = this.aiMealClearToken();
            const saving = this.isAiMealSaving();
            untracked(() => {
                if (clearToken !== this.lastClearToken) {
                    this.lastClearToken = clearToken;
                    const slot = this.submittedAiSlot;
                    if (slot !== null) {
                        this.aiMealClearTokens.update(tokens => new Map(tokens).set(slot, clearToken));
                        if (this.expandedAiSlot() === slot) {
                            this.expandedAiSlot.set(null);
                        }
                    }
                    this.submittedAiSlot = null;
                } else if (!saving) {
                    this.submittedAiSlot = null;
                }
            });
        });
    }

    protected toggleAi(slot: string | null = null): void {
        if (this.isAiMealSaving()) {
            return;
        }
        this.expandedAiSlot.update(current => (current === slot ? null : slot));
    }

    protected createMealFromAiResult(result: AiInputBarResult): void {
        this.submittedAiSlot = this.expandedAiSlot();
        this.aiMealCreateRequested.emit(result);
    }
}
