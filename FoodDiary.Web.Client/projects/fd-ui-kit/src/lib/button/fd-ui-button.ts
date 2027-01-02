import {
    afterRenderEffect,
    booleanAttribute,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    input,
    signal,
    viewChild,
} from '@angular/core';

import { FdUiIconComponent } from '../icon/fd-ui-icon';

// Build the token references once per palette. The browser still resolves theme and consumer
// overrides on the native button, including when the user switches themes.
function buttonPalette(name: string, keepText = false): Readonly<Record<string, string>> {
    const styles: Record<string, string> = {};
    for (const state of ['default', 'hover', 'active', 'disabled']) {
        const suffix = state === 'default' ? '' : `-${state}`;
        const token = (part: string): string => `var(--fd-button-${name}-${part}-${state})`;
        styles[`--btn-bg${suffix}`] = token('background');
        styles[`--btn-border${suffix}`] = token('border');
        if (state === 'default' || state === 'disabled') {
            styles[`--btn-fg${suffix}`] = token('text');
        } else if (keepText) {
            styles[`--btn-fg${suffix}`] = 'var(--btn-fg)';
        }
    }
    return styles;
}

const cardActions = {
    outline: { variant: 'primary', fill: 'outline', size: 'sm', appearance: 'compact-action' },
    tinted: { variant: 'primary', fill: 'outline', size: 'sm', appearance: 'compact-action' },
    primary: { variant: 'primary', fill: 'solid', size: 'sm', appearance: 'compact-action' },
    secondary: { variant: 'secondary', fill: 'outline', size: 'md', appearance: 'compact-action' },
} as const;

export type FdUiCardAction = keyof typeof cardActions;

const outline = buttonPalette('outline', true);
const ghost = buttonPalette('ghost', true);
const secondary = buttonPalette('secondary');
const dashed = Object.fromEntries(Object.entries(secondary).filter(([key]) => !['--btn-bg', '--btn-border', '--btn-fg'].includes(key)));

function capturePalette(recording: boolean): Readonly<Record<string, string>> {
    const tone = recording ? 'danger' : 'ai';
    return {
        '--btn-bg': `var(--fd-bg-${tone}-button-surface)`,
        '--btn-bg-hover': `var(--fd-bg-${tone}-button-surface-hover)`,
        '--btn-bg-active': `var(--fd-bg-${tone}-button-surface-active)`,
        '--btn-bg-disabled': 'var(--btn-bg)',
        '--btn-border': recording ? 'var(--fd-color-border-danger-button)' : 'transparent',
        '--btn-border-hover': `var(--fd-color-border-${tone}-button-hover)`,
        '--btn-border-active': `var(--fd-color-border-${tone}-button-active)`,
        '--btn-border-disabled': 'var(--btn-border)',
        '--btn-fg': recording ? 'var(--fd-color-danger)' : 'var(--fd-button-capture-color)',
        '--btn-fg-hover': recording ? 'var(--fd-color-red-600)' : 'var(--btn-fg)',
        '--btn-fg-active': 'var(--btn-fg-hover)',
        '--btn-fg-disabled': recording ? 'var(--btn-fg)' : 'var(--fd-color-ai-strong)',
    };
}
const capture = capturePalette(false);
const recording = capturePalette(true);
const info = buttonPalette('info');
const palettes = {
    primary: { solid: null, outline, text: ghost },
    secondary: { solid: secondary, outline: secondary, text: buttonPalette('secondary-text') },
    info: { solid: info, outline: info, text: buttonPalette('info-text') },
    danger: {
        solid: buttonPalette('danger', true),
        outline: buttonPalette('danger-outline', true),
        text: buttonPalette('danger-ghost', true),
    },
};

@Component({
    selector: 'fd-ui-button',
    imports: [FdUiIconComponent],
    templateUrl: './fd-ui-button.html',
    styleUrl: './fd-ui-button.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.fd-ui-button--card-wide]': 'wideAction()',
        '[attr.title]': 'effectiveDisabledReason()',
    },
})
export class FdUiButtonComponent {
    private readonly controlRef = viewChild.required<ElementRef<HTMLButtonElement>>('control');
    public readonly type = input<FdUiButtonType>('button');
    public readonly variant = input<FdUiButtonVariant>('primary');
    public readonly fill = input<FdUiButtonFill>('solid');
    public readonly appearance = input<FdUiButtonAppearance>('default');
    public readonly cardAction = input<FdUiCardAction>();
    public readonly contentFeedback = input(false, { transform: booleanAttribute });
    public readonly size = input<FdUiButtonSize>('md');
    public readonly icon = input<string | undefined>();
    public readonly iconSize = input<FdUiButtonIconSize>('md');
    public readonly disabled = input(false, { transform: booleanAttribute });
    public readonly loading = input(false, { transform: booleanAttribute });
    public readonly fullWidth = input(false, { transform: booleanAttribute });
    public readonly stretchContent = input(false, { transform: booleanAttribute });
    public readonly ariaLabel = input<string | undefined>();
    public readonly ariaPressed = input<boolean | null>(null);
    public readonly ariaExpanded = input<boolean | null>(null);
    public readonly ariaControls = input<string | null>(null);
    public readonly ariaCurrent = input<'page' | 'step' | 'location' | 'date' | 'time' | 'true' | null>(null);
    public readonly ariaBusy = input<boolean | null>(null);
    public readonly ariaDescribedBy = input<string | null>(null);
    public readonly ariaHasPopup = input<'menu' | 'listbox' | 'tree' | 'grid' | 'dialog' | null>(null);
    public readonly disabledReason = input<string | null>(null);
    private readonly menuExpanded = signal<boolean | null>(null);
    private readonly hintDescription = signal<string | null>(null);
    protected readonly wideAction = computed(
        () => this.fullWidth() && (this.cardAction() === 'primary' || this.cardAction() === 'secondary'),
    );
    private readonly presentation = computed(() => {
        const action = this.cardAction();
        return action !== undefined
            ? cardActions[action]
            : {
                  variant: this.variant(),
                  fill: this.fill(),
                  size: this.size(),
                  appearance: this.appearance(),
              };
    });
    private readonly useContentFeedback = computed(() => {
        const { appearance, variant } = this.presentation();
        return appearance === 'inline-action' || appearance === 'remove-icon' || (this.contentFeedback() && variant === 'secondary');
    });
    private readonly touchPressed = signal(false);
    protected readonly effectiveAriaDescribedBy = computed(() => {
        const tokens = [this.ariaDescribedBy(), this.hintDescription()].filter(Boolean).join(' ').split(/\s+/).filter(Boolean);
        const descriptions = Array.from(new Set(tokens)).join(' ');
        return descriptions.length > 0 ? descriptions : null;
    });
    protected readonly effectiveAriaExpanded = computed(() => this.menuExpanded() ?? this.ariaExpanded());
    protected readonly effectiveAriaHasPopup = computed(() => (this.menuExpanded() === null ? this.ariaHasPopup() : 'menu'));

    private readonly normalizedFill = computed<Exclude<FdUiButtonFill, 'ghost'>>(() => {
        const { variant, fill } = this.presentation();

        if (variant === 'ghost') {
            return 'text';
        }

        if (variant === 'outline') {
            return 'outline';
        }

        return fill === 'ghost' ? 'text' : fill;
    });

    protected readonly palette = computed(() => {
        const { variant, appearance } = this.presentation();
        if (appearance === 'ai-capture') {
            return this.ariaPressed() === true ? recording : capture;
        }
        if (appearance === 'dashed' && variant === 'secondary') {
            return dashed;
        }
        const palette = variant === 'ghost' ? ghost : variant === 'outline' ? outline : palettes[variant][this.normalizedFill()];
        if (palette === null || appearance !== 'filter-chip') {
            return palette;
        }

        // Filter chips own their enabled colors, but disabled colors still follow the variant.
        return Object.fromEntries(Object.entries(palette).filter(([key]) => key.endsWith('-disabled')));
    });

    protected readonly classes = computed(() =>
        [
            'fd-ui-button',
            `fd-ui-button--${this.presentation().variant}`,
            `fd-ui-button--${this.normalizedFill()}`,
            `fd-ui-button--appearance-${this.presentation().appearance}`,
            `fd-ui-button--size-${this.wideAction() ? 'md' : this.presentation().size}`,
            `fd-ui-button--icon-${this.iconSize()}`,
            this.cardAction() === 'tinted' ? 'fd-ui-button--card-tinted' : '',
            this.useContentFeedback() ? 'fd-ui-button--content-feedback' : '',
            this.touchPressed() ? 'fd-ui-button--touch-pressed' : '',
            this.loading() ? 'fd-ui-button--loading' : '',
            this.fullWidth() ? 'fd-ui-button--full-width' : '',
        ].filter((className): className is string => Boolean(className)),
    );
    protected readonly effectiveDisabledReason = computed(() => (this.disabled() ? this.disabledReason() : null));

    public constructor() {
        // Chrome may defer :active until the tap ends. Native scrolling cancels the pointer.
        afterRenderEffect(onCleanup => {
            if (!this.useContentFeedback() || this.disabled() || this.loading()) {
                return;
            }
            const control = this.nativeControl();
            const press = (event: PointerEvent): void => {
                if (event.pointerType === 'touch' && event.isPrimary) {
                    this.touchPressed.set(true);
                }
            };
            const release = (): void => {
                this.touchPressed.set(false);
            };
            control.addEventListener('pointerdown', press, { passive: true });
            control.addEventListener('pointerup', release);
            control.addEventListener('pointercancel', release);
            onCleanup(() => {
                control.removeEventListener('pointerdown', press);
                control.removeEventListener('pointerup', release);
                control.removeEventListener('pointercancel', release);
                release();
            });
        });
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- Public focus contract used by menu triggers, not a template internal.
    public focus(): void {
        this.nativeControl().focus();
    }

    /** Returns the rendered button for APIs that need an explicit focus target. */
    // eslint-disable-next-line local/prefer-protected-template-members -- Public focus target for dialog restoration.
    public nativeControl(): HTMLButtonElement {
        return this.controlRef().nativeElement;
    }

    /** Menu directives publish their state on the native, focusable control. */
    // eslint-disable-next-line local/prefer-protected-template-members -- Public accessibility contract used by menu triggers.
    public setMenuState(expanded: boolean | null): void {
        this.menuExpanded.set(expanded);
    }

    /** Keeps tooltip descriptions on the native control alongside consumer descriptions. */
    // eslint-disable-next-line local/prefer-protected-template-members -- Public accessibility contract used by hint directives.
    public setHintDescription(id: string | null): void {
        this.hintDescription.set(id);
    }
}

export type FdUiButtonType = 'button' | 'submit' | 'reset';
export type FdUiButtonVariant = 'primary' | 'secondary' | 'danger' | 'info' | 'ghost' | 'outline';
export type FdUiButtonFill = 'solid' | 'outline' | 'text' | 'ghost';
export type FdUiButtonAppearance =
    | 'default'
    | 'toolbar'
    | 'toggle-icon'
    | 'tinted'
    | 'action-row'
    | 'inline-action'
    | 'remove-icon'
    | 'thumbnail'
    | 'ai-capture'
    | 'compact-action'
    | 'card-action'
    | 'dashed'
    | 'plain-icon'
    | 'muted-icon'
    | 'brand-action'
    | 'ai-action'
    | 'chip'
    | 'filter-chip';
export type FdUiButtonSize = 'xs' | 'sm' | 'md' | 'lg';
export type FdUiButtonIconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
