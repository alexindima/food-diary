import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { FdUiButtonComponent } from './button/fd-ui-button';
import { FdUiInputComponent } from './input/fd-ui-input';
import { FdUiStatusBadgeComponent } from './status-badge/fd-ui-status-badge';

type ThemeName = 'ocean' | 'leaf' | 'dark';
type UiStyleName = 'classic' | 'modern';

type ThemeHighlight = {
    label: string;
    token: string;
};

@Component({
    selector: 'fd-theme-docs',
    imports: [FdUiButtonComponent, FdUiInputComponent, FdUiStatusBadgeComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrl: './storybook-docs.scss',
    template: `
        <div class="docs fd-compact-cards">
            <header>
                <h1>{{ pageTitle() }}</h1>
                <p>{{ intro() }}</p>
            </header>

            @if (notes().length > 0) {
                <section>
                    <h2>How This Theme Feels</h2>
                    <ul>
                        @for (note of notes(); track note) {
                            <li>{{ note }}</li>
                        }
                    </ul>
                </section>
            }

            @if (highlights().length > 0) {
                <section>
                    <h2>Theme Highlights</h2>
                    <div class="highlights">
                        @for (highlight of highlights(); track highlight.label) {
                            <div class="panel fd-row fd-gap-card-item">
                                <div class="sample" [style.background]="highlight.token"></div>
                                <div class="fd-stack">
                                    <strong>{{ highlight.label }}</strong>
                                    <code>{{ highlight.token }}</code>
                                </div>
                            </div>
                        }
                    </div>
                </section>
            }

            <section class="accent">
                <div class="preview-header">
                    <div class="fd-stack fd-gap-card-item">
                        <fd-ui-status-badge>{{ badgeLabel() }}</fd-ui-status-badge>
                        <h2>{{ previewTitle() }}</h2>
                        <p>{{ previewDescription() }}</p>
                    </div>
                    <div class="panel fd-stack fd-gap-card-inline">
                        <span class="caption">Active Setup</span>
                        <strong>Theme: {{ theme() }}</strong>
                        <strong>UI Style: {{ uiStyle() }}</strong>
                    </div>
                </div>

                <div class="columns">
                    <div class="panel fd-stack fd-gap-card-section">
                        <h3>Page Surface</h3>
                        <div class="surface-palette" aria-hidden="true"></div>
                        <div class="fd-stack fd-gap-card-inline">
                            <strong>Dense information, clear hierarchy</strong>
                            <p>Good for app shells, analytics surfaces, settings pages, and daily-use flows.</p>
                        </div>
                    </div>

                    <div class="panel fd-stack fd-gap-card-section">
                        <h3>Component Preview</h3>
                        <fd-ui-button [fullWidth]="true">Primary action</fd-ui-button>
                        <fd-ui-input label="Input field" value="Preview value" [readonly]="true" />
                        <fd-ui-status-badge tone="success">Success / status surface</fd-ui-status-badge>
                    </div>
                </div>
            </section>
        </div>
    `,
})
class ThemeDocsComponent {
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);

    public readonly pageTitle = input('Themes');
    public readonly intro = input('Visual themes control the product mood. UI styles control component density and surface treatment.');
    public readonly badgeLabel = input('Theme preview');
    public readonly previewTitle = input('Theme sample');
    public readonly previewDescription = input('A quick preview of page shell, primary action, field chrome, and state surfaces.');
    public readonly theme = input<ThemeName>('ocean');
    public readonly uiStyle = input<UiStyleName>('classic');
    public readonly notes = input<string[]>([]);
    public readonly highlights = input<ThemeHighlight[]>([]);

    public constructor() {
        const root = this.document.documentElement;

        effect(() => {
            root.setAttribute('data-theme', this.theme());
            root.setAttribute('data-ui-style', this.uiStyle());
        });

        this.destroyRef.onDestroy(() => {
            root.setAttribute('data-theme', 'ocean');
            root.setAttribute('data-ui-style', 'classic');
        });
    }
}

const overviewHighlights: ThemeHighlight[] = [
    { label: 'Ocean primary', token: 'var(--fd-color-primary-500)' },
    { label: 'Raised surface', token: 'var(--fd-color-surface-raised)' },
    { label: 'Border', token: 'var(--fd-color-border-strong)' },
];

const oceanHighlights: ThemeHighlight[] = [
    { label: 'Primary', token: 'var(--fd-color-primary-500)' },
    { label: 'Secondary', token: 'var(--fd-color-secondary-500)' },
    { label: 'Info', token: 'var(--fd-color-info)' },
];

const leafHighlights: ThemeHighlight[] = [
    { label: 'Primary', token: 'var(--fd-color-primary-500)' },
    { label: 'Secondary', token: 'var(--fd-color-secondary-500)' },
    { label: 'Success', token: 'var(--fd-color-success)' },
];

const darkHighlights: ThemeHighlight[] = [
    { label: 'Primary', token: 'var(--fd-color-primary-500)' },
    { label: 'Surface', token: 'var(--fd-color-surface-raised)' },
    { label: 'Text', token: 'var(--fd-color-text)' },
];

const meta: Meta<ThemeDocsComponent> = {
    title: 'Foundation/Themes',
    component: ThemeDocsComponent,
    tags: ['autodocs'],
    parameters: {
        layout: 'fullscreen',
        docs: {
            description: {
                component:
                    'A region can keep its own palette without changing the document theme. Define its semantic color tokens and add fd-theme-scope on the same element so UI-kit aliases, including button colors, resolve within that region.',
            },
        },
        controls: {
            disable: true,
        },
    },
};

export default meta;
type Story = StoryObj<ThemeDocsComponent>;

export const Overview: Story = {
    args: {
        pageTitle: 'Themes Overview',
        intro: 'Food Diary currently ships with three application themes and two UI styles. Use the sub-pages in this section to inspect each theme in isolation.',
        theme: 'ocean',
        uiStyle: 'classic',
        badgeLabel: 'Foundation',
        previewTitle: 'Shared preview surface',
        previewDescription:
            'The preview below uses real design tokens from the active theme. Theme changes affect color mood and contrast; UI style changes affect radii and component feel.',
        notes: [
            'Ocean is the default general-purpose product theme.',
            'Leaf shifts the product toward wellness and softer green accents.',
            'Dark is the high-contrast nighttime theme with darker surfaces and lighter text.',
            'Classic and modern should preserve the same information architecture while changing the UI treatment.',
        ],
        highlights: overviewHighlights,
    },
};

export const Ocean: Story = {
    args: {
        pageTitle: 'Ocean Theme',
        intro: 'Default product theme with cool blue-violet accents and balanced contrast for daily-use flows.',
        theme: 'ocean',
        uiStyle: 'classic',
        badgeLabel: 'Light theme',
        previewTitle: 'Ocean',
        previewDescription: 'Best default choice for neutral product surfaces, dashboards, and app-wide consistency.',
        notes: [
            'Feels calm, structured, and product-neutral.',
            'Works well for data-heavy screens and broad default usage.',
            'Good baseline when you do not want the visual tone to overtake the content.',
        ],
        highlights: oceanHighlights,
    },
};

export const Leaf: Story = {
    args: {
        pageTitle: 'Leaf Theme',
        intro: 'Health-oriented theme with greener accents and a softer, more wellness-driven mood.',
        theme: 'leaf',
        uiStyle: 'classic',
        badgeLabel: 'Light theme',
        previewTitle: 'Leaf',
        previewDescription: 'Useful when the product should feel more natural, supportive, and habit-oriented.',
        notes: [
            'Feels warmer and more organic than Ocean.',
            'Good fit for wellness, fasting, nutrition, and coaching-oriented flows.',
            'Use when a greener accent system supports the content rather than distracting from it.',
        ],
        highlights: leafHighlights,
    },
};

export const Dark: Story = {
    args: {
        pageTitle: 'Dark Theme',
        intro: 'Dark mode theme with reduced surface brightness and higher emphasis on luminous accents.',
        theme: 'dark',
        uiStyle: 'classic',
        badgeLabel: 'Dark theme',
        previewTitle: 'Dark',
        previewDescription: 'Built for low-light usage while preserving readable contrast and visible action emphasis.',
        notes: [
            'Feels focused, contrast-driven, and more dramatic.',
            'Important to audit semantic colors and focus states carefully in this theme.',
            'Best when users spend longer sessions in the app or prefer darker surfaces.',
        ],
        highlights: darkHighlights,
    },
};

export const UiStyles: Story = {
    name: 'UI Styles',
    args: {
        pageTitle: 'UI Styles',
        intro: 'UI styles layer on top of themes. They do not redefine the product mood; they shift component treatment, density, and radii.',
        theme: 'ocean',
        uiStyle: 'modern',
        badgeLabel: 'Style preview',
        previewTitle: 'Modern style on Ocean',
        previewDescription: 'Switch this story between classic and modern in code when documenting style-specific updates.',
        notes: [
            'Classic should feel closer to the original product shell and spacing language.',
            'Modern should feel more current through surface treatment, radii, and component chrome.',
            'Keep behavior, accessibility, and information hierarchy stable across both styles.',
        ],
        highlights: [
            { label: 'Primary', token: 'var(--fd-color-primary-500)' },
            { label: 'Surface', token: 'var(--fd-color-surface-raised)' },
            { label: 'Muted text', token: 'var(--fd-color-text-muted)' },
        ],
    },
};
