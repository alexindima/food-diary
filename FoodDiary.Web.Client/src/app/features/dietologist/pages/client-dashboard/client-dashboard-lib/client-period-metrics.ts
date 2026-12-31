import { MINUTES_PER_HOUR } from '../../../../../shared/lib/time.constants';
import type { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import type { ClientPeriodComparison, ClientPeriodMetrics } from '../../../../../shared/models/dashboard.data';
import type { DietologistPermissions } from '../../../../../shared/models/dietologist.data';
import type { ClientValueFormatting } from '../../../lib/client-value-formatting';

type MetricKey = keyof ClientPeriodMetrics;
type MetricView = {
    key: MetricKey;
    icon: string;
    label: string;
    value: string | null;
    count: string;
    delta: string | null;
    previous: string | null;
};

type Formatting = {
    system: MeasurementSystemService;
    format: ClientValueFormatting;
    translate: (key: string, data?: Record<string, string | number>) => string;
    locale: string;
};

const labels = {
    weight: ['monitor_weight', 'DIETOLOGIST_NUTRITION.WEIGHT'],
    waist: ['straighten', 'DIETOLOGIST_NUTRITION.WAIST'],
    hydration: ['water_drop', 'CLIENT_PERIODS.WATER'],
    fasting: ['timer', 'CLIENT_PERIODS.FASTING'],
} as const;

function displayValue(key: MetricKey, raw: number, system: MeasurementSystemService): number {
    if (key === 'weight') {
        return system.displayWeight(raw);
    }
    if (key === 'waist') {
        return system.displayLength(raw);
    }
    return Math.round(raw);
}

function withUnit(key: MetricKey, value: number, { system, format, translate }: Formatting): string {
    const imperial = system.system() === 'imperial';
    if (key === 'weight') {
        return format.number(value, imperial ? 'lb' : 'kg', 1);
    }
    if (key === 'waist') {
        return format.number(value, imperial ? 'in' : 'cm', 1);
    }
    if (key === 'hydration') {
        return format.number(value, 'ml');
    }
    const hours = Math.floor(value / MINUTES_PER_HOUR);
    const minutes = value % MINUTES_PER_HOUR;
    const remainder = translate('CLIENT_PERIODS.MINUTES', { count: minutes });
    if (hours === 0) {
        return remainder;
    }
    return minutes === 0 ? format.number(hours, 'h') : `${format.number(hours, 'h')} ${remainder}`;
}

function difference(key: MetricKey, now: number | null, old: number | null, formatting: Formatting): string | null {
    if (now === null || old === null) {
        return null;
    }
    const sign = now > old ? '+' : now < old ? '−' : '';
    return sign + withUnit(key, Math.abs(now - old), formatting);
}

export function clientPeriodMetrics(
    periods: ClientPeriodComparison,
    permissions: DietologistPermissions,
    days: number,
    formatting: Formatting,
): MetricView[] {
    const access: Record<MetricKey, boolean> = {
        weight: permissions.shareWeight,
        waist: permissions.shareWaist,
        hydration: permissions.shareHydration,
        fasting: permissions.shareFasting,
    };
    const { locale, translate, system } = formatting;
    const plurals = new Intl.PluralRules(locale);
    const counts = (key: MetricKey, count: number): string => {
        if (key === 'hydration') {
            return translate('DIETOLOGIST_NUTRITION.COMPARE.DAYS', { count, total: days });
        }
        const group = key === 'fasting' ? 'SESSIONS' : 'MEASUREMENTS';
        return translate(`CLIENT_PERIODS.${group}.${plurals.select(count).toUpperCase()}`, { count });
    };
    const keys: MetricKey[] = ['weight', 'waist', 'hydration', 'fasting'];
    const available = keys.filter(key => access[key]);
    const hasHistory = available.some(key => periods.previousMetrics[key] !== null);
    return available.map(key => {
        const [icon, label] = labels[key];
        const current = periods.currentMetrics[key];
        const past = periods.previousMetrics[key];
        const now = current === null ? null : displayValue(key, current.average, system);
        const old = past === null ? null : displayValue(key, past.average, system);
        const previous =
            past !== null && old !== null
                ? translate('CLIENT_PERIODS.PREVIOUS', {
                      value: withUnit(key, old, formatting),
                      count: counts(key, past.count),
                  })
                : translate('CLIENT_PERIODS.NO_PREVIOUS');
        return {
            key,
            icon,
            label,
            value: now === null ? null : withUnit(key, now, formatting),
            count: current === null ? '' : counts(key, current.count),
            delta: difference(key, now, old, formatting),
            previous: hasHistory ? previous : null,
        };
    });
}
