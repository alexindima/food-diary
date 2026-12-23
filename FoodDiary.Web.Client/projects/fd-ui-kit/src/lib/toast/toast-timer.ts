import { signal } from '@angular/core';

export const TOAST_ENTER_MS = 180;
export const TOAST_EXIT_MS = 150;

type PauseReason = 'queue' | 'page' | 'hover' | 'focus' | 'press' | 'details';

/** One deadline per toast. The ring reads the same elapsed time on mount and resume. */
export class ToastTimer {
    private readonly blockers = new Set<PauseReason>();
    private handle?: ReturnType<typeof setTimeout>;
    private started = 0;
    private remaining = 0;
    private total = 0;
    public readonly paused = signal(false);

    public constructor(private readonly expire: () => void) {}

    public get elapsed(): number {
        return this.total - this.remaining + (this.handle === undefined ? 0 : performance.now() - this.started);
    }

    public reset(duration: number): void {
        this.stop();
        this.total = duration > 0 ? duration + TOAST_ENTER_MS : 0;
        this.remaining = this.total;
        this.schedule();
    }

    public setPaused(reason: PauseReason, pause: boolean): void {
        const wasBlocked = this.blockers.size > 0;
        if (pause) {
            this.blockers.add(reason);
        } else {
            this.blockers.delete(reason);
        }
        const blocked = this.blockers.size > 0;
        if (wasBlocked === blocked) {
            return;
        }
        this.paused.set(blocked);
        if (blocked) {
            this.remaining = Math.max(0, this.total - this.elapsed);
            this.cancel();
        } else {
            this.schedule();
        }
    }

    public stop(): void {
        this.cancel();
        this.total = 0;
        this.remaining = 0;
    }

    private cancel(): void {
        clearTimeout(this.handle);
        this.handle = undefined;
    }

    private schedule(): void {
        if (this.total > 0 && this.blockers.size === 0) {
            this.started = performance.now();
            this.handle = setTimeout(this.expire, this.remaining);
        }
    }
}
