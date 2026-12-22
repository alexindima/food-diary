import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { assert, describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { type DashboardMeasurement, DashboardMeasurementFacade } from '../../lib/dashboard-measurement.facade';
import { MeasurementPanelComponent } from './measurement-panel';

const DAY = '2026-12-22';
const ORIGINAL: DashboardMeasurement = {
    id: entityId<'waist-entry'>('waist'),
    kind: 'length',
    date: calendarDate(DAY),
    revision: 'original',
    value: 82.37,
};
const UPDATED = 82.45;

describe('Measurement panel', () => {
    it('keeps invalid drafts local and accepts a comma decimal once on a double submit', async () => {
        const { api, host, settleAsync, submit, dismiss } = await setupAsync();
        for (const text of ['', '0', '-1', '301', '12.34.5', '80,001', '1e2']) {
            submit(text);
            await settleAsync();
            expect(host.querySelector('input')?.getAttribute('aria-invalid')).toBe('true');
            expect(api.saveAsync).not.toHaveBeenCalled();
        }
        submit('82,45');
        submit();
        await settleAsync();
        expect(api.historyAsync).not.toHaveBeenCalled();
        expect(api.saveAsync).toHaveBeenCalledExactlyOnceWith('length', DAY, UPDATED, null);
        expect(dismiss).toHaveBeenCalledOnce();
    });

    it('preserves the stored centimetres when submitting an unchanged rounded value in inches', async () => {
        const { api, host, submit, settleAsync } = await setupAsync([ORIGINAL], true);
        expect(host.querySelector('input')?.value).toBe('32.43');
        submit();
        await settleAsync();
        expect(api.saveAsync).toHaveBeenCalledExactlyOnceWith('length', DAY, ORIGINAL.value, ORIGINAL);
    });

    it('keeps the draft after a failed request and allows a retry', async () => {
        const { api, host, settleAsync, submit, dismiss } = await setupAsync();
        api.saveAsync.mockRejectedValueOnce(new Error('Request failed'));
        submit(String(UPDATED));
        await settleAsync();
        expect(host.textContent).toContain('WEIGHT_TREND_CARD.SAVE_ERROR');
        expect(host.querySelector('input')?.value).toBe(String(UPDATED));
        expect(dismiss).not.toHaveBeenCalled();
        submit();
        await settleAsync();
        expect(dismiss).toHaveBeenCalledOnce();
    });

    it('does not create a replacement when the existing entry could not be found', async () => {
        const { api, host } = await setupAsync([]);
        expect(host.textContent).toContain('WEIGHT_TREND_CARD.LOAD_ERROR');
        expect(host.querySelector('form')).toBeNull();
        expect(api.saveAsync).not.toHaveBeenCalled();
    });

    it('disables a stale edit and reloads history before submitting with the new revision', async () => {
        const { api, host, settleAsync, submit, dismiss } = await setupAsync([ORIGINAL]);
        api.saveAsync.mockRejectedValueOnce(new HttpErrorResponse({ status: HttpStatusCode.Conflict }));
        submit(String(UPDATED));
        await settleAsync();
        expect(host.textContent).toContain('WEIGHT_TREND_CARD.CONFLICT');
        expect(host.querySelector('input')?.disabled).toBe(true);
        expect(host.querySelector('button[type="submit"]')).toBeNull();
        expect(dismiss).not.toHaveBeenCalled();

        const fresh = { ...ORIGINAL, revision: 'fresh' };
        api.historyAsync.mockResolvedValueOnce([fresh]);
        const reload = host.querySelector('.measurement-panel > fd-ui-button button');
        assert.instanceOf(reload, HTMLButtonElement);
        reload.click();
        await settleAsync();
        const row = host.querySelector('.measurement-history__row');
        assert.instanceOf(row, HTMLButtonElement);
        row.click();
        await settleAsync();
        submit(String(UPDATED));
        await settleAsync();
        expect(api.saveAsync).toHaveBeenLastCalledWith('length', DAY, UPDATED, fresh);
        expect(dismiss).toHaveBeenCalledOnce();
    });
});

type Setup = {
    api: {
        historyAsync: Mock<DashboardMeasurementFacade['historyAsync']>;
        saveAsync: Mock<DashboardMeasurementFacade['saveAsync']>;
    };
    host: HTMLElement;
    settleAsync: () => Promise<void>;
    submit: (value?: string) => void;
    dismiss: Mock;
};

async function setupAsync(entries?: DashboardMeasurement[], imperial = false): Promise<Setup> {
    const api = {
        historyAsync: vi.fn<DashboardMeasurementFacade['historyAsync']>().mockResolvedValue(entries ?? []),
        saveAsync: vi.fn<DashboardMeasurementFacade['saveAsync']>().mockResolvedValue(ORIGINAL),
    };
    await TestBed.configureTestingModule({
        imports: [MeasurementPanelComponent],
        providers: [provideRouter([]), provideTranslateTesting()],
    })
        .overrideComponent(MeasurementPanelComponent, { set: { providers: [{ provide: DashboardMeasurementFacade, useValue: api }] } })
        .compileComponents();
    TestBed.inject(MeasurementSystemService).setSystem(imperial ? 'imperial' : 'metric');
    const fixture = TestBed.createComponent(MeasurementPanelComponent);
    fixture.componentRef.setInput('kind', 'length');
    fixture.componentRef.setInput('mode', 'entry');
    fixture.componentRef.setInput('day', DAY);
    fixture.componentRef.setInput('initial', null);
    fixture.componentRef.setInput('unit', imperial ? 'in' : 'cm');
    fixture.componentRef.setInput('route', '/waist-history');
    fixture.componentRef.setInput('hasEntry', entries !== undefined);
    const host = fixture.nativeElement as HTMLElement;
    const dismiss = vi.fn();
    fixture.componentInstance.dismiss.subscribe(dismiss);
    const settleAsync = async (): Promise<void> => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    await settleAsync();
    function submit(value?: string): void {
        const input = host.querySelector('input');
        assert.instanceOf(input, HTMLInputElement);
        if (value !== undefined) {
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            fixture.detectChanges();
        }
        input.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    }
    return { api, host, settleAsync, submit, dismiss };
}
