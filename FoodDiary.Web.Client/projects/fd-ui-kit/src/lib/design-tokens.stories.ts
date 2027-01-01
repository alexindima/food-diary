import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { DESIGN_TOKEN_CSS_VARIABLES } from './design-tokens';

type TokenSwatch = { name: string; value: string };
type TokenTableRow = { name: string; value: string };

@Component({
    selector: 'fd-design-tokens-docs',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div
            style="
                height: 100vh;
                overflow: auto;
                box-sizing: border-box;
                padding: var(--fd-space-xl) var(--fd-space-xl) calc(var(--fd-space-xl) * 2);
                font-family: var(--fd-font-family-base);
                color: var(--fd-color-text);
                background: var(--fd-bg-page);
            "
        >
            <div style="max-width: 1080px;">
                <h1 style="margin: 0 0 var(--fd-space-md); font-size: var(--fd-text-metric-lg-size);">{{ pageTitle() }}</h1>
                <p
                    style="
                        margin: 0 0 var(--fd-space-lg);
                        color: var(--fd-color-text-muted);
                        font-size: var(--fd-text-body-sm-size);
                        line-height: var(--fd-text-body-sm-line-height);
                    "
                >
                    {{ intro() }}
                </p>

                @if (swatchGroups().length > 0) {
                    @for (group of swatchGroups(); track group.title) {
                        <section
                            style="
                                margin-bottom: var(--fd-space-lg);
                                padding: var(--fd-space-lg);
                                border: var(--fd-border-default);
                                border-radius: var(--fd-radius-card);
                                background: var(--fd-bg-surface);
                            "
                        >
                            <h2 style="margin: 0 0 var(--fd-space-xs); font-size: var(--fd-text-section-title-size);">{{ group.title }}</h2>
                            @if (group.description) {
                                <p
                                    style="
                                        margin: 0 0 var(--fd-space-md);
                                        color: var(--fd-color-text-muted);
                                        line-height: var(--fd-text-body-line-height);
                                    "
                                >
                                    {{ group.description }}
                                </p>
                            }
                            <div style="display: flex; gap: var(--fd-space-xs); flex-wrap: wrap;">
                                @for (swatch of group.items; track swatch.name) {
                                    <div style="text-align: center; min-width: 72px;">
                                        <div
                                            [style.background]="swatch.value"
                                            style="height: 56px; border-radius: var(--fd-radius-lg); border: var(--fd-border-default);"
                                        ></div>
                                        <div
                                            style="
                                                font-size: var(--fd-text-helper-size);
                                                margin-top: var(--fd-space-xxs);
                                                color: var(--fd-color-text-muted);
                                            "
                                        >
                                            {{ swatch.name }}
                                        </div>
                                    </div>
                                }
                            </div>
                        </section>
                    }
                }

                @if (tableRows().length > 0) {
                    <section
                        style="
                            margin-bottom: var(--fd-space-lg);
                            padding: var(--fd-space-lg);
                            border: var(--fd-border-default);
                            border-radius: var(--fd-radius-card);
                            background: var(--fd-bg-surface);
                        "
                    >
                        <h2 style="margin: 0 0 var(--fd-space-xs); font-size: var(--fd-text-section-title-size);">{{ tableTitle() }}</h2>
                        @if (tableDescription()) {
                            <p
                                style="
                                    margin: 0 0 var(--fd-space-md);
                                    color: var(--fd-color-text-muted);
                                    line-height: var(--fd-text-body-line-height);
                                "
                            >
                                {{ tableDescription() }}
                            </p>
                        }
                        <table style="border-collapse: collapse; width: 100%;">
                            <thead>
                                <tr>
                                    <th
                                        style="
                                            text-align: left;
                                            padding: var(--fd-space-xs) var(--fd-space-xs);
                                            border-bottom: var(--fd-border-strong);
                                        "
                                    >
                                        Token
                                    </th>
                                    <th
                                        style="
                                            text-align: left;
                                            padding: var(--fd-space-xs) var(--fd-space-xs);
                                            border-bottom: var(--fd-border-strong);
                                        "
                                    >
                                        Value
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                @for (row of tableRows(); track row.name) {
                                    <tr>
                                        <td
                                            style="
                                                padding: var(--fd-space-xs) var(--fd-space-xs);
                                                border-bottom: var(--fd-border-muted);
                                                font-family: var(--fd-font-family-monospace);
                                                font-size: var(--fd-text-caption-size);
                                            "
                                        >
                                            {{ row.name }}
                                        </td>
                                        <td
                                            style="
                                                padding: var(--fd-space-xs) var(--fd-space-xs);
                                                border-bottom: var(--fd-border-muted);
                                            "
                                        >
                                            {{ row.value }}
                                        </td>
                                    </tr>
                                }
                            </tbody>
                        </table>
                    </section>
                }
            </div>
        </div>
    `,
})
class DesignTokensDocsComponent {
    public readonly pageTitle = input('Design Tokens');
    public readonly intro = input('Reference pages for palette, semantic colors, chart colors, and layout tokens.');
    public readonly swatchGroups = input<Array<{ title: string; description: string | null; items: TokenSwatch[] }>>([]);
    public readonly tableTitle = input('Layout Tokens');
    public readonly tableDescription = input<string | null>(null);
    public readonly tableRows = input<TokenTableRow[]>([]);
}

const toSwatches = (tokens: Readonly<Record<string, string>>): TokenSwatch[] =>
    Object.entries(tokens).map(([name, variable]) => ({ name, value: `var(${variable})` }));

const primaryShades = toSwatches(DESIGN_TOKEN_CSS_VARIABLES.color.primary);
const secondaryShades = toSwatches(DESIGN_TOKEN_CSS_VARIABLES.color.secondary);
const grayShades = toSwatches(DESIGN_TOKEN_CSS_VARIABLES.color.gray);
const semanticColors = toSwatches(DESIGN_TOKEN_CSS_VARIABLES.color.semantic);
const chartColors = toSwatches(DESIGN_TOKEN_CSS_VARIABLES.color.chart);

const OVERVIEW_SHADE_COUNT = 5;

const layoutTokens: TokenTableRow[] = [
    { name: 'page.background', value: `var(${DESIGN_TOKEN_CSS_VARIABLES.layout.page.background})` },
    { name: 'page.horizontalPadding', value: `var(${DESIGN_TOKEN_CSS_VARIABLES.layout.page.horizontalPadding})` },
    { name: 'page.verticalPadding', value: `var(${DESIGN_TOKEN_CSS_VARIABLES.layout.page.verticalPadding})` },
    { name: 'page.contentMaxWidth', value: `var(${DESIGN_TOKEN_CSS_VARIABLES.layout.page.contentMaxWidth})` },
    { name: 'page.sectionSpacing', value: `var(${DESIGN_TOKEN_CSS_VARIABLES.layout.page.sectionSpacing})` },
    { name: 'phone.card.insetX', value: 'var(--fd-space-card-inset-x)' },
    { name: 'phone.card.insetY', value: 'var(--fd-space-card-inset-y)' },
    { name: 'phone.card.actionTop', value: 'var(--fd-space-card-action-top)' },
    { name: 'phone.card.headingGap', value: 'var(--fd-space-card-heading-gap)' },
    { name: 'marker.small (4px)', value: 'var(--fd-size-marker-sm)' },
    { name: 'marker.medium (8px)', value: 'var(--fd-size-marker-md)' },
    { name: 'marker.large (12px)', value: 'var(--fd-size-marker-lg)' },
    { name: 'calendar.predictionHatch', value: 'var(--fd-bg-calendar-hatch)' },
    { name: 'page.cardGap', value: 'var(--fd-space-page-card-gap)' },
    { name: 'page.headerGap', value: 'var(--fd-page-header-gap)' },
    { name: 'header.height', value: `var(${DESIGN_TOKEN_CSS_VARIABLES.layout.header.height})` },
    { name: 'header.background', value: `var(${DESIGN_TOKEN_CSS_VARIABLES.layout.header.background})` },
    { name: 'header.textColor', value: `var(${DESIGN_TOKEN_CSS_VARIABLES.layout.header.textColor})` },
];

const meta: Meta<DesignTokensDocsComponent> = {
    title: 'Foundation/Design Tokens',
    component: DesignTokensDocsComponent,
    tags: ['autodocs'],
    parameters: {
        layout: 'fullscreen',
        controls: {
            disable: true,
        },
    },
};

export default meta;
type Story = StoryObj<DesignTokensDocsComponent>;

export const Overview: Story = {
    args: {
        pageTitle: 'Design Tokens Overview',
        intro: 'High-level reference for the shared palette and layout primitives. Use the sub-pages in this section for focused browsing.',
        swatchGroups: [
            {
                title: 'Core Palette',
                description: 'Primary, secondary, and gray ramps used across product surfaces, text, and emphasis.',
                items: [
                    ...primaryShades.slice(0, OVERVIEW_SHADE_COUNT),
                    ...secondaryShades.slice(0, OVERVIEW_SHADE_COUNT),
                    ...grayShades.slice(0, OVERVIEW_SHADE_COUNT),
                ],
            },
            {
                title: 'Semantic Colors',
                description: 'Status and meaning-driven colors.',
                items: semanticColors,
            },
            {
                title: 'Chart Colors',
                description: 'Default data visualization colors.',
                items: chartColors,
            },
        ],
        tableTitle: 'Layout Tokens',
        tableDescription: 'Spacing and shell tokens used across pages.',
        tableRows: layoutTokens,
    },
};

export const Colors: Story = {
    args: {
        pageTitle: 'Core Colors',
        intro: 'Primary, secondary, and neutral ramps used in the main interface.',
        swatchGroups: [
            { title: 'Primary', description: null, items: primaryShades },
            { title: 'Secondary', description: null, items: secondaryShades },
            { title: 'Gray', description: null, items: grayShades },
        ],
        tableRows: [],
    },
};

export const Semantic: Story = {
    args: {
        pageTitle: 'Semantic Colors',
        intro: 'Meaning-driven colors for success, warning, danger, and info states.',
        swatchGroups: [
            {
                title: 'Semantic',
                description: 'Use these for state communication, not for arbitrary decoration.',
                items: semanticColors,
            },
        ],
        tableRows: [],
    },
};

export const Charts: Story = {
    args: {
        pageTitle: 'Chart Colors',
        intro: 'Default palette for nutrition and analytics visualizations.',
        swatchGroups: [
            {
                title: 'Charts',
                description: 'Keep chart color meaning stable across related visualizations.',
                items: chartColors,
            },
        ],
        tableRows: [],
    },
};

export const Layout: Story = {
    args: {
        pageTitle: 'Layout Tokens',
        intro: 'Shared page shell and spacing tokens used by the client layout system.',
        swatchGroups: [],
        tableTitle: 'Layout Tokens',
        tableDescription:
            'Use fd-compact-cards on the page container for phone spacing below 768px. Action headings reserve a full touch row.',
        tableRows: layoutTokens,
    },
};

export const SurfaceMaterials: Story = {
    args: {
        pageTitle: 'Surface Materials',
        intro: 'Use data-surface-style="normal", "matte" or "glass" on html, independently of data-theme and data-ui-style. Matte changes shared card and panel colors, flattens decorative surfaces and softens shadows. Glass keeps content opaque and blurs floating dialogs, menus, navigation and mobile headers. Glass falls back to opaque surfaces when transparency is reduced or backdrop filtering is unavailable. The preference is saved in the user profile.',
        swatchGroups: [],
        tableTitle: 'Surface Tokens',
        tableDescription: 'Do not change spacing or radii when applying a material. Keep blur on major layers rather than nested cards.',
        tableRows: [
            { name: 'Backdrop filter', value: 'var(--fd-surface-backdrop-filter)' },
            { name: 'Inner highlight', value: 'var(--fd-surface-highlight)' },
            { name: 'Dialog background', value: 'var(--fd-bg-dialog)' },
            { name: 'Sidebar background', value: 'var(--fd-bg-sidebar)' },
        ],
    },
};
