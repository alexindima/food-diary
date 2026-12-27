import { ChangeDetectionStrategy, Component, DOCUMENT, effect, inject, input, signal } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { type FdUiToastRef, FdUiToastService } from './fd-ui-toast.service';
import { FdUiToastHostComponent } from './fd-ui-toast-host';

const PORTION_ML = 500;
const labels = {
    undo: `Add ${PORTION_ML} ml`,
    retry: 'Simulate a failed water entry',
    success: 'Save breakfast',
    long: 'Add a recipe to favorites',
    limited: 'Remove a shopping list item',
    progress: 'Show daily progress',
    queue: 'Show two notifications',
};

@Component({
    selector: 'fd-toast-example',
    imports: [FdUiButtonComponent, FdUiToastHostComponent],
    providers: [FdUiToastService],
    templateUrl: './fd-ui-toast.stories.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class ToastExampleComponent {
    private readonly toast = inject(FdUiToastService);
    private actionable?: FdUiToastRef;

    public readonly scenario = input<keyof typeof labels>('undo');
    public readonly theme = input<'ocean' | 'leaf' | 'dark'>('ocean');
    public readonly uiStyle = input<'classic' | 'modern'>('modern');
    protected readonly labels = labels;
    protected readonly waterMl = signal(PORTION_ML);

    public constructor() {
        const root = inject(DOCUMENT).documentElement;
        effect(onCleanup => {
            for (const [attribute, value] of Object.entries({ 'data-theme': this.theme(), 'data-ui-style': this.uiStyle() })) {
                const previous = root.getAttribute(attribute);
                root.setAttribute(attribute, value);
                onCleanup(() => {
                    if (previous === null) {
                        root.removeAttribute(attribute);
                    } else {
                        root.setAttribute(attribute, previous);
                    }
                });
            }
        });
    }

    protected showToast(): void {
        this.actionable?.dismiss();
        switch (this.scenario()) {
            case 'undo': {
                this.addWater();
                break;
            }
            case 'retry': {
                this.actionable = this.toast.error('Water not added', {
                    detail: 'Check your connection and try adding water again.',
                    action: 'Retry',
                });
                this.actionable.onAction().subscribe(() => {
                    this.addWater();
                });
                break;
            }
            case 'success': {
                this.toast.success('Breakfast saved');
                break;
            }
            case 'long': {
                this.toast.success('Oatmeal with blueberries and almonds added to favorites', { duration: 6000 });
                break;
            }
            case 'limited': {
                this.actionable = this.toast.open('Removed “Whole grain oatmeal with blueberries, dried apricots and toasted almonds”', {
                    messageLines: 2,
                    icon: 'delete',
                    action: 'Undo',
                });
                break;
            }
            case 'progress': {
                this.toast.success('Today 850 / 2,000 kcal', {
                    progress: { value: 850, max: 2000, label: 'Daily calorie goal' },
                });
                break;
            }
            case 'queue': {
                this.toast.success('Breakfast saved');
                this.toast.info('Your weekly report is ready');
                break;
            }
        }
    }

    private addWater(): void {
        const previous = this.waterMl();
        this.waterMl.set(previous + PORTION_ML);
        this.actionable = this.toast.success(`+${PORTION_ML} ml of water`, { icon: 'water_drop', action: 'Undo', duration: 8000 });
        this.actionable.onAction().subscribe(() => {
            this.waterMl.set(previous);
        });
    }
}

const meta: Meta<ToastExampleComponent> = {
    title: 'Feedback/Toast',
    component: ToastExampleComponent,
    argTypes: {
        scenario: { control: 'select', options: Object.keys(labels) },
        theme: { control: 'select', options: ['ocean', 'leaf', 'dark'] },
        uiStyle: { control: 'select', options: ['modern', 'classic'] },
    },
    args: { theme: 'ocean', uiStyle: 'modern' },
    parameters: {
        docs: {
            description: {
                component:
                    'Hover, hold or focus a toast to pause the countdown ring. Swipe sideways to dismiss. Expand the error message for details and retry the water entry.',
            },
        },
    },
};
export default meta;
type Story = StoryObj<ToastExampleComponent>;

export const Undo: Story = { args: { scenario: 'undo' } };
export const Retry: Story = { args: { scenario: 'retry' } };
export const Confirmation: Story = { args: { scenario: 'success' } };
export const LongMessage: Story = { args: { scenario: 'long', theme: 'dark', uiStyle: 'classic' } };
export const TwoLineMessage: Story = { args: { scenario: 'limited' } };
export const DailyProgress: Story = { args: { scenario: 'progress', theme: 'leaf' } };
export const Queue: Story = { args: { scenario: 'queue' } };
