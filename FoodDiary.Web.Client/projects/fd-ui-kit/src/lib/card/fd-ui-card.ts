import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, contentChild, input, TemplateRef } from '@angular/core';

import { FdUiLoaderComponent } from '../loader/fd-ui-loader';
import { FdUiCardActionsDirective } from './fd-ui-card-actions.directive';
import { FdUiCardHeaderDirective } from './fd-ui-card-header.directive';
import { FdUiCardContentDirective, type FdUiCardLoading, FdUiCardSkeletonDirective } from './fd-ui-card-loading';
import { type FdUiCardSurface, FdUiCardSurfaceDirective } from './fd-ui-card-surface.directive';
import { FdUiCardTitleDirective } from './fd-ui-card-title.directive';

export type FdUiCardAppearance = 'default' | 'product' | 'recipe' | 'info' | 'general' | 'entry';
export type FdUiCardTone = 'default' | 'editor' | 'editor-white' | 'editor-gradient' | 'profile';
export type FdUiCardDensity = 'default' | 'relaxed' | 'compact' | 'profile' | 'flush';
export type FdUiCardAccent = 'default' | 'primary' | 'success';
export type FdUiCardLayout = 'fill' | 'stack' | 'frame';
export type FdUiCardHeaderAlign = 'start' | 'center';

@Component({
    selector: 'fd-ui-card',
    imports: [NgTemplateOutlet, FdUiLoaderComponent, FdUiCardHeaderDirective, FdUiCardSurfaceDirective, FdUiCardTitleDirective],
    templateUrl: './fd-ui-card.html',
    styleUrl: './fd-ui-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.fd-ui-card--loadable]': 'content() !== undefined' },
})
export class FdUiCardComponent {
    public readonly title = input<string>();
    public readonly subtle = input(false);
    public readonly meta = input<string>();
    public readonly appearance = input<FdUiCardAppearance>('default');
    public readonly tone = input<FdUiCardTone>('default');
    public readonly surface = input<FdUiCardSurface>('default');
    public readonly layout = input<FdUiCardLayout>('fill');
    public readonly density = input<FdUiCardDensity>('default');
    public readonly accent = input<FdUiCardAccent>('default');
    public readonly headerAlign = input<FdUiCardHeaderAlign>('start');

    public readonly loading = input<FdUiCardLoading>('idle');

    /** Groups announce one shared request outside the individual cards. */
    public readonly loadingFeedback = input<'local' | 'group'>('local');

    protected readonly content = contentChild(FdUiCardContentDirective, { read: TemplateRef, descendants: false });
    private readonly skeleton = contentChild(FdUiCardSkeletonDirective, { read: TemplateRef, descendants: false });
    protected readonly initial = computed(() => this.loading() === 'initial');
    protected readonly busy = computed(() => this.loading() !== 'idle');
    // The same TemplateRef keeps the live view and its focus intact on refresh.
    protected readonly bodyTemplate = computed(() => (this.initial() ? this.skeleton() : this.content()) ?? null);

    public readonly headerActions = contentChild(FdUiCardActionsDirective);

    protected readonly cardClass = computed(() => {
        const classes = ['fd-ui-card'];
        if (this.layout() !== 'fill') {
            classes.push(`fd-ui-card--layout-${this.layout()}`);
        }
        if (this.subtle()) {
            classes.push('fd-ui-card--subtle');
        }
        classes.push(`fd-ui-card--appearance-${this.appearance()}`);
        classes.push(`fd-ui-card--tone-${this.tone()}`);
        classes.push(`fd-ui-card--density-${this.density()}`);
        classes.push(`fd-ui-card--accent-${this.accent()}`);
        classes.push(`fd-ui-card--header-align-${this.headerAlign()}`);
        return classes.join(' ');
    });
}
