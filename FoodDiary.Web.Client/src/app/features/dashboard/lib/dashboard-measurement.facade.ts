import { inject, Injectable, Injector } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { toMeasurementDateIso } from '../../../shared/lib/measurement-date.utils';
import { type CalendarDate, calendarDate } from '../../../shared/models/semantics/date-value';
import type { WaistEntry } from '../../../shared/models/waist-entry.data';
import type { WeightEntry } from '../../../shared/models/weight-entry.data';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { WAIST_MEASUREMENT_ACTIONS, WAIST_MEASUREMENT_LIMITS } from '../../waist-history/contracts/waist-measurement-actions';
import { WEIGHT_MEASUREMENT_ACTIONS, WEIGHT_MEASUREMENT_LIMITS } from '../../weight-history/contracts/weight-measurement-actions';

const HISTORY_LIMIT = 30;
export const DASHBOARD_MEASUREMENT_LIMITS = { weight: WEIGHT_MEASUREMENT_LIMITS, length: WAIST_MEASUREMENT_LIMITS } as const;

/** Values are always in kg or cm, independently of the active display units. */
export type DashboardMeasurement = {
    date: CalendarDate;
    value: number;
    revision: string;
} & ({ kind: 'weight'; id: WeightEntry['id'] } | { kind: 'length'; id: WaistEntry['id'] });

export type DashboardMeasurementKind = DashboardMeasurement['kind'];

@Injectable()
export class DashboardMeasurementFacade {
    private readonly injector = inject(Injector);
    private readonly invalidation = inject(NutritionDataInvalidationService);

    public async historyAsync(kind: DashboardMeasurementKind, date: string): Promise<DashboardMeasurement[]> {
        const through = measurementDay(date);
        if (kind === 'weight') {
            const entries = await firstValueFrom(this.injector.get(WEIGHT_MEASUREMENT_ACTIONS).recent(through, HISTORY_LIMIT));
            return entries.map(fromWeight);
        }
        const entries = await firstValueFrom(this.injector.get(WAIST_MEASUREMENT_ACTIONS).recent(through, HISTORY_LIMIT));
        return entries.map(fromWaist);
    }

    public async saveAsync(
        kind: DashboardMeasurementKind,
        date: string,
        value: number,
        original: DashboardMeasurement | null,
    ): Promise<DashboardMeasurement> {
        const day = measurementDay(date);
        const { min, max } = DASHBOARD_MEASUREMENT_LIMITS[kind];
        if (!Number.isFinite(value) || value < min || value > max) {
            throw new RangeError('Invalid measurement value');
        }
        if (original !== null && (measurementDay(original.date) !== day || original.revision.trim() === '')) {
            throw new Error('Invalid measurement edit');
        }

        const saved = await this.persistAsync(kind, day, value, original);
        this.invalidation.reportBodyMetricMutation();
        return saved;
    }

    private async persistAsync(
        kind: DashboardMeasurementKind,
        date: CalendarDate,
        value: number,
        original: DashboardMeasurement | null,
    ): Promise<DashboardMeasurement> {
        if (kind === 'weight' && original?.kind !== 'length') {
            const action = this.injector.get(WEIGHT_MEASUREMENT_ACTIONS);
            return fromWeight(await firstValueFrom(action.save({ date, weightKg: value }, original)));
        }
        if (kind === 'length' && original?.kind !== 'weight') {
            const action = this.injector.get(WAIST_MEASUREMENT_ACTIONS);
            return fromWaist(await firstValueFrom(action.save({ date, circumferenceCm: value }, original)));
        }
        throw new Error('Measurement kind changed during edit');
    }
}

function measurementDay(date: string): CalendarDate {
    const iso = toMeasurementDateIso(date);
    if (iso === null) {
        throw new RangeError('Invalid measurement date');
    }
    return calendarDate(iso);
}

function fromWeight({ id, date, revision, weightKg }: WeightEntry): DashboardMeasurement {
    return { kind: 'weight', id, date, revision, value: weightKg };
}

function fromWaist({ id, date, revision, circumferenceCm }: WaistEntry): DashboardMeasurement {
    return { kind: 'length', id, date, revision, value: circumferenceCm };
}
