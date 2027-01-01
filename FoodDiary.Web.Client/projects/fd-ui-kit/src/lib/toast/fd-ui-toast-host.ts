import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    InjectionToken,
    input,
    signal,
    type WritableSignal,
} from '@angular/core';

import {
    type FdUiToastHorizontalPosition,
    FdUiToastService,
    type FdUiToastVerticalPosition,
    type ToastPresentation,
} from './fd-ui-toast.service';
import { FdUiToastItemComponent } from './fd-ui-toast-item';

type FdUiToastViewport = {
    key: string;
    horizontalPosition: FdUiToastHorizontalPosition;
    verticalPosition: FdUiToastVerticalPosition;
    toasts: ToastPresentation[];
};

// A modal can mount a host inside its focus boundary while the application is inert.
// Keep a single live region and let the original host resume the same timers on close.
type ToastHost = { owner: FdUiToastService };
const TOAST_HOSTS = new InjectionToken<WritableSignal<readonly ToastHost[]>>('FD_UI_TOAST_HOSTS', {
    providedIn: 'root',
    factory: (): WritableSignal<readonly ToastHost[]> => signal<readonly ToastHost[]>([]),
});

@Component({
    selector: 'fd-ui-toast-host',
    imports: [FdUiToastItemComponent],
    templateUrl: './fd-ui-toast-host.html',
    styleUrl: './fd-ui-toast-host.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiToastHostComponent {
    private readonly toastService = inject(FdUiToastService);
    private readonly hosts = inject(TOAST_HOSTS);
    private readonly identity = { owner: this.toastService };

    public readonly closeLabel = input('Close notification');

    protected readonly viewports = computed<FdUiToastViewport[]>(() => {
        const stack = this.hosts().filter(host => host.owner === this.toastService);
        if (stack.at(-1) !== this.identity) {
            return [];
        }
        const grouped = new Map<string, FdUiToastViewport>();

        for (const entry of this.toastService.visibleToasts()) {
            const toast = entry.toast;
            const key = `${toast.verticalPosition}:${toast.horizontalPosition}`;
            const existing = grouped.get(key);

            if (existing !== undefined) {
                existing.toasts.push(entry);
                continue;
            }

            grouped.set(key, {
                key,
                horizontalPosition: toast.horizontalPosition,
                verticalPosition: toast.verticalPosition,
                toasts: [entry],
            });
        }

        return Array.from(grouped.values());
    });

    public constructor() {
        this.hosts.update(hosts => [...hosts, this.identity]);
        inject(DestroyRef).onDestroy(() => {
            this.hosts.update(hosts => hosts.filter(host => host !== this.identity));
        });
    }
}
