import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { createClient } from '../dietologist-clients-lib/dietologist-clients.test-data';
import type { ClientCardViewModel } from '../dietologist-clients-lib/dietologist-clients.types';
import { DietologistClientsListComponent } from './dietologist-clients-list';

describe('DietologistClientsListComponent', () => {
    it.each([
        { loading: true, visible: 'DIETOLOGIST.CLIENTS.LOADING', hidden: 'DIETOLOGIST.CLIENTS.EMPTY' },
        { loading: false, visible: 'DIETOLOGIST.CLIENTS.EMPTY', hidden: 'DIETOLOGIST.CLIENTS.LOADING' },
    ])('renders only $visible when there are no clients', ({ loading, visible, hidden }) => {
        const fixture = createComponent({ loading, items: [] });
        const text = getHost(fixture).textContent;
        expect(text).toContain(visible);
        expect(text).not.toContain(hidden);
    });

    it('renders client cards and forwards open event', () => {
        const fixture = createComponent({ loading: false, items: [createViewModel()] });
        const open = vi.fn();
        fixture.componentInstance['clientOpen'].subscribe(open);

        getHost(fixture).querySelector<HTMLElement>('fd-ui-card')?.click();

        expect(getHost(fixture).textContent).toContain('Alex Ivanov');
        expect(open).toHaveBeenCalledWith(requiredItem(fixture.componentInstance['items'](), 0).client);
    });
});

function createComponent(input: { loading: boolean; items: ClientCardViewModel[] }): ComponentFixture<DietologistClientsListComponent> {
    TestBed.configureTestingModule({
        imports: [DietologistClientsListComponent],
        providers: [provideTranslateTesting()],
    });

    const fixture = TestBed.createComponent(DietologistClientsListComponent);
    fixture.componentRef.setInput('loading', input.loading);
    fixture.componentRef.setInput('items', input.items);
    fixture.detectChanges();

    return fixture;
}

function createViewModel(): ClientCardViewModel {
    return {
        client: createClient(),
        title: 'Alex Ivanov',
        initials: 'AI',
        connectedDateLabel: 'May 16, 2026',
    };
}

function getHost(fixture: ComponentFixture<DietologistClientsListComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}
