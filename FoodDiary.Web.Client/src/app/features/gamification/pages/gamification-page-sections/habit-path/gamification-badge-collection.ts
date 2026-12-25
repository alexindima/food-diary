import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    Injector,
    input,
    signal,
    viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import type { BadgeCollection } from '../../../lib/gamification-badge-view';

@Component({
    selector: 'fd-gamification-badge-collection',
    imports: [TranslatePipe, UserDateTimePipe, FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent],
    templateUrl: './gamification-badge-collection.html',
    styleUrl: './gamification-badge-collection.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'close()' },
})
export class GamificationBadgeCollectionComponent {
    private readonly injector = inject(Injector);
    private readonly details = viewChild<ElementRef<HTMLElement>>('details');
    private readonly selected = signal<{ key: string; trigger: HTMLButtonElement } | null>(null);
    public readonly groups = input.required<BadgeCollection['groups']>();
    protected readonly locale = injectCurrentLanguage();
    protected readonly activeBadge = computed(() => {
        const selected = this.selected();
        if (selected === null) {
            return null;
        }
        return this.groups()
            .flatMap(group => group.badges)
            .find(badge => badge.key === selected.key);
    });

    protected toggle(key: string, trigger: HTMLButtonElement): void {
        if (this.selected()?.key === key) {
            this.close();
            return;
        }
        this.selected.set({ key, trigger });
        afterNextRender(
            () => {
                this.revealDetails();
            },
            { injector: this.injector },
        );
    }

    protected close(): void {
        this.selected()?.trigger.focus({ preventScroll: true });
        this.selected.set(null);
    }

    private revealDetails(): void {
        const details = this.details()?.nativeElement;
        if (details === undefined || typeof details.scrollIntoView !== 'function') {
            return;
        }
        const browserWindow: Partial<Window> | null = details.ownerDocument.defaultView;
        const reduced = browserWindow?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
        // The app scrollport ends above the bottom navigation. Nearest leaves fully visible rows in place.
        details.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced ? 'instant' : 'smooth' });
    }
}
