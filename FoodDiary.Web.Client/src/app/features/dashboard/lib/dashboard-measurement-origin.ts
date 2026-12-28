import { afterRenderEffect, DestroyRef, type ElementRef, inject, type Signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationStart, Router, Scroll } from '@angular/router';
import { filter, take } from 'rxjs';

import type { DashboardMeasurementKind } from './dashboard-measurement.facade';

/** RouterLink.info stays in memory for the immediate trip back from the measurement page. */
export class DashboardMeasurementOrigin {
    public top: number | undefined;

    public constructor(private readonly kind: DashboardMeasurementKind) {}

    public findCard(root: HTMLElement): HTMLElement | null {
        return root.querySelector(`[data-measurement-kind="${this.kind}"]`);
    }
}

export function trackMeasurementNavigation(root: Signal<ElementRef<HTMLElement>>, loaded: Signal<boolean>, saveDraft: () => void): void {
    const router = inject(Router);
    router.events.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(event => {
        if (event instanceof NavigationStart) {
            const origin = router.currentNavigation()?.extras.info;
            if (origin instanceof DashboardMeasurementOrigin) {
                origin.top = origin.findCard(root().nativeElement)?.getBoundingClientRect().top;
                saveDraft();
            }
        }
    });

    const navigation = router.currentNavigation();
    const origin = navigation?.previousNavigation?.extras.info;
    if (navigation?.trigger !== 'popstate' || !(origin instanceof DashboardMeasurementOrigin) || origin.top === undefined) {
        return;
    }

    // The shell resets its own scroll container on Scroll, sometimes after the cards first render.
    const top = origin.top;
    const scrolled = toSignal(
        router.events.pipe(
            filter(event => event instanceof Scroll && event.routerEvent.id === navigation.id),
            take(1),
        ),
    );
    const restore = afterRenderEffect(() => {
        if (scrolled() === undefined || !loaded()) {
            return;
        }
        const card = origin.findCard(root().nativeElement);
        const viewport = root().nativeElement.closest<HTMLElement>('.fd-root__viewport');
        if (card !== null && viewport !== null) {
            viewport.scrollTop += card.getBoundingClientRect().top - top;
        }
        restore.destroy();
    });
}
