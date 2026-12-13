import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, inject, PLATFORM_ID, Service, signal } from '@angular/core';

/** A single local calendar clock shared by the application and date controls. */
@Service()
export class CurrentLocalDayService {
    private readonly document = inject(DOCUMENT);
    private readonly currentDay = signal(new Date());
    public readonly today = this.currentDay.asReadonly();

    public constructor() {
        const view = this.document.defaultView;
        if (view === null || !isPlatformBrowser(inject(PLATFORM_ID))) {
            return;
        }

        let timer: number | undefined;
        const refresh = (): void => {
            const now = new Date();
            if (now.toDateString() !== this.currentDay().toDateString()) {
                this.currentDay.set(now);
            }

            view.clearTimeout(timer);
            const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
            timer = view.setTimeout(refresh, nextDay.getTime() - now.getTime());
        };

        refresh();
        this.document.addEventListener('visibilitychange', refresh);
        view.addEventListener('focus', refresh);
        inject(DestroyRef).onDestroy(() => {
            view.clearTimeout(timer);
            this.document.removeEventListener('visibilitychange', refresh);
            view.removeEventListener('focus', refresh);
        });
    }
}
