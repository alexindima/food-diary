import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { FdUiLoaderComponent } from '../loader/fd-ui-loader';
import { FdUiCardComponent } from './fd-ui-card';
import { FdUiCardContentDirective, type FdUiCardLoading, fdUiCardLoading, FdUiCardSkeletonDirective } from './fd-ui-card-loading';

@Component({
    imports: [FdUiCardComponent, FdUiCardContentDirective, FdUiCardSkeletonDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <fd-ui-card [loading]="loading()">
            <header fdUiCardSlot="header">Water</header>
            <ng-template fdUiCardSkeleton>
                <span class="placeholder">{{ placeholder() }}</span>
            </ng-template>
            <ng-template fdUiCardContent>
                <p>{{ result() }}</p>
                <input aria-label="Note" />
                <button type="button" (click)="edit()">Edit</button>
            </ng-template>
            <footer fdUiCardSlot="footer">Daily intake</footer>
        </fd-ui-card>
    `,
})
class CardLoadingHostComponent {
    public readonly pending = signal(true);
    public readonly amount = signal<number | null | undefined>(undefined);
    public readonly loading = computed(() => fdUiCardLoading(this.pending(), this.amount() !== undefined));
    public readonly edit = vi.fn();
    public readonly readPlaceholder = vi.fn(() => 'Loading shape');
    public readonly placeholder = computed(this.readPlaceholder);
    public readonly readResult = vi.fn(() => {
        const amount = this.amount();
        if (amount === undefined) {
            return 'Request failed';
        }
        return amount === null ? 'No entries' : `${amount} ml`;
    });
    public readonly result = computed(this.readResult);
}

@Component({
    imports: [FdUiCardComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: '<fd-ui-card title="Today"><p>Breakfast</p></fd-ui-card>',
})
class PlainCardHostComponent {}

@Component({
    imports: [FdUiCardComponent, FdUiCardContentDirective, FdUiCardSkeletonDirective, FdUiLoaderComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (loading() !== 'idle') {
            <fd-ui-loader />
        }
        <fd-ui-card layout="frame" loadingFeedback="group" [loading]="loading()">
            <ng-template fdUiCardSkeleton>
                <span class="placeholder"></span>
            </ng-template>
            <ng-template fdUiCardContent>
                <p>{{ result() }}</p>
            </ng-template>
        </fd-ui-card>
    `,
})
class GroupedCardHostComponent {
    public readonly loading = signal<FdUiCardLoading>('initial');
    public readonly readResult = vi.fn(() => 'No entries');
    public readonly result = computed(this.readResult);
}

function renderCard(amount?: number | null): {
    fixture: ComponentFixture<CardLoadingHostComponent>;
    host: CardLoadingHostComponent;
    card: HTMLElement;
} {
    const fixture = TestBed.createComponent(CardLoadingHostComponent);
    const host = fixture.componentInstance;
    host.amount.set(amount);
    fixture.detectChanges();
    const card = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.fd-ui-card');
    if (card === null) {
        throw new Error('Missing card');
    }
    return { fixture, host, card };
}

describe('fdUiCardLoading', () => {
    it.each([
        [false, false, 'idle'],
        [false, true, 'idle'],
        [true, false, 'initial'],
        [true, true, 'refreshing'],
    ] as const)('maps pending=%s and current data=%s to %s', (pending, hasCurrentData, expected) => {
        expect(fdUiCardLoading(pending, hasCurrentData)).toBe(expected);
    });
});

describe('FdUiCardComponent loading', () => {
    it('keeps simple projected cards idle without any loading templates', () => {
        const fixture = TestBed.createComponent(PlainCardHostComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('header')?.textContent.trim()).toBe('Today');
        expect(host.querySelector('.fd-ui-card__content > p')?.textContent).toBe('Breakfast');
        expect(host.querySelector('[aria-busy="true"], [inert], fd-ui-loader')).toBeNull();
    });

    it('keeps a lazy frame busy while the group announces each request once', () => {
        const fixture = TestBed.createComponent(GroupedCardHostComponent);
        const host = fixture.componentInstance;
        const root = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();
        const frame = root.querySelector('.fd-ui-card--layout-frame');
        if (frame === null) {
            throw new Error('Missing card frame');
        }
        expect(frame.getAttribute('aria-busy')).toBe('true');
        expect(frame.querySelector('[inert][aria-hidden="true"] .placeholder')).not.toBeNull();
        expect(host.readResult).not.toHaveBeenCalled();
        expect(root.querySelectorAll('[role="status"]')).toHaveLength(1);
        expect(frame.closest('fd-ui-card')?.querySelector('fd-ui-loader')).toBeNull();

        host.loading.set('idle');
        fixture.detectChanges();
        const content = frame.querySelector('p');
        expect(content?.textContent).toBe('No entries');
        expect(frame.hasAttribute('aria-busy')).toBe(false);
        expect(root.querySelector('.placeholder, [inert], [role="status"]')).toBeNull();

        host.loading.set('refreshing');
        fixture.detectChanges();
        expect(frame.getAttribute('aria-busy')).toBe('true');
        expect(frame.querySelector('p')).toBe(content);
        expect(frame.querySelector('.placeholder, [inert]')).toBeNull();
        expect(root.querySelectorAll('[role="status"]')).toHaveLength(1);
        expect(root.querySelectorAll('fd-ui-loader')).toHaveLength(1);

        host.loading.set('idle');
        fixture.detectChanges();
        expect(frame.querySelector('p')).toBe(content);
        expect(root.querySelector('[aria-busy="true"], [role="status"], fd-ui-loader')).toBeNull();
    });

    it('renders only the inert skeleton until the first result and keeps the fixed slots mounted', () => {
        const { fixture, host, card } = renderCard();
        const header = card.querySelector('header');
        const footer = card.querySelector('footer');
        expect(header?.textContent).toBe('Water');
        expect(footer?.textContent).toBe('Daily intake');
        expect(card.getAttribute('aria-busy')).toBe('true');
        const status = (fixture.nativeElement as HTMLElement).querySelector('[role="status"]');
        expect(status).toBeInstanceOf(HTMLElement);
        expect(status?.closest('[aria-busy], [inert]')).toBeNull();
        expect(card.querySelector('[aria-hidden="true"][inert] .placeholder')?.textContent).toBe('Loading shape');
        expect(card.querySelector('input')).toBeNull();
        expect(host.readResult).not.toHaveBeenCalled();

        host.amount.set(0);
        host.pending.set(false);
        fixture.detectChanges();
        expect(card.querySelector('p')?.textContent).toBe('0 ml');
        expect((fixture.nativeElement as HTMLElement).querySelector('.placeholder, fd-ui-loader')).toBeNull();
        expect(card.querySelector('header')).toBe(header);
        expect(card.querySelector('footer')).toBe(footer);
        expect([null, 'false']).toContain(card.getAttribute('aria-busy'));
    });
});

describe('FdUiCardComponent refresh and retry', () => {
    it('keeps the draft, focus and independent controls usable across a refresh', () => {
        const { fixture, host, card } = renderCard(0);
        host.pending.set(false);
        fixture.detectChanges();
        const note = card.querySelector('input');
        const edit = card.querySelector('button');
        if (note === null || edit === null) {
            throw new Error('Missing note controls');
        }
        note.value = 'With breakfast';
        note.focus();
        host.pending.set(true);
        fixture.detectChanges();
        expect(card.querySelector('p')?.textContent).toBe('0 ml');
        expect(card.getAttribute('aria-busy')).toBe('true');
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-ui-loader')).toBeInstanceOf(HTMLElement);
        expect(note.closest('[inert], [aria-hidden="true"]')).toBeNull();
        expect(document.activeElement).toBe(note);
        edit.click();
        expect(host.edit).toHaveBeenCalledOnce();

        host.amount.set(1);
        host.pending.set(false);
        fixture.detectChanges();
        expect(card.querySelector('p')?.textContent).toBe('1 ml');
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-ui-loader')).toBeNull();
        expect(card.querySelector('input')).toBe(note);
        expect(note.value).toBe('With breakfast');
        expect(document.activeElement).toBe(note);
        expect(host.readPlaceholder).not.toHaveBeenCalled();
    });

    it('treats an empty result as current data and drops it when the selected day changes', () => {
        const { fixture, host, card } = renderCard(null);
        expect(card.querySelector('p')?.textContent).toBe('No entries');
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-ui-loader')).toBeInstanceOf(HTMLElement);
        expect(host.readPlaceholder).not.toHaveBeenCalled();
        host.amount.set(undefined);
        fixture.detectChanges();
        expect(card.querySelector('p, input, button')).toBeNull();
        expect(card.querySelector('.placeholder')?.textContent).toBe('Loading shape');
    });

    it('releases the skeleton on failure and allows a retry before any data arrives', () => {
        const { fixture, host, card } = renderCard();
        host.pending.set(false);
        fixture.detectChanges();
        expect(card.querySelector('p')?.textContent).toBe('Request failed');
        expect((fixture.nativeElement as HTMLElement).querySelector('.placeholder, fd-ui-loader')).toBeNull();
        expect([null, 'false']).toContain(card.getAttribute('aria-busy'));
        host.pending.set(true);
        fixture.detectChanges();
        expect(card.querySelector('p')).toBeNull();
        expect(card.querySelector('.placeholder')?.textContent).toBe('Loading shape');
    });
});
