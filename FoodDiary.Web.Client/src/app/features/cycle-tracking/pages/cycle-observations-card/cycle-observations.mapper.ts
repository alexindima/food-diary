import { cycleDateKey } from '../../../../shared/lib/cycle-calendar.utils';
import { MS_PER_DAY } from '../../../../shared/lib/time.constants';
import {
    BLEEDING_TYPE_SPOTTING,
    CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS,
    CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS,
    CYCLE_SYMPTOM_CATEGORY_ENERGY,
    type CycleNutritionSummary,
    type CycleResponse,
    type CycleSymptomCategory,
} from '../../../../shared/models/cycle.data';
import { CYCLE_SYMPTOM_FIELDS } from '../../lib/cycle-tracking.config';

const WEEK_LENGTH = 7;
const MAX_CATEGORIES = 3;
const MIN_DAYS_FOR_FREQUENCY = 3;
const MAX_PREVIEW_LABELS = 2;
const PERCENT = 100;
const DATE_LENGTH = 10;

type SymptomDays = Map<CycleSymptomCategory, Set<string>>;
type WeeklyObservation = { labelKey: string; count: number; percent: number };
type DayPreview = { date: string; dateLabel: string; labelKeys: string[]; additional: number };
type WeeklyObservations = { period: string; tracked: number; days: DayPreview[]; rows: WeeklyObservation[] };
type NutritionPreview = { key: string; count?: number };

function symptomLabel(category: CycleSymptomCategory): string {
    if (category === CYCLE_SYMPTOM_CATEGORY_ENERGY) {
        return 'CYCLE_JOURNAL.FATIGUE';
    }
    return CYCLE_SYMPTOM_FIELDS.find(field => field.category === category)?.labelKey ?? 'CYCLE_TRACKING.SYMPTOM_OTHER';
}

function rankSymptoms(byCategory: SymptomDays, tracked: number): WeeklyObservation[] {
    return [...byCategory]
        .sort(([left, a], [right, b]) => (a.size === b.size ? left - right : b.size - a.size))
        .slice(0, MAX_CATEGORIES)
        .map(([category, days]) => ({
            labelKey: symptomLabel(category),
            count: days.size,
            percent: (days.size / tracked) * PERCENT,
        }));
}

function previewDays(logs: Map<string, Set<string>>, locale: string): DayPreview[] {
    // Keys were validated by cycleDateKey on insertion.
    const dates = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return [...logs]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([date, keys]) => ({
            date,
            dateLabel: dates.format(new Date(date)),
            labelKeys: [...keys].slice(0, MAX_PREVIEW_LABELS),
            additional: Math.max(0, keys.size - MAX_PREVIEW_LABELS),
        }));
}

function weeklyRange(today: Date, locale: string): { first: string; last: string; period: string } {
    const last = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
    const first = new Date(last.getTime() - (WEEK_LENGTH - 1) * MS_PER_DAY);
    // Intl adds both years for a week across New Year. Keep both dates on the compact caption line.
    const formatter = new Intl.DateTimeFormat(
        locale,
        first.getUTCFullYear() === last.getUTCFullYear()
            ? { day: 'numeric', month: 'long', timeZone: 'UTC' }
            : { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'UTC' },
    );
    return {
        first: first.toISOString().slice(0, DATE_LENGTH),
        last: last.toISOString().slice(0, DATE_LENGTH),
        period: formatter.formatRange(first, last),
    };
}

function recordOtherDays(cycle: CycleResponse, record: (value: string, labelKey: string) => void): void {
    // The denominator counts actual diary days, not period ranges, inferred dates or forecast days.
    for (const entry of cycle.bleedingEntries) {
        record(
            entry.date,
            entry.type === BLEEDING_TYPE_SPOTTING ? 'CYCLE_TRACKING.BADGE_SPOTTING' : 'CYCLE_TRACKING.BLEEDING_TYPE_BLEEDING',
        );
    }
    for (const note of cycle.dayNotes ?? []) {
        if (note.notes.trim() !== '') {
            record(note.date, 'CYCLE_INSIGHTS.NOTE');
        }
    }
    if (cycle.consents?.some(consent => consent.purpose === CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS && consent.isActive) === true) {
        for (const entry of cycle.fertilitySignals) {
            record(entry.date, 'CYCLE_TRACKING.FERTILITY_TITLE');
        }
    }
}

export function buildWeeklyObservations(cycle: CycleResponse, today: Date, locale: string): WeeklyObservations {
    const { first, last, period } = weeklyRange(today, locale);
    const logs = new Map<string, Set<string>>();
    const byCategory: SymptomDays = new Map();
    const record = (value: string, labelKey: string): string | null => {
        const key = cycleDateKey(value);
        if (key === null || key < first || key > last) {
            return null;
        }
        const labels = logs.get(key) ?? new Set<string>();
        labels.add(labelKey);
        logs.set(key, labels);
        return key;
    };
    for (const symptom of cycle.symptoms) {
        const date = symptom.intensity > 0 ? record(symptom.date, symptomLabel(symptom.category)) : null;
        if (date !== null) {
            const days = byCategory.get(symptom.category) ?? new Set<string>();
            days.add(date);
            byCategory.set(symptom.category, days);
        }
    }
    recordOtherDays(cycle, record);
    const tracked = logs.size;
    return tracked < MIN_DAYS_FOR_FREQUENCY
        ? { period, tracked, days: previewDays(logs, locale), rows: [] }
        : { period, tracked, days: [], rows: rankSymptoms(byCategory, tracked) };
}

export function nutritionPreview(cycle: CycleResponse, summary: CycleNutritionSummary | null): NutritionPreview | null {
    const enabled = cycle.consents?.some(consent => consent.purpose === CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS && consent.isActive);
    if (enabled !== true || summary?.consentRequired === true) {
        return null;
    }
    if (summary === null) {
        return { key: 'CYCLE_INSIGHTS.NUTRITION_ON' };
    }
    if (!summary.hasEnoughNutritionData) {
        return { key: 'CYCLE_INSIGHTS.NUTRITION_LIMITED' };
    }
    return { key: 'CYCLE_INSIGHTS.NUTRITION_READY', count: summary.daysWithMeals };
}
