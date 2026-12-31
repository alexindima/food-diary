import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import type { AttentionSignal, ClientSummary } from '../../../../shared/models/dietologist.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { DietologistFacade } from '../../lib/dietologist.facade';
import { createClient } from './dietologist-clients-lib/dietologist-clients.test-data';
import { rosterRows, visibleRows } from './dietologist-clients-lib/roster';
import { DietologistClientsPageComponent } from './dietologist-clients-page';
import { restoredSettings } from './roster-settings';

const client = createClient();
const other = createClient({ userId: entityId<'user'>('other'), firstName: 'Zoe', email: 'zoe@example.org', hasOverdueTasks: true });
const alert: AttentionSignal = {
    id: entityId<'attention-signal'>('alert'),
    clientUserId: client.userId,
    clientDisplayName: 'Alex',
    type: 'DiaryInactivity',
    reason: 'NoRecentDiaryEntries',
    severity: 'High',
    detectedAtUtc: utcInstant('2026-10-02T12:00:00Z'),
    snoozedUntilUtc: null,
};
function setup(): {
    fixture: ComponentFixture<DietologistClientsPageComponent>;
    host: HTMLElement;
    page: DietologistClientsPageComponent;
    getMyClients: Mock<DietologistFacade['getMyClients']>;
    getAttentionSignals: Mock<DietologistFacade['getAttentionSignals']>;
    setAttentionSignalState: Mock<DietologistFacade['setAttentionSignalState']>;
} {
    const getMyClients = vi.fn<DietologistFacade['getMyClients']>(() => of([client, other, client]));
    const getAttentionSignals = vi.fn<DietologistFacade['getAttentionSignals']>(() => of([alert]));
    const open = vi.fn(() => ({ afterClosed: (): Observable<string> => of('Acknowledge') }));
    const setAttentionSignalState = vi.fn<DietologistFacade['setAttentionSignalState']>(() => of(undefined));
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            { provide: AuthService, useValue: { getUserId: (): null => null } },
            { provide: DietologistFacade, useValue: { getMyClients, getAttentionSignals, setAttentionSignalState } },
            { provide: FdUiDialogService, useValue: { open } },
            { provide: FdUiToastService, useValue: { success: vi.fn(), error: vi.fn() } },
        ],
    });
    const fixture = TestBed.createComponent(DietologistClientsPageComponent);
    const page = fixture.componentInstance;
    const host = fixture.nativeElement as HTMLElement;
    return { fixture, host, page, getMyClients, getAttentionSignals, setAttentionSignalState };
}
describe('Dietologist client roster', () => {
    it('renders skeletons, deduplicates page boundaries, and keeps selection among matches', async () => {
        const { fixture, getMyClients, page, host } = setup();
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const pending = new Subject<ClientSummary[]>();
        getMyClients.mockReturnValueOnce(pending);
        fixture.detectChanges();
        expect(host.querySelector('fd-page-skeleton')).toBeInstanceOf(HTMLElement);
        pending.next([client, other, client]);
        pending.complete();
        await fixture.whenStable();
        expect(page['visible']().map(row => row.client.userId)).toEqual([other.userId, client.userId]);
        expect(page['preview']()?.client).toBe(other);
        page['selectFilter']('signal');
        expect(page['preview']()?.client).toBe(client);
        page['openClient'](client, 'diary');
        expect(navigate).toHaveBeenCalledWith(['/dietologist', 'clients', client.userId], { queryParams: { section: 'diary' } });
        page['search'].set('unmatched');
        expect(page['preview']()).toBeUndefined();
        page['reset']();
        expect(page['visible']()).toHaveLength(2);
    });
    it('distinguishes failure from no clients and retries independently', async () => {
        const { fixture, getMyClients, page } = setup();
        getMyClients.mockReturnValueOnce(throwError(() => new Error('offline')));
        fixture.detectChanges();
        await fixture.whenStable();
        expect(page['loadError']()).toBe(true);
        page['retryLoad']();
        await fixture.whenStable();
        expect(page['loadError']()).toBe(false);
        expect(page['clients']()).toHaveLength(2);
    });
    it('does not acknowledge just because the first preview is visible', async () => {
        const { fixture, page, setAttentionSignalState, getAttentionSignals } = setup();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(getAttentionSignals).toHaveBeenCalledWith(restoredSettings(null));
        page['select'](client);
        expect(setAttentionSignalState).not.toHaveBeenCalled();
        page['showSignal'](alert);
        expect(setAttentionSignalState).toHaveBeenCalledWith(alert, 'Acknowledge', null);
        expect(page['preview']()?.alerts).toHaveLength(0);
    });
    it('checks sharing again for late signals and limits alphabetical sorting to matching users', () => {
        const hidden = { ...alert, id: entityId<'attention-signal'>('weight'), type: 'MaterialWeightChange' as const };
        const rows = rosterRows([client, other], [alert, hidden], 'en');
        expect(visibleRows(rows, { filter: 'signal', search: '', order: 'priority' }, 'en').map(row => row.alerts)).toEqual([[alert]]);
        expect(visibleRows(rows, { filter: 'all', search: '  ORG zoE ', order: 'name' }, 'en').map(row => row.client)).toEqual([other]);
        expect(visibleRows(rows, { filter: 'late', search: '', order: 'priority' }, 'en').map(row => row.client)).toEqual([other]);
        expect(visibleRows(rows, { filter: 'reply', search: '', order: 'priority' }, 'en')).toEqual([]);
    });
    it('ignores invalid stored thresholds and preserves fractional weight settings', () => {
        expect(restoredSettings({ inactivityDays: 1.5, weightChangePercent: 2.5, calorieDeviationPercent: 101 })).toEqual({
            ...restoredSettings(null),
            weightChangePercent: 2.5,
        });
    });
});
