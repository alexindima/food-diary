import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { createClient } from '../dietologist-clients-lib/dietologist-clients.test-data';
import { rosterRows } from '../dietologist-clients-lib/roster';
import { DietologistClientsListComponent } from './dietologist-clients-list';
describe('Roster list', () => {
    it('distinguishes no matching clients from an empty roster and waiting for alerts', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting(), provideRouter([])] });
        const fixture = TestBed.createComponent(DietologistClientsListComponent);
        fixture.componentRef.setInput('items', []);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('DIETOLOGIST.ROSTER.NO_MATCH');
        fixture.componentRef.setInput('empty', true);
        fixture.detectChanges();
        expect(host.textContent).toContain('DIETOLOGIST.CLIENTS.EMPTY');
        fixture.componentRef.setInput('waiting', true);
        fixture.detectChanges();
        expect(host.querySelector('.empty[hidden]')).toBeInstanceOf(HTMLElement);
    });
    it('selects the right client by an accessible native button', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting(), provideRouter([])] });
        const fixture = TestBed.createComponent(DietologistClientsListComponent);
        const client = createClient();
        fixture.componentRef.setInput('items', rosterRows([client], [], 'en'));
        const choose = vi.fn();
        fixture.componentInstance.clientOpen.subscribe(choose);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const button = host.querySelector('.dietologist-clients__card-content');
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error('Missing client');
        }
        expect(button.textContent).toContain('Alex Ivanov');
        button.click();
        expect(choose).toHaveBeenCalledWith(client);
    });
});
