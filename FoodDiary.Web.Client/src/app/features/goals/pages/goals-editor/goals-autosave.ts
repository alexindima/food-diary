import { computed, DestroyRef, inject, signal } from '@angular/core';

import type { UpdateGoalsRequest } from '../../../../shared/models/goals.data';
import { getGoalChanges } from '../../lib/goals-state.mapper';
import { buildDraftRequest, type GoalsDraft, isGoalsDraftValid } from './goals-editor.models';

const STEP_DELAY_MS = 500;

/** Only completed edits enter the queue. A response must never commit the text currently being typed. */
export class GoalsAutosave {
    private readonly destroyRef = inject(DestroyRef);
    private readonly confirmed = signal<GoalsDraft | null>(null);
    private readonly override = signal<GoalsDraft | null>(null);
    private readonly baseline = computed(() => this.confirmed() ?? this.initial());
    public readonly draft = computed(() => this.override() ?? this.baseline());
    public readonly dirty = computed(() => {
        const current = this.override();
        return current !== null && (!isGoalsDraftValid(current) || Object.keys(this.diff(current)).length > 0);
    });
    private timer?: ReturnType<typeof setTimeout>;
    private editing = false;
    private queued: GoalsDraft | null = null;
    private pending: Promise<boolean> | null = null;

    public constructor(
        private readonly initial: () => GoalsDraft,
        private readonly write: (request: UpdateGoalsRequest, retry: () => void) => Promise<boolean>,
    ) {
        this.destroyRef.onDestroy(() => {
            this.cancelTimer();
        });
    }

    public beginInput(): void {
        if (this.timer !== undefined) {
            void this.flushAsync();
        }
        this.editing = true;
    }

    public endInput(): void {
        this.editing = false;
        void this.flushAsync();
    }

    public update(draft: GoalsDraft, immediate = false): void {
        this.override.set(draft);
        this.cancelTimer();
        if (!this.editing) {
            this.timer = setTimeout(() => void this.flushAsync(), immediate ? 0 : STEP_DELAY_MS);
        }
    }

    public discard(): void {
        this.cancelTimer();
        this.queued = null;
        this.override.set(null);
    }

    public pendingAutosaveAsync(): Promise<void> | null {
        if (this.pending === null && this.timer === undefined && !this.editing) {
            return null;
        }
        return this.flushAsync().then(() => undefined);
    }

    public async flushAsync(): Promise<boolean> {
        this.cancelTimer();
        const current = this.draft();
        if (isGoalsDraftValid(current) && (this.pending !== null || this.dirty())) {
            this.queued = current;
        }
        if (this.pending === null && this.queued !== null) {
            this.pending = this.drainAsync().finally(() => {
                this.pending = null;
            });
        }
        if (this.pending !== null && !(await this.pending)) {
            return false;
        }
        return !this.dirty();
    }

    private async drainAsync(): Promise<boolean> {
        while (this.queued !== null && !this.destroyRef.destroyed) {
            const submitted = this.queued;
            this.queued = null;
            const changes = this.diff(submitted);
            if (Object.keys(changes).length === 0) {
                continue;
            }
            if (!(await this.write(changes, this.retry.bind(this)))) {
                this.queued = null;
                return false;
            }
            this.confirmed.set({
                ...submitted,
                scaleMacros: changes.scaleMacrosWithCalories ?? this.baseline().scaleMacros,
                dayCalories:
                    submitted.cyclingEnabled || this.baseline().cyclingEnabled ? submitted.dayCalories : this.baseline().dayCalories,
            });
            if (this.override() === submitted) {
                this.override.set(null);
            }
        }
        return true;
    }

    private retry(): void {
        if (!this.destroyRef.destroyed) {
            void this.flushAsync();
        }
    }

    private diff(current: GoalsDraft): UpdateGoalsRequest {
        return getGoalChanges(buildDraftRequest(current), buildDraftRequest(this.baseline()));
    }

    private cancelTimer(): void {
        clearTimeout(this.timer);
        this.timer = undefined;
    }
}
