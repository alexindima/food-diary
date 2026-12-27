import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { assert, describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import {
    DASHBOARD_MEASUREMENT_LIMITS,
    type DashboardMeasurement,
    DashboardMeasurementFacade,
} from '../../lib/dashboard-measurement.facade';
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
        const increase = host.querySelector('.measurement-entry fd-ui-button[icon="add"]');
        assert.instanceOf(increase, HTMLElement);
        increase.dispatchEvent(new MouseEvent('click'));
        await settleAsync();
        expect(host.querySelector('input')?.value).toBe(String(UPDATED));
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

async function setupAsync(
    entries?: DashboardMeasurement[],
    imperial = false,
    kind: DashboardMeasurement['kind'] = 'length',
    mode: 'entry' | 'history' = 'entry',
): Promise<Setup> {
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
    fixture.componentRef.setInput('kind', kind);
    fixture.componentRef.setInput('mode', mode);
    fixture.componentRef.setInput('day', DAY);
    fixture.componentRef.setInput('initial', null);
    fixture.componentRef.setInput('unit', kind === 'weight' ? 'kg' : imperial ? 'in' : 'cm');
    fixture.componentRef.setInput('route', kind === 'weight' ? '/weight-history' : '/waist-history');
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

describe('Measurement entry controls', () => {
    it('starts from the lower bound on a blank step and clamps a step beyond the upper bound', async () => {
        const { api, host, submit, settleAsync } = await setupAsync();
        const { min, max } = DASHBOARD_MEASUREMENT_LIMITS.length;
        const decrease = host.querySelector('.measurement-entry fd-ui-button[icon="remove"] button');
        const increase = host.querySelector('.measurement-entry fd-ui-button[icon="add"] button');
        assert.instanceOf(decrease, HTMLButtonElement);
        assert.instanceOf(increase, HTMLButtonElement);
        decrease.click();
        await settleAsync();
        const input = host.querySelector('input');
        assert.instanceOf(input, HTMLInputElement);
        expect(input.value).toBe(String(min));
        input.value = String(max);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        increase.click();
        await settleAsync();
        expect(input.value).toBe(String(max));
        submit();
        expect(api.saveAsync).toHaveBeenCalledExactlyOnceWith('length', DAY, max, null);
        await settleAsync();
    });

    it('submits metric weight and keeps the panel open during the save', async () => {
        const { api, host, submit, settleAsync, dismiss } = await setupAsync(undefined, false, 'weight');
        submit(String(UPDATED));
        host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(dismiss).not.toHaveBeenCalled();
        expect(api.saveAsync).toHaveBeenCalledExactlyOnceWith('weight', DAY, UPDATED, null);
        await settleAsync();
        expect(dismiss).toHaveBeenCalledOnce();
    });

    it('steps from the original value after clearing an edit and escapes back to history', async () => {
        const { host, settleAsync, dismiss } = await setupAsync([ORIGINAL], false, 'length', 'history');
        const row = host.querySelector('.measurement-history__row');
        assert.instanceOf(row, HTMLButtonElement);
        row.click();
        await settleAsync();
        const input = host.querySelector('input');
        assert.instanceOf(input, HTMLInputElement);
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const increase = host.querySelector('.measurement-entry fd-ui-button[icon="add"] button');
        assert.instanceOf(increase, HTMLButtonElement);
        increase.click();
        await settleAsync();
        expect(input.value).toBe('82.47');
        host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await settleAsync();
        expect(host.querySelector('.measurement-history__row')).toBeInstanceOf(HTMLButtonElement);
        expect(dismiss).not.toHaveBeenCalled();
    });
});
