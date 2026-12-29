import '@angular/compiler';

import { Overlay, OverlayContainer, OverlayRef } from '@angular/cdk/overlay';
import { DOCUMENT } from '@angular/common';
import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiHintDirective } from './fd-ui-hint.directive';

const HINT_SHOW_DELAY_MS = 500;
const HINT_HIDE_DELAY_MS = 300;
const ZERO_DELAY_MS = 0;

let overlayContainer: OverlayContainer | null = null;

@Component({
    imports: [FdUiHintDirective],
    template: `
        <button
            type="button"
            [fdUiHint]="hint"
            [fdUiHintToggleOnClick]="toggleOnClick"
            [fdUiHintContext]="hintContext"
            [fdUiHintDisabled]="disabled"
            [fdUiHintFocusShowDelay]="focusShowDelayMs"
            [fdUiHintHideDelay]="hideDelayMs"
            [fdUiHintHtml]="html"
            [fdUiHintPosition]="position"
            [fdUiHintShowDelay]="showDelayMs"
            [attr.aria-describedby]="describedBy"
        >
            Open dialog
        </button>
    `,
})
class TestHostComponent {
    public hint: string | null = 'Notifications';
    public toggleOnClick = false;
    public hintContext: Record<string, unknown> | null = null;
    public disabled = false;
    public focusShowDelayMs = ZERO_DELAY_MS;
    public hideDelayMs = ZERO_DELAY_MS;
    public html = false;
    public position: 'top' | 'bottom' | 'left' | 'right' = 'bottom';
    public showDelayMs = HINT_SHOW_DELAY_MS;
    public describedBy: string | null = null;
}

@Component({
    imports: [FdUiHintDirective],
    template: '<button type="button" fdUiHint="Notifications" aria-describedby="external-description">Open dialog</button>',
})
class StaticDescriptionHostComponent {}

@Component({
    imports: [FdUiHintDirective],
    template: `
        <button type="button" [fdUiHint]="details" [fdUiHintContext]="{ $implicit: 'Template hint', name: 'Alex' }">Open dialog</button>

        <ng-template #details let-message let-name="name">{{ message }} for {{ name }}</ng-template>
    `,
})
class TemplateHintHostComponent {}

@Component({
    imports: [FdUiHintDirective],
    template: '<span fdUiHint="Remove favorite"><button type="button">Star</button></span>',
})
class NestedFocusHostComponent {}

@Component({
    imports: [FdUiHintDirective, FdUiButtonComponent],
    template: '<fd-ui-button fdUiHint="Details" [ariaDescribedBy]="description()">Action</fd-ui-button>',
})
class ButtonHintHostComponent {
    public readonly description = signal('external-help');
}

@Component({
    imports: [FdUiHintDirective, FdUiButtonComponent],
    template: '<fd-ui-button icon="info_outline" ariaLabel="Chart help" fdUiHint="Details" fdUiHintAnchor="content" />',
})
class ContentAnchorHostComponent {}

@Component({
    imports: [FdUiHintDirective],
    template:
        '<button type="button" [fdUiHint]="hint()" [fdUiHintDisabled]="disabled()" [attr.aria-describedby]="description()">Details</button>',
})
class DynamicHintHostComponent {
    public readonly hint = signal('Notifications');
    public readonly disabled = signal(false);
    public readonly description = signal<string | null>(null);
}

@Component({
    imports: [FdUiHintDirective],
    providers: [{ provide: DOCUMENT, useFactory: (): Document => document.implementation.createHTMLDocument('Detached hint') }],
    template: '<button type="button" fdUiHint="Details" aria-describedby="existing-description">Action</button>',
})
class HintWithoutWindowHostComponent {}

type HintTestContext<TComponent> = {
    fixture: ComponentFixture<TComponent>;
    overlayRoot: HTMLElement;
    trigger: HTMLButtonElement;
};

function requireTrigger(host: HTMLElement): HTMLButtonElement {
    const trigger = host.querySelector<HTMLButtonElement>('button');
    if (trigger === null) {
        throw new Error('Expected hint trigger to exist.');
    }

    return trigger;
}

function queryTooltip(overlayRoot: HTMLElement): HTMLElement | null {
    return overlayRoot.querySelector<HTMLElement>('.fd-ui-hint');
}

function tooltipText(overlayRoot: HTMLElement): string {
    const tooltip = queryTooltip(overlayRoot);
    return tooltip === null ? '' : tooltip.textContent.trim();
}

function dispatchTriggerEvent(trigger: HTMLElement, event: Event): void {
    trigger.dispatchEvent(event);
}

function showWithMouse<TComponent>(context: HintTestContext<TComponent>, delay = HINT_SHOW_DELAY_MS): void {
    dispatchTriggerEvent(context.trigger, new PointerEvent('pointerenter', { pointerType: 'mouse', bubbles: true }));
    context.fixture.detectChanges();
    vi.advanceTimersByTime(delay);
    context.fixture.detectChanges();
}

async function createContextAsync<TComponent>(
    component: new () => TComponent,
    configure?: (component: TComponent) => void,
): Promise<HintTestContext<TComponent>> {
    await TestBed.configureTestingModule({
        imports: [component],
    }).compileComponents();

    overlayContainer = TestBed.inject(OverlayContainer);
    const fixture = TestBed.createComponent(component);
    configure?.(fixture.componentInstance);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    return {
        fixture,
        overlayRoot: overlayContainer.getContainerElement(),
        trigger: requireTrigger(host),
    };
}

describe('FdUiHintDirective', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        overlayContainer?.ngOnDestroy();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
    });

    registerDisplayTests();
    registerPositionTests();
    registerPositionFallbackTests();
    registerResizeTests();
    registerDescriptionTests();
    registerNestedFocusTests();
    registerContentTests();
    registerDismissTests();
    registerPointerTests();
    registerTimerTests();
});

type PositionContext<TComponent> = HintTestContext<TComponent> & {
    overlay: OverlayRef;
    hint: HTMLElement;
};

async function createPositionContextAsync(
    width: number,
    height: number,
    position: TestHostComponent['position'],
): Promise<PositionContext<TestHostComponent>> {
    const context = await createContextAsync(TestHostComponent, component => {
        component.position = position;
    });
    return showPositionContext(context, width, height);
}

function showPositionContext<TComponent>(context: HintTestContext<TComponent>, width: number, height: number): PositionContext<TComponent> {
    const viewport = context.trigger.ownerDocument.documentElement;
    vi.spyOn(viewport, 'clientWidth', 'get').mockReturnValue(width);
    vi.spyOn(viewport, 'clientHeight', 'get').mockReturnValue(height);
    const create = vi.spyOn(TestBed.inject(Overlay), 'create');
    showWithMouse(context);
    const overlay: unknown = create.mock.results[0]?.value;
    const hint = context.overlayRoot.querySelector<HTMLElement>('fd-ui-hint-overlay');
    if (hint === null || !(overlay instanceof OverlayRef)) {
        throw new Error('Expected a connected hint overlay.');
    }

    return { ...context, overlay, hint };
}

async function expectPositionAsync(overlay: OverlayRef, hint: HTMLElement, side: string, offset: string): Promise<void> {
    overlay.updatePosition();
    await vi.waitFor(() => {
        expect(hint.dataset['arrowSide']).toBe(side);
        expect(hint.style.getPropertyValue('--fd-hint-arrow-offset')).toBe(offset);
    });
}

function registerPositionTests(): void {
    const triggerSize = 40;
    const panelHeight = 80;
    it.each([
        { position: 'bottom', side: 'top', offset: '120px' },
        { position: 'top', side: 'bottom', offset: '120px' },
        { position: 'left', side: 'right', offset: '40px' },
        { position: 'right', side: 'left', offset: '40px' },
    ] as const)('places the arrow on the facing edge of a $position hint', async ({ position, side, offset }) => {
        const viewportWidth = 800;
        const viewportHeight = 600;
        const triggerLeft = 380;
        const triggerTop = 280;
        const panelLeft = 280;
        const panelTop = 260;
        const panelWidth = 240;
        const { trigger, overlay, hint } = await createPositionContextAsync(viewportWidth, viewportHeight, position);
        vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(triggerLeft, triggerTop, triggerSize, triggerSize));
        vi.spyOn(overlay.overlayElement, 'getBoundingClientRect').mockReturnValue(
            new DOMRect(panelLeft, panelTop, panelWidth, panelHeight),
        );
        await expectPositionAsync(overlay, hint, side, offset);
    });

    it('tracks a flipped hint as the trigger moves along the viewport edge', async () => {
        const viewportWidth = 320;
        const viewportHeight = 640;
        const triggerLeft = 260;
        const triggerTop = 584;
        const panelLeft = 32;
        const panelTop = 494;
        const panelWidth = 280;
        const { trigger, overlay, hint } = await createPositionContextAsync(viewportWidth, viewportHeight, 'bottom');
        const source = vi
            .spyOn(trigger, 'getBoundingClientRect')
            .mockReturnValue(new DOMRect(triggerLeft, triggerTop, triggerSize, triggerSize));
        vi.spyOn(overlay.overlayElement, 'getBoundingClientRect').mockReturnValue(
            new DOMRect(panelLeft, panelTop, panelWidth, panelHeight),
        );
        await expectPositionAsync(overlay, hint, 'bottom', '248px');

        source.mockReturnValue(new DOMRect(triggerLeft - triggerSize, triggerTop, triggerSize, triggerSize));
        await expectPositionAsync(overlay, hint, 'bottom', '208px');
    });

    it('anchors placement and the arrow to the visible icon while describing the native button', async () => {
        const viewportWidth = 320;
        const viewportHeight = 640;
        const buttonLeft = 88;
        const buttonTop = 504;
        const iconLeft = 96;
        const iconTop = 510;
        const iconSize = 16;
        const panelLeft = 24;
        const panelTop = 539;
        const panelWidth = 160;
        const context = await createContextAsync(ContentAnchorHostComponent);
        const host = context.trigger.closest('fd-ui-button');
        const content = context.trigger.querySelector<HTMLElement>('.fd-ui-button__content');
        if (host === null || content === null) {
            throw new Error('Expected a button with visible content.');
        }
        const buttonBounds = new DOMRect(buttonLeft, buttonTop, triggerSize, triggerSize);
        vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(buttonBounds);
        vi.spyOn(context.trigger, 'getBoundingClientRect').mockReturnValue(buttonBounds);
        vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(new DOMRect(iconLeft, iconTop, iconSize, iconSize));
        const { overlay, hint, trigger } = showPositionContext(context, viewportWidth, viewportHeight);
        vi.spyOn(overlay.overlayElement, 'getBoundingClientRect').mockReturnValue(
            new DOMRect(panelLeft, panelTop, panelWidth, panelHeight),
        );

        // Only the icon leaves room below. The full target would flip the hint and shift the arrow by 4px.
        await expectPositionAsync(overlay, hint, 'top', '80px');
        const tooltip = queryTooltip(hint);
        expect(tooltip?.id).toBeTruthy();
        expect(trigger.getAttribute('aria-describedby')).toBe(tooltip?.id);
    });
}

async function showBottomHintAsync<TComponent>(
    context: HintTestContext<TComponent>,
    anchor: Element = context.trigger,
): Promise<PositionContext<TComponent> & { anchorBounds: DOMRect }> {
    const viewportWidth = 800;
    const viewportHeight = 600;
    const anchorLeft = 100;
    const anchorTop = 120;
    const anchorSize = 40;
    const panelLeft = 50;
    const panelTop = 170;
    const panelWidth = 140;
    const panelHeight = 40;
    const anchorBounds = new DOMRect(anchorLeft, anchorTop, anchorSize, anchorSize);
    vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(anchorBounds);
    const position = showPositionContext(context, viewportWidth, viewportHeight);
    vi.spyOn(position.overlay.overlayElement, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(panelLeft, panelTop, panelWidth, panelHeight),
    );
    await expectPositionAsync(position.overlay, position.hint, 'top', '70px');
    return { ...position, anchorBounds };
}

function registerPositionFallbackTests(): void {
    it('positions and dismisses the hint without ResizeObserver support', async () => {
        vi.stubGlobal('ResizeObserver', undefined);
        const { trigger, overlayRoot } = await showBottomHintAsync(await createContextAsync(TestHostComponent));
        expect(tooltipText(overlayRoot)).toBe('Notifications');

        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(queryTooltip(overlayRoot)).toBeNull();
        expect(trigger.hasAttribute('aria-describedby')).toBe(false);
    });

    it('anchors to the button host if the content wrapper is unavailable', async () => {
        const context = await createContextAsync(ContentAnchorHostComponent);
        const host = context.trigger.closest('fd-ui-button');
        const content = context.trigger.querySelector('.fd-ui-button__content');
        if (host === null || content === null) {
            throw new Error('Expected a button with visible content.');
        }
        content.classList.remove('fd-ui-button__content');
        const { hint, trigger } = await showBottomHintAsync(context, host);
        expect(tooltipText(hint)).toBe('Details');
        expect(trigger.getAttribute('aria-describedby')).toBe(queryTooltip(hint)?.id);
    });

    it('keeps the hint accessible when the overlay belongs to a different window', async ({ onTestFinished }) => {
        const frame = document.createElement('iframe');
        document.body.append(frame);
        onTestFinished(() => {
            frame.remove();
        });
        const frameDocument = frame.contentDocument;
        if (frameDocument === null || frameDocument.defaultView === null) {
            throw new Error('Expected an iframe window for the hint trigger.');
        }
        TestBed.overrideComponent(TestHostComponent, { add: { providers: [{ provide: DOCUMENT, useValue: frameDocument }] } });
        const { trigger, fixture, overlayRoot } = await createContextAsync(TestHostComponent, component => {
            component.toggleOnClick = true;
        });
        trigger.click();
        fixture.detectChanges();

        const tooltip = queryTooltip(overlayRoot);
        expect(tooltip).toBeInstanceOf(HTMLElement);
        expect(tooltip).not.toBeInstanceOf(frameDocument.defaultView.HTMLElement);
        expect(tooltipText(overlayRoot)).toBe('Notifications');
        expect(trigger.getAttribute('aria-describedby')).toBe(tooltip?.id);
        trigger.click();
        expect(queryTooltip(overlayRoot)).toBeNull();
        expect(trigger.hasAttribute('aria-describedby')).toBe(false);
    });
}

function registerResizeTests(): void {
    it('repositions the arrow on resize and stops observing both elements after dismissal', async () => {
        const callbacks = new Map<Element, () => void>();
        class SizeObserver {
            private readonly targets = new Set<Element>();
            public constructor(private readonly resize: () => void) {}
            public observe(element: Element): void {
                this.targets.add(element);
                callbacks.set(element, this.resize);
            }
            public disconnect(): void {
                this.targets.forEach(element => callbacks.delete(element));
            }
        }
        vi.stubGlobal('ResizeObserver', SizeObserver);
        const { trigger, overlay, hint, anchorBounds } = await showBottomHintAsync(await createContextAsync(TestHostComponent));
        expect(callbacks.has(trigger)).toBe(true);
        expect(callbacks.has(overlay.overlayElement)).toBe(true);

        const expandedWidth = 80;
        anchorBounds.width = expandedWidth;
        callbacks.get(trigger)?.();
        await vi.waitFor(() => {
            expect(hint.style.getPropertyValue('--fd-hint-arrow-offset')).toBe('90px');
        });

        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(callbacks.has(trigger)).toBe(false);
        expect(callbacks.has(overlay.overlayElement)).toBe(false);
    });
}

function registerTimerTests(): void {
    describe('overlapping hint events', () => {
        it('shows and removes its accessible description immediately when the document has no timer window', async () => {
            const context = await createContextAsync(HintWithoutWindowHostComponent);
            const ownerDocument = context.fixture.debugElement.injector.get(DOCUMENT);
            expect(ownerDocument.defaultView).toBeNull();
            context.trigger.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
            context.fixture.detectChanges();

            const tooltip = queryTooltip(context.overlayRoot);
            expect(tooltipText(context.overlayRoot)).toBe('Details');
            expect(context.trigger.getAttribute('aria-describedby')).toBe(`existing-description ${tooltip?.id}`);

            context.trigger.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
            context.fixture.detectChanges();
            expect(queryTooltip(context.overlayRoot)).toBeNull();
            expect(context.trigger.getAttribute('aria-describedby')).toBe('existing-description');
        });

        it('does not delay display or dismissal when a matching event arrives again', async () => {
            const context = await createContextAsync(TestHostComponent, component => {
                component.hideDelayMs = HINT_HIDE_DELAY_MS;
            });
            const enter = (): void => {
                dispatchTriggerEvent(context.trigger, new PointerEvent('pointerenter', { pointerType: 'mouse' }));
            };
            const leave = (): void => {
                dispatchTriggerEvent(context.trigger, new PointerEvent('pointerleave', { pointerType: 'mouse' }));
            };

            enter();
            vi.advanceTimersByTime(HINT_SHOW_DELAY_MS / 2);
            enter();
            vi.advanceTimersByTime(HINT_SHOW_DELAY_MS / 2);
            context.fixture.detectChanges();
            const initialTooltip = queryTooltip(context.overlayRoot);
            expect(initialTooltip).not.toBeNull();

            enter();
            vi.advanceTimersByTime(HINT_SHOW_DELAY_MS);
            context.fixture.detectChanges();
            expect(queryTooltip(context.overlayRoot)).toBe(initialTooltip);

            leave();
            vi.advanceTimersByTime(HINT_HIDE_DELAY_MS / 2);
            leave();
            vi.advanceTimersByTime(HINT_HIDE_DELAY_MS / 2);
            context.fixture.detectChanges();
            expect(queryTooltip(context.overlayRoot)).toBeNull();
        });

        it.each([
            { hint: null, disabled: false },
            { hint: '  ', disabled: false },
            { hint: 'Notifications', disabled: true },
        ])('keeps a missing or disabled hint out of the overlay after clicking', async ({ hint, disabled }) => {
            const { fixture, overlayRoot, trigger } = await createContextAsync(TestHostComponent, component => {
                component.hint = hint;
                component.disabled = disabled;
                component.toggleOnClick = true;
            });
            trigger.click();
            fixture.detectChanges();
            expect(queryTooltip(overlayRoot)).toBeNull();
            expect(trigger.getAttribute('aria-describedby')).toBeNull();
        });
    });
}

function registerDescriptionTests(): void {
    describe('descriptions', () => {
        it('describes the native UI-kit button and preserves reactive consumer descriptions', async () => {
            const context = await createContextAsync(ButtonHintHostComponent);
            const host = context.trigger.closest('fd-ui-button');
            host?.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
            vi.advanceTimersByTime(HINT_SHOW_DELAY_MS);
            context.fixture.detectChanges();
            const tooltipId = queryTooltip(context.overlayRoot)?.id;
            expect(tooltipId).toBeTruthy();
            expect(context.trigger.getAttribute('aria-describedby')).toBe(`external-help ${tooltipId}`);
            context.fixture.componentInstance.description.set('new-help');
            context.fixture.detectChanges();
            expect(context.trigger.getAttribute('aria-describedby')).toBe(`new-help ${tooltipId}`);
            host?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            context.fixture.detectChanges();
            expect(context.trigger.getAttribute('aria-describedby')).toBe('new-help');
        });

        it('preserves bound native descriptions through show and hide', async () => {
            const context = await createContextAsync(DynamicHintHostComponent, component => {
                component.description.set('bound-help');
            });
            showWithMouse(context);
            expect(context.trigger.getAttribute('aria-describedby')).toContain('bound-help');
            context.fixture.componentInstance.description.set('updated-help');
            context.fixture.detectChanges();
            expect(context.trigger.getAttribute('aria-describedby')).toContain('updated-help');
            expect(context.trigger.getAttribute('aria-describedby')).toContain('fd-ui-hint-');
            dispatchTriggerEvent(context.trigger, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            context.fixture.detectChanges();
            expect(context.trigger.getAttribute('aria-describedby')).toBe('updated-help');
        });
    });
}

function registerDisplayTests(): void {
    describe('display', () => {
        it('shows tooltip text after the configured delay', async () => {
            const context = await createContextAsync(TestHostComponent);
            overlayContainer = TestBed.inject(OverlayContainer);

            showWithMouse(context);

            expect(tooltipText(context.overlayRoot)).toBe('Notifications');
            expect(context.overlayRoot.querySelector<HTMLElement>('.fd-ui-hint-panel')?.style.pointerEvents).toBe('none');
            expect(context.trigger.getAttribute('aria-describedby')).toContain('fd-ui-hint-');
        });

        it('preserves existing described-by tokens while visible and restores them after hide', async () => {
            const context = await createContextAsync(StaticDescriptionHostComponent);

            showWithMouse(context);

            expect(context.trigger.getAttribute('aria-describedby')).toContain('external-description');
            expect(context.trigger.getAttribute('aria-describedby')).toContain('fd-ui-hint-');

            dispatchTriggerEvent(context.trigger, new PointerEvent('pointerleave', { pointerType: 'mouse', bubbles: true }));
            context.fixture.detectChanges();
            vi.advanceTimersByTime(ZERO_DELAY_MS);
            context.fixture.detectChanges();

            expect(context.trigger.getAttribute('aria-describedby')).toBe('external-description');
        });

        it('does not show empty hints', async () => {
            const context = await createContextAsync(TestHostComponent, component => {
                component.hint = ' ';
            });

            showWithMouse(context);

            expect(queryTooltip(context.overlayRoot)).toBeNull();
        });

        it('does not show disabled hints', async () => {
            const context = await createContextAsync(TestHostComponent, component => {
                component.disabled = true;
            });

            showWithMouse(context);

            expect(queryTooltip(context.overlayRoot)).toBeNull();
        });

        it('shows on focus only for focus-visible hosts', async () => {
            const context = await createContextAsync(TestHostComponent);
            overlayContainer = TestBed.inject(OverlayContainer);
            const matchesSpy = vi.spyOn(context.trigger, 'matches');

            matchesSpy.mockReturnValue(false);
            dispatchTriggerEvent(context.trigger, new FocusEvent('focusin', { bubbles: true }));
            context.fixture.detectChanges();
            expect(queryTooltip(context.overlayRoot)).toBeNull();

            matchesSpy.mockReturnValue(true);
            dispatchTriggerEvent(context.trigger, new FocusEvent('focusin', { bubbles: true }));
            context.fixture.detectChanges();
            vi.advanceTimersByTime(ZERO_DELAY_MS);
            context.fixture.detectChanges();

            expect(tooltipText(context.overlayRoot)).toBe('Notifications');
        });
    });
}

function registerContentTests(): void {
    describe('content', () => {
        it('updates visible content and removes the hint when disabled or emptied', async () => {
            const context = await createContextAsync(DynamicHintHostComponent);
            showWithMouse(context);
            context.fixture.componentInstance.hint.set('Updated details');
            context.fixture.detectChanges();
            TestBed.tick();
            expect(tooltipText(context.overlayRoot)).toBe('Updated details');
            context.fixture.componentInstance.disabled.set(true);
            context.fixture.detectChanges();
            expect(queryTooltip(context.overlayRoot)).toBeNull();
            expect(context.trigger.getAttribute('aria-describedby')).toBeNull();
            context.fixture.componentInstance.disabled.set(false);
            context.fixture.detectChanges();
            showWithMouse(context);
            context.fixture.componentInstance.hint.set('');
            context.fixture.detectChanges();
            expect(queryTooltip(context.overlayRoot)).toBeNull();
        });

        it('cancels pending display when disabled before the delay elapses', async () => {
            const context = await createContextAsync(DynamicHintHostComponent);
            dispatchTriggerEvent(context.trigger, new PointerEvent('pointerenter', { pointerType: 'mouse' }));
            context.fixture.componentInstance.disabled.set(true);
            context.fixture.detectChanges();
            context.fixture.componentInstance.disabled.set(false);
            context.fixture.detectChanges();
            vi.advanceTimersByTime(HINT_SHOW_DELAY_MS);
            context.fixture.detectChanges();
            expect(queryTooltip(context.overlayRoot)).toBeNull();
        });
        it('renders safe html content when html mode is enabled', async () => {
            const context = await createContextAsync(TestHostComponent, component => {
                component.hint = '<strong>Important</strong>';
                component.html = true;
            });

            showWithMouse(context);

            expect(context.overlayRoot.querySelector('strong')?.textContent).toBe('Important');
        });

        it('sanitizes unsafe html content when html mode is enabled', async () => {
            const context = await createContextAsync(TestHostComponent, component => {
                component.hint = '<strong>Important</strong><img src="x" onerror="alert(1)"><script>alert(2)</script>';
                component.html = true;
            });

            showWithMouse(context);

            expect(context.overlayRoot.querySelector('strong')?.textContent).toBe('Important');
            expect(context.overlayRoot.querySelector('img')?.hasAttribute('onerror')).toBe(false);
            expect(context.overlayRoot.querySelector('script')).toBeNull();
        });

        it('renders template content with context', async () => {
            const context = await createContextAsync(TemplateHintHostComponent);
            overlayContainer = TestBed.inject(OverlayContainer);

            showWithMouse(context);

            expect(tooltipText(context.overlayRoot)).toBe('Template hint for Alex');
        });
    });
}

function registerPointerTests(): void {
    it('keeps a tap hint visible through touch departure and compatibility mouse events until an outside click', async () => {
        const context = await createContextAsync(TestHostComponent, component => {
            component.toggleOnClick = true;
        });
        context.trigger.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'touch' }));
        vi.advanceTimersByTime(HINT_SHOW_DELAY_MS);
        expect(queryTooltip(context.overlayRoot)).toBeNull();

        context.trigger.click();
        context.trigger.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'touch' }));
        context.trigger.dispatchEvent(new MouseEvent('mouseleave'));
        vi.advanceTimersByTime(HINT_HIDE_DELAY_MS);
        context.fixture.detectChanges();
        expect(tooltipText(context.overlayRoot)).toBe('Notifications');

        context.trigger.ownerDocument.body.click();
        expect(queryTooltip(context.overlayRoot)).toBeNull();
    });

    it('dismisses a hover hint with Escape even when the trigger has no focus', async () => {
        const context = await createContextAsync(TestHostComponent);
        showWithMouse(context);
        const body = context.trigger.ownerDocument.body;
        body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        expect(tooltipText(context.overlayRoot)).toBe('Notifications');
        body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(queryTooltip(context.overlayRoot)).toBeNull();
    });
}

function registerDismissTests(): void {
    describe('dismiss', () => {
        it('keeps a keyboard preview open on first activation and consumes Escape only while open', async () => {
            const { fixture, overlayRoot, trigger } = await createContextAsync(TestHostComponent, component => {
                component.toggleOnClick = true;
            });
            vi.spyOn(trigger, 'matches').mockReturnValue(true);
            trigger.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
            vi.advanceTimersByTime(ZERO_DELAY_MS);
            fixture.detectChanges();
            expect(tooltipText(overlayRoot)).toBe('Notifications');
            trigger.click();
            expect(tooltipText(overlayRoot)).toBe('Notifications');

            const parentHandler = vi.fn();
            trigger.parentElement?.addEventListener('keydown', parentHandler);
            trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            expect(queryTooltip(overlayRoot)).toBeNull();
            expect(parentHandler).not.toHaveBeenCalled();
            trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            expect(parentHandler).toHaveBeenCalledOnce();
        });

        it('opens on tap when opted in and closes on a second tap', async () => {
            const context = await createContextAsync(TestHostComponent, component => {
                component.toggleOnClick = true;
            });
            overlayContainer = TestBed.inject(OverlayContainer);
            context.trigger.click();
            context.fixture.detectChanges();
            expect(tooltipText(context.overlayRoot)).toBe('Notifications');
            context.trigger.click();
            context.fixture.detectChanges();
            expect(queryTooltip(context.overlayRoot)).toBeNull();
        });

        it('cancels a pending tooltip show when the trigger is clicked', async () => {
            const context = await createContextAsync(TestHostComponent);
            overlayContainer = TestBed.inject(OverlayContainer);

            dispatchTriggerEvent(context.trigger, new PointerEvent('pointerenter', { pointerType: 'mouse', bubbles: true }));
            context.fixture.detectChanges();

            dispatchTriggerEvent(context.trigger, new MouseEvent('click', { bubbles: true }));
            context.fixture.detectChanges();

            vi.advanceTimersByTime(HINT_SHOW_DELAY_MS);
            context.fixture.detectChanges();

            expect(queryTooltip(context.overlayRoot)).toBeNull();
        });

        it('hides visible tooltip on escape and focusout after configured delay', async () => {
            const context = await createContextAsync(TestHostComponent, component => {
                component.hideDelayMs = HINT_HIDE_DELAY_MS;
            });

            showWithMouse(context);
            dispatchTriggerEvent(context.trigger, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            context.fixture.detectChanges();
            expect(queryTooltip(context.overlayRoot)).toBeNull();

            showWithMouse(context);
            dispatchTriggerEvent(context.trigger, new FocusEvent('focusout', { bubbles: true }));
            context.fixture.detectChanges();
            expect(queryTooltip(context.overlayRoot)).not.toBeNull();

            vi.advanceTimersByTime(HINT_HIDE_DELAY_MS);
            context.fixture.detectChanges();
            expect(queryTooltip(context.overlayRoot)).toBeNull();
        });

        it('cleans aria state and overlay on destroy', async () => {
            const context = await createContextAsync(TestHostComponent);
            overlayContainer = TestBed.inject(OverlayContainer);

            showWithMouse(context);
            expect(queryTooltip(context.overlayRoot)).not.toBeNull();

            context.fixture.destroy();

            expect(context.trigger.getAttribute('aria-describedby')).toBeNull();
            expect(queryTooltip(context.overlayRoot)).toBeNull();
        });
    });
}

function registerNestedFocusTests(): void {
    it('shows a hint for a keyboard-focused control inside a component host but not mouse focus', async () => {
        const context = await createContextAsync(NestedFocusHostComponent);
        const matches = vi.spyOn(context.trigger, 'matches').mockReturnValue(false);
        context.trigger.focus();
        context.fixture.detectChanges();
        vi.advanceTimersByTime(ZERO_DELAY_MS);
        expect(queryTooltip(context.overlayRoot)).toBeNull();
        matches.mockReturnValue(true);
        dispatchTriggerEvent(context.trigger, new FocusEvent('focusin', { bubbles: true }));
        context.fixture.detectChanges();
        vi.advanceTimersByTime(ZERO_DELAY_MS);
        context.fixture.detectChanges();
        expect(tooltipText(context.overlayRoot)).toBe('Remove favorite');
        context.trigger.blur();
        vi.advanceTimersByTime(ZERO_DELAY_MS);
        context.fixture.detectChanges();
        expect(queryTooltip(context.overlayRoot)).toBeNull();
    });
}
