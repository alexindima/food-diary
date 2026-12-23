import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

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

@Component({
    selector: 'fd-ui-toast-host',
    imports: [FdUiToastItemComponent],
    templateUrl: './fd-ui-toast-host.html',
    styleUrl: './fd-ui-toast-host.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiToastHostComponent {
    private readonly toastService = inject(FdUiToastService);

    public readonly closeLabel = input('Close notification');

    protected readonly viewports = computed<FdUiToastViewport[]>(() => {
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
}
