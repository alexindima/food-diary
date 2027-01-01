import type { Meta, StoryObj } from '@storybook/angular-vite';
import { moduleMetadata } from '@storybook/angular-vite';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiHintDirective } from './fd-ui-hint.directive';

const meta: Meta = {
    title: 'Components/Hint',
    decorators: [
        moduleMetadata({
            imports: [FdUiHintDirective, FdUiButtonComponent],
        }),
    ],
    tags: ['autodocs'],
};

export default meta;
type Story = StoryObj;

export const Default: Story = {
    render: () => ({
        template: `
            <div style="padding: calc(var(--fd-space-xxl) + var(--fd-space-lg)); display: flex; justify-content: center;">
                <fd-ui-button variant="secondary" fill="outline" fdUiHint="This is a helpful tooltip">Hover me</fd-ui-button>
            </div>
        `,
    }),
};

export const Top: Story = {
    render: () => ({
        template: `
            <div style="padding: calc(var(--fd-space-xxl) + var(--fd-space-lg)); display: flex; justify-content: center;">
                <fd-ui-button variant="secondary" fill="outline" fdUiHint="Tooltip on top" fdUiHintPosition="top">Top</fd-ui-button>
            </div>
        `,
    }),
};

export const WithDescription: Story = {
    render: () => ({
        template: `
            <div class="fd-stack fd-align-start fd-gap-card-content">
                <p id="hint-extra-help">This action opens the details panel.</p>
                <fd-ui-button variant="secondary" fdUiHint="View more details" ariaDescribedBy="hint-extra-help">Details</fd-ui-button>
            </div>
        `,
    }),
};

export const Bottom: Story = {
    render: () => ({
        template: `
            <div style="padding: calc(var(--fd-space-xxl) + var(--fd-space-lg)); display: flex; justify-content: center;">
                <fd-ui-button variant="secondary" fill="outline" fdUiHint="Tooltip on bottom" fdUiHintPosition="bottom">Bottom</fd-ui-button>
            </div>
        `,
    }),
};

export const Left: Story = {
    render: () => ({
        template: `
            <div class="fd-row fd-justify-end" style="padding: calc(var(--fd-space-xxl) + var(--fd-space-lg));">
                <fd-ui-button variant="secondary" fill="outline" fdUiHint="Tooltip on left" fdUiHintPosition="left">Left</fd-ui-button>
            </div>
        `,
    }),
};

export const Right: Story = {
    render: () => ({
        template: `
            <div class="fd-row" style="padding: calc(var(--fd-space-xxl) + var(--fd-space-lg));">
                <fd-ui-button variant="secondary" fill="outline" fdUiHint="Tooltip on right" fdUiHintPosition="right">Right</fd-ui-button>
            </div>
        `,
    }),
};

export const WithHtml: Story = {
    render: () => ({
        template: `
            <div style="padding: calc(var(--fd-space-xxl) + var(--fd-space-lg)); display: flex; justify-content: center;">
                <fd-ui-button variant="secondary" fill="outline" fdUiHint="<strong>Bold</strong> and <em>italic</em> tooltip" [fdUiHintHtml]="true">HTML Hint</fd-ui-button>
            </div>
        `,
    }),
};

export const SanitizedHtml: Story = {
    render: () => ({
        template: `
            <div style="padding: calc(var(--fd-space-xxl) + var(--fd-space-lg)); display: flex; justify-content: center;">
                <fd-ui-button
                    variant="secondary"
                    fill="outline"
                    fdUiHint='<strong onclick="alert(1)">Safe</strong><script>alert(2)</script>'
                    [fdUiHintHtml]="true"
                >Sanitized HTML Hint</fd-ui-button>
            </div>
        `,
    }),
};

export const AllPositions: Story = {
    render: () => ({
        template: `
            <div class="fd-row fd-justify-center fd-wrap fd-gap-actions" style="padding: calc(var(--fd-space-xxl) * 2);">
                <fd-ui-button variant="secondary" fill="outline" fdUiHint="Top tooltip" fdUiHintPosition="top">Top</fd-ui-button>
                <fd-ui-button variant="secondary" fill="outline" fdUiHint="Bottom tooltip" fdUiHintPosition="bottom">Bottom</fd-ui-button>
                <fd-ui-button variant="secondary" fill="outline" fdUiHint="Left tooltip" fdUiHintPosition="left">Left</fd-ui-button>
                <fd-ui-button variant="secondary" fill="outline" fdUiHint="Right tooltip" fdUiHintPosition="right">Right</fd-ui-button>
            </div>
        `,
    }),
};

export const TapToToggle: Story = {
    render: () => ({
        template: `
            <div style="padding: var(--fd-space-card-padding-y) var(--fd-space-card-padding-x);">
                <fd-ui-button appearance="muted-icon" icon="info_outline" ariaLabel="About retention"
                    fdUiHint="Results are automatically deleted after 7 days." [fdUiHintToggleOnClick]="true" />
            </div>
        `,
    }),
};

export const ViewportEdges: Story = {
    parameters: { layout: 'fullscreen' },
    render: () => ({
        template: `
            <div class="fd-row" style="justify-content: space-between; padding: var(--fd-space-xs);">
                <fd-ui-button variant="secondary" fill="text" icon="info_outline" ariaLabel="About this chart"
                    style="--fd-button-min-width: var(--fd-size-control-touch);"
                    fdUiHintPosition="top" fdUiHint="The requested top position flips below the button when space is limited."
                    [fdUiHintToggleOnClick]="true" />
                <fd-ui-button variant="secondary" fill="text" fdUiHintAnchor="content" fdUiHint="The arrow stays aligned with the label when the hint shifts away from the screen edge."
                    [fdUiHintToggleOnClick]="true">Goal</fd-ui-button>
            </div>
        `,
    }),
};
