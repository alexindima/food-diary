import {
    calculateCycleDayNumber,
    cycleDateKey,
    isCycleHistoryGap,
    resolveCyclePredictionRange,
    resolveCycleStartDateKey,
} from '../../../../shared/lib/cycle-calendar.utils';
import { getCycleFactorLabelKey, getCycleModeLabelKey } from '../../../../shared/lib/cycle-labels';
import { formatDateInputValue, formatDateValue } from '../../../../shared/lib/local-date.utils';
import {
    BLEEDING_TYPE_BLEEDING,
    BLEEDING_TYPE_SPOTTING,
    type BleedingEntry,
    CYCLE_FLOW_HEAVY,
    CYCLE_FLOW_LIGHT,
    CYCLE_FLOW_MEDIUM,
    CYCLE_FLOW_NONE,
    type CycleFactor,
    type CycleNutritionSummary,
    type CyclePredictions,
    type CycleResponse,
    type CycleSymptomEntry,
    type FertilitySignal,
    MENSTRUAL_EPISODE_STATUS_CONFIRMED,
    type MenstrualEpisode,
    OVULATION_TEST_RESULT_NEGATIVE,
    OVULATION_TEST_RESULT_POSITIVE,
} from '../../../../shared/models/cycle.data';
import { getCycleFactorStatus } from '../../lib/cycle-factor-status.utils';
import { CYCLE_SYMPTOM_FIELDS, CYCLE_SYMPTOM_FIELDS_BY_KEY } from '../../lib/cycle-tracking.config';
import { DEFAULT_DAY_ACCENT_COLOR, PERIOD_DAY_ACCENT_COLOR } from './cycle-tracking-page.config';
import type {
    CycleActiveFactorViewModel,
    CycleDayBleedingSummaryViewModel,
    CycleDayCarePromptViewModel,
    CycleDaySignalItemViewModel,
    CycleDaySymptomSummaryViewModel,
    CycleDayViewModel,
    CycleFactorListItemViewModel,
    CycleNutritionSummaryViewModel,
    CycleObservationsViewModel,
    CycleOverviewDayViewModel,
    CycleOverviewViewModel,
    CyclePredictionViewModel,
    CycleSummaryItemViewModel,
    CycleViewModel,
} from './cycle-tracking-page.types';

const FULL_DATE_OPTIONS: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
const SHORT_DATE_OPTIONS: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
const UTC_TIME_ZONE: Intl.DateTimeFormatOptions['timeZone'] = 'UTC';
const ISO_DATE_KEY_LENGTH = 10;
const MS_PER_DAY = 86_400_000;
const OVERVIEW_DAY_RADIUS = 5;
const PROLONGED_BLEEDING_DAYS = 8;
const SEVERE_PAIN_THRESHOLD = 8;
const OBSERVATION_MINIMUM_TRACKED_DAYS = 3;
const HISTORY_SYMPTOM_LIMIT = 4;
const MILD_MAX_INTENSITY = 3;
const MODERATE_MAX_INTENSITY = 6;
const SUMMARY_ACCENTS = [
    'var(--fd-color-purple-500)',
    'var(--fd-color-sky-500)',
    'var(--fd-color-teal-500)',
    'var(--fd-color-green-500)',
    'var(--fd-color-orange-500)',
    'var(--fd-color-primary-500)',
] as const;

export function buildCycleCurrentView(cycle: CycleResponse | null, locale: string): CycleViewModel | null {
    if (cycle === null) {
        return null;
    }

    return {
        cycle,
        trackingStartDateLabel: formatCycleDate(cycle.trackingStartDate, locale, FULL_DATE_OPTIONS),
        summaryItems: buildCycleSummaryItems(cycle, locale),
        activeFactorItems: buildActiveFactorItems(cycle.factors, locale),
    };
}

export function buildCycleCalendarEntries(cycle: CycleResponse): {
    bleeding: Set<string>;
    records: Set<string>;
    confirmed: Array<{ start: string; end: string }>;
} {
    const bleeding = new Set(
        cycle.bleedingEntries
            .filter(entry => entry.type === BLEEDING_TYPE_BLEEDING && entry.flow !== CYCLE_FLOW_NONE)
            .map(entry => toDateKey(entry.date)),
    );
    const records = new Set([
        ...cycle.bleedingEntries.map(entry => toDateKey(entry.date)),
        ...cycle.symptoms.map(entry => toDateKey(entry.date)),
        ...cycle.fertilitySignals.map(entry => toDateKey(entry.date)),
        ...(cycle.dayNotes ?? []).map(entry => toDateKey(entry.date)),
    ]);
    const confirmed: Array<{ start: string; end: string }> = [];
    for (const episode of cycle.menstrualEpisodes ?? []) {
        if (episode.status === MENSTRUAL_EPISODE_STATUS_CONFIRMED) {
            const start = cycleDateKey(episode.startDate);
            const end = cycleDateKey(episode.endDate) ?? start;
            if (start !== null && end !== null && end >= start) {
                confirmed.push({ start, end });
            }
        }
    }
    return { bleeding, records, confirmed };
}

export function buildCycleOverviewView(
    cycle: CycleResponse | null,
    locale: string,
    today = new Date(),
    selected = today,
): CycleOverviewViewModel | null {
    if (cycle === null) {
        return null;
    }

    const todayDateKey = toLocalDateKey(today);
    const selectedDateKey = toLocalDateKey(selected);
    const prediction = resolveCyclePredictionRange(cycle.predictions);
    const { bleeding, records, confirmed } = buildCycleCalendarEntries(cycle);
    const hasEntry = (key: string): boolean =>
        bleeding.has(key) || records.has(key) || confirmed.some(range => range.start <= key && key <= range.end);
    const lastStart = resolveCycleStartDateKey(cycle, selectedDateKey);
    const gap = isCycleHistoryGap(lastStart, selectedDateKey, prediction);
    const days = overviewWeek(cycle, selected, { locale, todayDateKey, prediction }, { bleeding, records, confirmed });

    return {
        dateKey: selectedDateKey,
        isToday: selectedDateKey === todayDateKey,
        dateLabel: new Intl.DateTimeFormat(locale, {
            weekday: selectedDateKey === todayDateKey ? undefined : 'long',
            day: 'numeric',
            month: 'long',
        }).format(selected),
        monthLabel: new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(selected),
        cycleDayNumber: gap ? null : calculateCycleDayNumber(lastStart, selectedDateKey),
        ...(gap && lastStart !== null ? { lastStartLabel: formatCycleDate(lastStart, locale, FULL_DATE_OPTIONS) } : {}),
        hasEntry: hasEntry(selectedDateKey),
        days,
    };
}

function overviewWeek(
    cycle: CycleResponse,
    selected: Date,
    context: { locale: string; todayDateKey: string; prediction: ReturnType<typeof resolveCyclePredictionRange> },
    entries: ReturnType<typeof buildCycleCalendarEntries>,
): CycleOverviewDayViewModel[] {
    const { bleeding, records, confirmed } = entries;
    const { locale, todayDateKey, prediction } = context;
    const days: CycleOverviewDayViewModel[] = [];

    for (let offset = -OVERVIEW_DAY_RADIUS; offset <= OVERVIEW_DAY_RADIUS; offset += 1) {
        const date = new Date(selected);
        date.setDate(date.getDate() + offset);
        const dateKey = toLocalDateKey(date);
        const inPeriod = bleeding.has(dateKey) || confirmed.some(range => range.start <= dateKey && dateKey <= range.end);
        days.push({
            dateKey,
            weekdayLabel: new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date),
            dayLabel: new Intl.DateTimeFormat(locale, { day: 'numeric' }).format(date),
            cycleDayNumber: dateKey > todayDateKey ? null : calculateCycleDayNumber(resolveCycleStartDateKey(cycle, dateKey), dateKey),
            isToday: dateKey === todayDateKey,
            isFuture: dateKey > todayDateKey,
            isBleeding: inPeriod,
            isPredictedPeriod: !inPeriod && isForecastDate(prediction, todayDateKey, dateKey),
            isTracked: inPeriod || records.has(dateKey),
        });
    }

    return days;
}

function isForecastDate(range: ReturnType<typeof resolveCyclePredictionRange>, today: string, date: string): boolean {
    return range !== null && range.end >= today && date >= range.start && date <= range.end;
}

export function buildCyclePredictionView(
    prediction: CyclePredictions | null,
    locale: string,
    today = new Date(),
): CyclePredictionViewModel | null {
    if (prediction === null) {
        return null;
    }

    return {
        prediction,
        ...buildPredictionRanges(prediction, locale, toLocalDateKey(today)),
        consistencyKey: getPatternKey(prediction.patternConsistency),
        dataSufficiencyKey: getDataSufficiencyKey(prediction.dataSufficiency),
        completedCycleCount: prediction.completedCycleCount ?? 0,
        usedEpisodeCount: prediction.usedEpisodeCount ?? 0,
        excludedEpisodeCount: prediction.excludedEpisodeCount ?? 0,
        explanationKey: 'CYCLE_TRACKING.PREDICTION_EXPLANATION',
        calibrationSampleCount: prediction.calibrationSampleCount ?? 0,
        historicalCoveragePercent: prediction.historicalCoveragePercent ?? null,
        meanAbsoluteErrorDays: prediction.meanAbsoluteErrorDays ?? null,
    };
}

function buildPredictionRanges(
    prediction: CyclePredictions,
    locale: string,
    todayKey: string,
): Pick<CyclePredictionViewModel, 'nextPeriodRangeLabel' | 'ovulationRangeLabel' | 'hasPredictionRanges' | 'limitedReasonKey'> {
    const period = resolveCyclePredictionRange(prediction);
    if (period === null || period.end < todayKey) {
        return {
            nextPeriodRangeLabel: '',
            ovulationRangeLabel: '',
            hasPredictionRanges: false,
            limitedReasonKey: period === null ? getLimitedReasonKey(prediction) : 'CYCLE_TRACKING.PREDICTIONS_EXPIRED',
        };
    }
    return {
        nextPeriodRangeLabel: formatRange(period.start, period.end, locale),
        ovulationRangeLabel: formatRange(prediction.ovulationFrom, prediction.ovulationTo, locale),
        hasPredictionRanges: true,
        limitedReasonKey: null,
    };
}

function getLimitedReasonKey(prediction: CyclePredictions): string {
    const reasons = prediction.reasonCodes ?? [];
    if (reasons.includes('prediction_paused_by_state')) {
        return 'CYCLE_TRACKING.PREDICTIONS_PAUSED';
    }
    if (reasons.includes('ambiguous_episode_history')) {
        return 'CYCLE_TRACKING.PREDICTIONS_AMBIGUOUS';
    }
    return reasons.includes('insufficient_completed_cycles') ? 'CYCLE_TRACKING.PREDICTIONS_LEARNING' : 'CYCLE_TRACKING.PREDICTIONS_LIMITED';
}

function getPatternKey(value: string | undefined): string | null {
    if (value === 'Limited') {
        return 'CYCLE_TRACKING.LENGTHS_VARY';
    }
    return value === 'Consistent' ? 'CYCLE_TRACKING.LENGTHS_SIMILAR' : null;
}

function getDataSufficiencyKey(value: string | undefined): string {
    switch (value) {
        case 'Established': {
            return 'CYCLE_TRACKING.SUFFICIENCY_ESTABLISHED';
        }
        case 'Limited': {
            return 'CYCLE_TRACKING.SUFFICIENCY_LIMITED';
        }
        case 'Insufficient': {
            return 'CYCLE_TRACKING.SUFFICIENCY_INSUFFICIENT';
        }
        case undefined: {
            return 'CYCLE_TRACKING.SUFFICIENCY_UNAVAILABLE';
        }
        default: {
            return 'CYCLE_TRACKING.SUFFICIENCY_UNAVAILABLE';
        }
    }
}

export function buildCycleNutritionSummaryView(
    summary: CycleNutritionSummary | null,
    locale: string,
): CycleNutritionSummaryViewModel | null {
    if (summary === null) {
        return null;
    }

    const numberFormatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    const limitedLabel = '\u2014';
    const formatComparison = (value: number): string => (summary.hasEnoughNutritionData ? numberFormatter.format(value) : limitedLabel);

    return {
        summary,
        dateFromLabel: formatCycleDate(summary.dateFrom, locale, FULL_DATE_OPTIONS, UTC_TIME_ZONE),
        dateToLabel: formatCycleDate(summary.dateTo, locale, FULL_DATE_OPTIONS, UTC_TIME_ZONE),
        hasEnoughData: summary.hasEnoughNutritionData,
        consentRequired: summary.consentRequired ?? false,
        completedCyclesAnalyzed: summary.completedCyclesAnalyzed ?? 0,
        comparableCycles: summary.comparableCycles ?? 0,
        bleedingCaloriesLabel: formatComparison(summary.averageCaloriesOnBleedingDays),
        nonBleedingCaloriesLabel: formatComparison(summary.averageCaloriesOnNonBleedingCycleDays),
        bleedingFiberLabel: formatComparison(summary.averageFiberOnBleedingDays),
        nonBleedingFiberLabel: formatComparison(summary.averageFiberOnNonBleedingCycleDays),
        painImpactLabel: formatComparison(summary.averagePainImpactOnDaysWithMeals),
    };
}

function resolveDayNotes(
    notes: Array<{ date: string; notes: string }>,
    dateKey: string,
    bleeding: BleedingEntry[],
    fertility: FertilitySignal | null,
): string | null {
    return (
        notes.find(note => toDateKey(note.date) === dateKey)?.notes ??
        bleeding.find(entry => entry.notes !== null && entry.notes !== undefined)?.notes ??
        fertility?.notes ??
        null
    );
}

export function confirmedPeriodLabel(episodes: MenstrualEpisode[], date: string | null, locale: string): string | null {
    if (date === null) {
        return null;
    }
    const key = toDateKey(date);
    const period = episodes.find(
        episode =>
            episode.status === MENSTRUAL_EPISODE_STATUS_CONFIRMED &&
            toDateKey(episode.startDate) <= key &&
            key <= toDateKey(episode.endDate ?? episode.startDate),
    );
    return period === undefined ? null : formatRange(period.startDate, period.endDate, locale);
}

function indexDailyEntries<T extends { date: string }>(entries: T[]): Map<string, T[]> {
    const result = new Map<string, T[]>();
    for (const entry of entries) {
        const key = toDateKey(entry.date);
        const items = result.get(key);
        if (items === undefined) {
            result.set(key, [entry]);
        } else {
            items.push(entry);
        }
    }
    return result;
}

export function buildCycleDayItems(
    bleedingEntries: BleedingEntry[],
    symptoms: CycleSymptomEntry[],
    fertilitySignals: FertilitySignal[],
    localeOrOptions: string | { locale: string; menstrualEpisodes: MenstrualEpisode[]; dayNotes?: Array<{ date: string; notes: string }> },
): CycleDayViewModel[] {
    const locale = typeof localeOrOptions === 'string' ? localeOrOptions : localeOrOptions.locale;
    const menstrualEpisodes = typeof localeOrOptions === 'string' ? [] : localeOrOptions.menstrualEpisodes;
    const dayNotes = typeof localeOrOptions === 'string' ? [] : (localeOrOptions.dayNotes ?? []);
    const activeSymptoms = symptoms.filter(symptom => symptom.intensity > 0);
    const bleedingByDay = indexDailyEntries(bleedingEntries);
    const symptomsByDay = indexDailyEntries(activeSymptoms);
    const fertilityByDay = indexDailyEntries(fertilitySignals);
    const notesByDay = indexDailyEntries(dayNotes);
    const dailyDates = new Map(
        [...bleedingEntries, ...activeSymptoms, ...fertilitySignals, ...dayNotes].map(entry => [toDateKey(entry.date), entry.date]),
    );
    const confirmedStarts = menstrualEpisodes.filter(episode => episode.status === MENSTRUAL_EPISODE_STATUS_CONFIRMED);
    const dates = new Map<string, string>(confirmedStarts.map(episode => [toDateKey(episode.startDate), episode.startDate]));
    for (const [key, date] of dailyDates) {
        dates.set(key, date);
    }

    const bleedingStreakByDate = buildBleedingStreakByDate(bleedingEntries);
    return [...dates]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([dateKey, date]) => {
            const dayBleeding = bleedingByDay.get(dateKey) ?? [];
            const fertilitySignal = fertilityByDay.get(dateKey)?.[0] ?? null;
            const hasBleeding = dayBleeding.some(entry => entry.type === BLEEDING_TYPE_BLEEDING);
            const daySymptoms = symptomsByDay.get(dateKey) ?? [];
            const symptomSummaryItems = buildSymptomSummaryItems(daySymptoms);
            const startEpisode = menstrualEpisodes.find(episode => toDateKey(episode.startDate) === dateKey);
            const periodLabel = confirmedPeriodLabel(confirmedStarts, dateKey, locale);
            return {
                date,
                dateLabel: formatCycleDate(date, locale, FULL_DATE_OPTIONS),
                bleedingEntries: dayBleeding,
                symptoms: daySymptoms,
                bleedingSummaryItems: buildBleedingSummaryItems(dayBleeding),
                symptomSummaryItems: symptomSummaryItems.slice(0, HISTORY_SYMPTOM_LIMIT),
                additionalSymptomCount: Math.max(0, symptomSummaryItems.length - HISTORY_SYMPTOM_LIMIT),
                fertilitySignal,
                fertilitySignalItems: buildFertilitySignalItems(fertilitySignal),
                carePromptItems: buildCarePromptItems(dayBleeding, daySymptoms, bleedingStreakByDate.get(dateKey) ?? 0),
                notes: resolveDayNotes(notesByDay.get(dateKey) ?? [], dateKey, dayBleeding, fertilitySignal),
                episodeOnly: !dailyDates.has(dateKey),
                confirmedPeriodLabel: periodLabel,
                accentColor: hasBleeding || periodLabel !== null ? PERIOD_DAY_ACCENT_COLOR : DEFAULT_DAY_ACCENT_COLOR,
                badgeLabelKey: getDayBadgeLabelKey(dayBleeding),
                isPeriodStart: startEpisode !== undefined,
                isPeriodStartConfirmed: startEpisode?.status === MENSTRUAL_EPISODE_STATUS_CONFIRMED,
            };
        });
}

export function buildCycleObservationsView(dayItems: CycleDayViewModel[]): CycleObservationsViewModel {
    const trackedDayCount = dayItems.filter(day => day.episodeOnly !== true).length;
    const activeSymptoms = dayItems.flatMap(day => day.symptoms).filter(symptom => symptom.intensity > 0);
    const groupedSymptoms = new Map<number, { labelKey: string; loggedDayCount: number; totalIntensity: number }>();

    for (const symptom of activeSymptoms) {
        const labelKey = getSymptomLabelKey(symptom.category);
        const current = groupedSymptoms.get(symptom.category) ?? { labelKey, loggedDayCount: 0, totalIntensity: 0 };
        groupedSymptoms.set(symptom.category, {
            labelKey,
            loggedDayCount: current.loggedDayCount + 1,
            totalIntensity: current.totalIntensity + symptom.intensity,
        });
    }

    const topSymptomEntry = [...groupedSymptoms.entries()]
        .sort(([leftCategory, left], [rightCategory, right]) => {
            const countDifference = right.loggedDayCount - left.loggedDayCount;
            if (countDifference !== 0) {
                return countDifference;
            }

            const leftAverage = left.totalIntensity / left.loggedDayCount;
            const rightAverage = right.totalIntensity / right.loggedDayCount;
            const averageDifference = rightAverage - leftAverage;
            return averageDifference !== 0 ? averageDifference : leftCategory - rightCategory;
        })
        .at(0)?.[1];

    return {
        hasEnoughData: trackedDayCount >= OBSERVATION_MINIMUM_TRACKED_DAYS,
        trackedDayCount,
        bleedingDayCount: dayItems.filter(day => day.bleedingEntries.length > 0).length,
        activeSymptomRecordCount: activeSymptoms.length,
        topSymptom:
            topSymptomEntry === undefined
                ? null
                : {
                      labelKey: topSymptomEntry.labelKey,
                      loggedDayCount: topSymptomEntry.loggedDayCount,
                      severityKey: getIntensitySeverityKey(topSymptomEntry.totalIntensity / topSymptomEntry.loggedDayCount),
                  },
    };
}

function buildBleedingSummaryItems(entries: BleedingEntry[]): CycleDayBleedingSummaryViewModel[] {
    return entries.map(entry => ({
        id: entry.id,
        typeLabelKey:
            entry.type === BLEEDING_TYPE_SPOTTING ? 'CYCLE_TRACKING.BLEEDING_TYPE_SPOTTING' : 'CYCLE_TRACKING.BLEEDING_TYPE_BLEEDING',
        flowLabelKey: getFlowLabelKey(entry.flow),
        painSeverityKey:
            entry.painImpact !== null && entry.painImpact !== undefined && entry.painImpact > 0
                ? getIntensitySeverityKey(entry.painImpact)
                : null,
    }));
}

function buildSymptomSummaryItems(symptoms: CycleSymptomEntry[]): CycleDaySymptomSummaryViewModel[] {
    return [...symptoms]
        .sort((left, right) => {
            const intensityDifference = right.intensity - left.intensity;
            return intensityDifference !== 0 ? intensityDifference : left.category - right.category;
        })
        .map(symptom => ({
            id: symptom.id,
            labelKey: getSymptomLabelKey(symptom.category),
            severityKey: getIntensitySeverityKey(symptom.intensity),
        }));
}

function getDayBadgeLabelKey(entries: BleedingEntry[]): string {
    if (entries.some(entry => entry.type === BLEEDING_TYPE_BLEEDING)) {
        return 'CYCLE_TRACKING.BADGE_PERIOD';
    }

    if (entries.some(entry => entry.type === BLEEDING_TYPE_SPOTTING)) {
        return 'CYCLE_TRACKING.BADGE_SPOTTING';
    }

    return 'CYCLE_TRACKING.BADGE_TRACKED';
}

function getSymptomLabelKey(category: CycleSymptomEntry['category']): string {
    return CYCLE_SYMPTOM_FIELDS.find(field => field.category === category)?.labelKey ?? 'CYCLE_TRACKING.SYMPTOM_OTHER';
}

function getFlowLabelKey(flow: BleedingEntry['flow']): string | null {
    switch (flow) {
        case CYCLE_FLOW_LIGHT: {
            return 'CYCLE_TRACKING.FLOW_LIGHT';
        }
        case CYCLE_FLOW_MEDIUM: {
            return 'CYCLE_TRACKING.FLOW_MEDIUM';
        }
        case CYCLE_FLOW_HEAVY: {
            return 'CYCLE_TRACKING.FLOW_HEAVY';
        }
        case CYCLE_FLOW_NONE: {
            return null;
        }
    }
}

function getIntensitySeverityKey(value: number): string {
    if (value <= MILD_MAX_INTENSITY) {
        return 'CYCLE_TRACKING.SEVERITY_MILD';
    }

    if (value <= MODERATE_MAX_INTENSITY) {
        return 'CYCLE_TRACKING.SEVERITY_MODERATE';
    }

    return 'CYCLE_TRACKING.SEVERITY_STRONG';
}

function buildCarePromptItems(
    bleedingEntries: BleedingEntry[],
    symptoms: CycleSymptomEntry[],
    bleedingStreakDays: number,
): CycleDayCarePromptViewModel[] {
    const prompts: CycleDayCarePromptViewModel[] = [];
    if (
        symptoms.some(
            symptom => symptom.category === CYCLE_SYMPTOM_FIELDS_BY_KEY.pain.category && symptom.intensity >= SEVERE_PAIN_THRESHOLD,
        ) ||
        bleedingEntries.some(
            entry => entry.painImpact !== null && entry.painImpact !== undefined && entry.painImpact >= SEVERE_PAIN_THRESHOLD,
        )
    ) {
        prompts.push({ id: 'severe-pain', textKey: 'CYCLE_TRACKING.CARE_SEVERE_PAIN' });
    }

    if (bleedingEntries.some(entry => entry.flow === CYCLE_FLOW_HEAVY)) {
        prompts.push({ id: 'heavy-flow', textKey: 'CYCLE_TRACKING.CARE_HEAVY_FLOW' });
    }

    if (bleedingStreakDays >= PROLONGED_BLEEDING_DAYS) {
        prompts.push({ id: 'prolonged-bleeding', textKey: 'CYCLE_TRACKING.CARE_PROLONGED_BLEEDING' });
    }

    return prompts;
}

function buildBleedingStreakByDate(bleedingEntries: BleedingEntry[]): Map<string, number> {
    const bleedingDateKeys = [
        ...new Set(bleedingEntries.filter(entry => entry.type === BLEEDING_TYPE_BLEEDING).map(entry => toDateKey(entry.date))),
    ]
        .filter(dateKey => dateKey.length > 0)
        .sort();
    const streakByDate = new Map<string, number>();
    let previousTime: number | null = null;
    let streak = 0;

    for (const dateKey of bleedingDateKeys) {
        const time = Date.parse(`${dateKey}T00:00:00.000Z`);
        if (Number.isNaN(time)) {
            streakByDate.set(dateKey, 1);
            previousTime = null;
            streak = 0;
            continue;
        }

        streak = previousTime !== null && time - previousTime === MS_PER_DAY ? streak + 1 : 1;
        streakByDate.set(dateKey, streak);
        previousTime = time;
    }

    return streakByDate;
}

export function buildCycleFactorItems(
    factors: CycleFactor[],
    locale: string,
    today = formatDateInputValue(new Date()),
): CycleFactorListItemViewModel[] {
    return [...factors]
        .sort((a, b) => b.startDate.localeCompare(a.startDate))
        .map(factor => {
            return {
                id: factor.id,
                labelKey: getCycleFactorLabelKey(factor.type),
                dateRangeLabel: formatFactorDateRange(factor, locale),
                ...getCycleFactorStatus(factor, today),
            };
        });
}

function buildFertilitySignalItems(signal: FertilitySignal | null): CycleDaySignalItemViewModel[] {
    if (signal === null) {
        return [];
    }

    const items: CycleDaySignalItemViewModel[] = [];
    if (signal.basalBodyTemperatureCelsius !== null && signal.basalBodyTemperatureCelsius !== undefined) {
        items.push({
            textKey: 'CYCLE_TRACKING.BBT_SUMMARY',
            params: { value: signal.basalBodyTemperatureCelsius.toFixed(2) },
        });
    }

    if (signal.ovulationTestResult === OVULATION_TEST_RESULT_POSITIVE) {
        items.push({
            textKey: 'CYCLE_TRACKING.OVULATION_TEST_POSITIVE_SUMMARY',
        });
    }

    if (signal.ovulationTestResult === OVULATION_TEST_RESULT_NEGATIVE) {
        items.push({
            textKey: 'CYCLE_TRACKING.OVULATION_TEST_NEGATIVE_SUMMARY',
        });
    }

    if (signal.cervicalFluid !== null && signal.cervicalFluid !== undefined && signal.cervicalFluid.trim().length > 0) {
        items.push({
            textKey: 'CYCLE_TRACKING.CERVICAL_FLUID_SUMMARY',
            params: { value: signal.cervicalFluid },
        });
    }

    if (signal.hadSex === true) {
        items.push({
            textKey: 'CYCLE_TRACKING.HAD_SEX',
        });
    }

    return items;
}

function buildCycleSummaryItems(cycle: CycleResponse, locale: string): CycleSummaryItemViewModel[] {
    return [
        {
            labelKey: 'CYCLE_TRACKING.STARTED',
            valueKey: 'CYCLE_TRACKING.STARTED_SUMMARY',
            params: { value: formatCycleDate(cycle.trackingStartDate, locale, FULL_DATE_OPTIONS) },
            accentColor: SUMMARY_ACCENTS[0],
        },
        {
            labelKey: 'CYCLE_TRACKING.MODE',
            valueKey: getCycleModeLabelKey(cycle.mode),
            accentColor: SUMMARY_ACCENTS[1],
        },
        {
            labelKey: 'CYCLE_TRACKING.AVG_LENGTH',
            valueKey: 'CYCLE_TRACKING.LENGTH_DAYS_SUMMARY',
            params: { value: cycle.averageCycleLength },
            accentColor: SUMMARY_ACCENTS[2],
        },
        {
            labelKey: 'CYCLE_TRACKING.LUTEAL_LENGTH',
            valueKey: 'CYCLE_TRACKING.LENGTH_DAYS_SUMMARY',
            params: { value: cycle.lutealLength },
            accentColor: SUMMARY_ACCENTS[3],
        },
        {
            labelKey: 'CYCLE_TRACKING.REGULARITY',
            valueKey: cycle.isRegular ? 'CYCLE_TRACKING.REGULARITY_REGULAR' : 'CYCLE_TRACKING.REGULARITY_IRREGULAR',
            accentColor: SUMMARY_ACCENTS[4],
        },
        {
            labelKey: 'CYCLE_TRACKING.FERTILITY_ESTIMATES',
            valueKey: cycle.showFertilityEstimates ? 'CYCLE_TRACKING.ENABLED' : 'CYCLE_TRACKING.DISABLED',
            accentColor: SUMMARY_ACCENTS[5],
        },
    ];
}

function buildActiveFactorItems(factors: CycleFactor[], locale: string): CycleActiveFactorViewModel[] {
    return factors
        .filter(factor => factor.endDate === null || factor.endDate === undefined)
        .sort((a, b) => b.startDate.localeCompare(a.startDate))
        .map(factor => ({
            id: factor.id,
            labelKey: getCycleFactorLabelKey(factor.type),
            startDateLabel: formatCycleDate(factor.startDate, locale, SHORT_DATE_OPTIONS, UTC_TIME_ZONE),
        }));
}

function formatFactorDateRange(factor: CycleFactor, locale: string): string {
    return formatRange(factor.startDate, factor.endDate, locale);
}

function toDateKey(value: string): string {
    const calendarDateMatch = /^\d{4}-\d{2}-\d{2}/.exec(value);
    if (calendarDateMatch !== null) {
        return calendarDateMatch[0];
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return value;
    }

    return toLocalDateKey(date).slice(0, ISO_DATE_KEY_LENGTH);
}

function toLocalDateKey(value: Date): string {
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${month}-${day}`;
}

function formatRange(from: string | null | undefined, to: string | null | undefined, locale: string): string {
    const fromLabel = formatCycleDate(from, locale, SHORT_DATE_OPTIONS, UTC_TIME_ZONE);
    const toLabel = formatCycleDate(to, locale, SHORT_DATE_OPTIONS, UTC_TIME_ZONE);
    if (fromLabel.length === 0) {
        return toLabel;
    }

    if (fromLabel === toLabel || toLabel.length === 0) {
        return fromLabel;
    }

    return `${fromLabel} - ${toLabel}`;
}

function formatCycleDate(
    value: string | null | undefined,
    locale: string,
    options: Intl.DateTimeFormatOptions,
    timeZone: Intl.DateTimeFormatOptions['timeZone'] = UTC_TIME_ZONE,
): string {
    return (
        formatDateValue(value, locale, {
            ...options,
            timeZone,
        }) ??
        value ??
        ''
    );
}
