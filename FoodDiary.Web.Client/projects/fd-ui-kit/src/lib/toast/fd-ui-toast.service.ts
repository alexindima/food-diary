import type { AriaLivePoliteness } from '@angular/cdk/a11y';
import { isPlatformBrowser } from '@angular/common';
import { computed, DestroyRef, DOCUMENT, inject, PLATFORM_ID, Service, signal } from '@angular/core';
import { type Observable, Subject } from 'rxjs';

import { TOAST_EXIT_MS, ToastTimer } from './toast-timer';

export type FdUiToastAppearance = 'default' | 'positive' | 'negative' | 'warning' | 'info';
export type FdUiToastHorizontalPosition = 'start' | 'center' | 'end';
export type FdUiToastVerticalPosition = 'top' | 'bottom';

export type FdUiToastProgress = {
    value: number;
    max: number;
    label: string;
};

export type FdUiToastOptions = {
    key?: string;
    detail?: string;
    /** Limit the visible message to this many lines. The live region keeps the full text. */
    messageLines?: number;
    icon?: string;
    action?: string;
    appearance?: FdUiToastAppearance;
    duration?: number;
    horizontalPosition?: FdUiToastHorizontalPosition;
    verticalPosition?: FdUiToastVerticalPosition;
    politeness?: AriaLivePoliteness;
    progress?: FdUiToastProgress;
};

type FdUiToastSemanticKind = 'success' | 'error' | 'info';

const MOBILE_QUERY = '(max-width: 768px)';
const DEFAULT_DURATION_MS = 5_000;
const SUCCESS_DURATION_MS = 3_500;
const INFO_DURATION_MS = 4_000;
const RANDOM_ID_RADIX = 36;
const RANDOM_ID_SLICE_START = 2;
const RANDOM_ID_SLICE_END = 9;

export type FdUiToastDismiss = {
    dismissedByAction: boolean;
};

export type FdUiToastInstance = {
    id: string;
    key?: string;
    detail?: string;
    icon?: string;
    message: string;
    messageLines?: number;
    action?: string;
    appearance: FdUiToastAppearance;
    duration: number;
    horizontalPosition: FdUiToastHorizontalPosition;
    verticalPosition: FdUiToastVerticalPosition;
    politeness: AriaLivePoliteness;
    leaving: boolean;
    progress?: FdUiToastProgress;
};

export class FdUiToastRef {
    private readonly afterDismissedSubject = new Subject<FdUiToastDismiss>();
    private readonly actionSubject = new Subject<void>();

    public constructor(private readonly dismissFn: () => void) {}

    public dismiss(): void {
        this.dismissFn();
    }

    public afterDismissed(): Observable<FdUiToastDismiss> {
        return this.afterDismissedSubject.asObservable();
    }

    public onAction(): Observable<void> {
        return this.actionSubject.asObservable();
    }

    public notifyAction(): void {
        this.actionSubject.next();
        this.actionSubject.complete();
    }

    public notifyDismiss(dismissedByAction: boolean): void {
        this.actionSubject.complete();
        this.afterDismissedSubject.next({ dismissedByAction });
        this.afterDismissedSubject.complete();
    }
}

export type ToastPresentation = {
    toast: FdUiToastInstance;
    timer: ToastTimer;
};

type ToastEntry = ToastPresentation & {
    ref: FdUiToastRef;
};

@Service()
export class FdUiToastService {
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly mobile: Partial<MediaQueryList> | undefined =
        isPlatformBrowser(inject(PLATFORM_ID)) && typeof this.document.defaultView?.matchMedia === 'function'
            ? this.document.defaultView.matchMedia(MOBILE_QUERY)
            : undefined;
    private readonly narrow = signal(this.mobile?.matches === true);
    private readonly entries = signal<ToastEntry[]>([]);
    private readonly exitTimers = new Set<ReturnType<typeof setTimeout>>();

    public readonly toasts = computed(() => this.entries().map(entry => entry.toast));
    public readonly visibleToasts = computed<readonly ToastPresentation[]>(() =>
        this.narrow() ? this.entries().slice(0, 1) : this.entries(),
    );

    public constructor() {
        const updateViewport = (): void => {
            this.narrow.set(this.mobile?.matches === true);
            this.syncTimers();
        };
        const updateVisibility = (): void => {
            this.syncTimers();
        };
        this.mobile?.addEventListener?.('change', updateViewport);
        this.document.addEventListener('visibilitychange', updateVisibility);
        this.destroyRef.onDestroy(() => {
            this.mobile?.removeEventListener?.('change', updateViewport);
            this.document.removeEventListener('visibilitychange', updateVisibility);
            this.entries().forEach(entry => {
                entry.timer.stop();
            });
            this.exitTimers.forEach(handle => {
                clearTimeout(handle);
            });
        });
    }

    public open(message: string, options: FdUiToastOptions = {}): FdUiToastRef {
        const existing = this.findDuplicate(message, options);
        if (existing !== undefined) {
            const refreshed = this.refreshToast(existing.toast, message, options);
            this.entries.update(current => current.map(entry => (entry === existing ? { ...entry, toast: refreshed } : entry)));
            if (existing.toast.detail !== refreshed.detail) {
                existing.timer.setPaused('details', false);
            }
            existing.timer.reset(refreshed.duration);
            return existing.ref;
        }

        const id = this.generateId();
        const toast: FdUiToastInstance = {
            id,
            key: options.key,
            detail: options.detail,
            icon: options.icon,
            message,
            messageLines: options.messageLines,
            action: options.action,
            appearance: options.appearance ?? 'default',
            duration: options.duration ?? DEFAULT_DURATION_MS,
            horizontalPosition: options.horizontalPosition ?? 'end',
            verticalPosition: options.verticalPosition ?? 'bottom',
            politeness: options.politeness ?? 'polite',
            leaving: false,
            progress: options.progress,
        };

        const ref = new FdUiToastRef(() => {
            this.dismiss(id);
        });
        const timer = new ToastTimer(() => {
            this.dismiss(id);
        });
        this.entries.update(current => [...current, { toast, ref, timer }]);
        this.syncTimers();
        timer.reset(toast.duration);
        return ref;
    }

    public success(message: string, options: FdUiToastOptions = {}): FdUiToastRef {
        return this.open(message, this.buildSemanticOptions('success', options));
    }

    public error(message: string, options: FdUiToastOptions = {}): FdUiToastRef {
        return this.open(message, this.buildSemanticOptions('error', options));
    }

    public info(message: string, options: FdUiToastOptions = {}): FdUiToastRef {
        return this.open(message, this.buildSemanticOptions('info', options));
    }

    public dismiss(id: string, dismissedByAction = false): void {
        const entry = this.entries().find(({ toast }) => toast.id === id);
        if (entry === undefined || entry.toast.leaving) {
            return;
        }

        entry.timer.stop();
        this.entries.update(current =>
            current.map(item => (item === entry ? { ...entry, toast: { ...entry.toast, leaving: true } } : item)),
        );

        const exit = setTimeout(() => {
            this.exitTimers.delete(exit);
            this.entries.update(current => current.filter(item => item.ref !== entry.ref));
            this.syncTimers();
            entry.ref.notifyDismiss(dismissedByAction);
        }, TOAST_EXIT_MS);
        this.exitTimers.add(exit);
    }

    public dismissAll(): void {
        this.entries().forEach(({ toast }) => {
            this.dismiss(toast.id);
        });
    }

    public triggerAction(id: string): void {
        const entry = this.entries().find(({ toast }) => toast.id === id);
        if (entry === undefined || entry.toast.leaving || entry.toast.action === undefined) {
            return;
        }
        this.dismiss(id, true);
        entry.ref.notifyAction();
    }

    private findDuplicate(message: string, options: FdUiToastOptions): ToastEntry | undefined {
        if (options.key !== undefined) {
            return this.entries().find(({ toast }) => !toast.leaving && toast.key === options.key);
        }
        const appearance = options.appearance ?? 'default';
        const horizontalPosition = options.horizontalPosition ?? 'end';
        const verticalPosition = options.verticalPosition ?? 'bottom';

        return this.entries().find(
            ({ toast }) =>
                !toast.leaving &&
                toast.key === undefined &&
                toast.message === message &&
                toast.detail === options.detail &&
                toast.icon === options.icon &&
                toast.appearance === appearance &&
                toast.action === options.action &&
                toast.horizontalPosition === horizontalPosition &&
                toast.verticalPosition === verticalPosition,
        );
    }

    private refreshToast(toast: FdUiToastInstance, message: string, options: FdUiToastOptions): FdUiToastInstance {
        return {
            ...toast,
            detail: options.detail,
            icon: options.icon,
            message: toast.progress !== undefined && options.progress === undefined ? toast.message : message,
            messageLines: options.messageLines,
            appearance: options.appearance ?? toast.appearance,
            horizontalPosition: options.horizontalPosition ?? toast.horizontalPosition,
            verticalPosition: options.verticalPosition ?? toast.verticalPosition,
            action: options.action ?? toast.action,
            duration: options.duration ?? DEFAULT_DURATION_MS,
            politeness: options.politeness ?? toast.politeness,
            progress: options.progress ?? toast.progress,
        };
    }

    private syncTimers(): void {
        const narrow = this.narrow();
        this.entries().forEach(({ timer }, index) => {
            timer.setPaused('queue', narrow && index > 0);
            timer.setPaused('page', this.document.hidden);
        });
    }

    private generateId(): string {
        if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
            return crypto.randomUUID();
        }

        return `fd-ui-toast-${Date.now()}-${Math.random().toString(RANDOM_ID_RADIX).slice(RANDOM_ID_SLICE_START, RANDOM_ID_SLICE_END)}`;
    }

    private buildSemanticOptions(kind: FdUiToastSemanticKind, options: FdUiToastOptions): FdUiToastOptions {
        switch (kind) {
            case 'success': {
                return {
                    appearance: 'positive',
                    duration: SUCCESS_DURATION_MS,
                    politeness: 'polite',
                    ...options,
                };
            }
            case 'error': {
                return {
                    appearance: 'negative',
                    duration: options.action === undefined ? DEFAULT_DURATION_MS : 0,
                    politeness: 'assertive',
                    ...options,
                };
            }
            case 'info': {
                return {
                    appearance: 'info',
                    duration: INFO_DURATION_MS,
                    politeness: 'polite',
                    ...options,
                };
            }
        }
    }
}
