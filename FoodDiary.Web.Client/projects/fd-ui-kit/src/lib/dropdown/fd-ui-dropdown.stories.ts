import { computed, signal } from '@angular/core';
import { type Meta, moduleMetadata, type StoryObj } from '@storybook/angular-vite';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiInputComponent } from '../input/fd-ui-input';
import { FdUiFocusWhenDirective } from '../interaction/fd-ui-focus-when.directive';
import { FdUiDropdownComponent } from './fd-ui-dropdown';

const meta: Meta<FdUiDropdownComponent> = {
    title: 'Components/Dropdown',
    component: FdUiDropdownComponent,
    tags: ['autodocs'],
    decorators: [moduleMetadata({ imports: [FdUiButtonComponent, FdUiInputComponent, FdUiFocusWhenDirective] })],
};

export default meta;
type Story = StoryObj<FdUiDropdownComponent>;

export const CitySearch: Story = {
    render: () => {
        const query = signal('');
        const cities = ['Lisbon', 'London', 'Paris'];
        return {
            props: {
                query,
                origin: signal<HTMLElement | null>(null),
                selected: signal('Choose city'),
                results: computed(() => cities.filter(city => city.toLowerCase().includes(query().trim().toLowerCase()))),
            },
            template: `
                <div class="fd-grid" style="max-width: 20rem">
                    <fd-ui-button #trigger variant="secondary" ariaHasPopup="dialog" [fullWidth]="true" [ariaExpanded]="!!origin()"
                        (click)="query.set(''); origin.set(origin() ? null : trigger.nativeControl())">
                        {{ selected() }}
                    </fd-ui-button>
                    @if (origin(); as button) {
                        <fd-ui-dropdown [origin]="button" ariaLabel="Choose city" (dismissed)="origin.set(null)">
                            <div class="fd-stack fd-gap-control">
                                <fd-ui-input prefixIcon="search" ariaLabel="Search cities" placeholder="Search cities"
                                    [fdUiFocusWhen]="true" [value]="query()" (valueChange)="query.set($event ?? '')" />
                                @for (city of results(); track city) {
                                    <fd-ui-button fill="text" [fullWidth]="true" (click)="selected.set(city); origin.set(null); button.focus()">
                                        {{ city }}
                                    </fd-ui-button>
                                } @empty {
                                    <span role="status">No cities found</span>
                                }
                            </div>
                        </fd-ui-dropdown>
                    }
                </div>
            `,
        };
    },
};
