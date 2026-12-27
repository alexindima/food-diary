import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../../../assets/i18n/en/app.json';
import ru from '../../../../../../assets/i18n/ru/app.json';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import {
    CYCLE_REPRODUCTIVE_STATE_PERIMENOPAUSE,
    CYCLE_TRACKING_MODE_NO_PERIOD,
    CYCLE_TRACKING_MODE_PERIOD_TRACKING,
    type CyclePredictions,
    type CycleResponse,
    MENSTRUAL_EPISODE_STATUS_CONFIRMED,
    MENSTRUAL_EPISODE_STATUS_INFERRED,
    type MenstrualEpisode,
} from '../../../../shared/models/cycle.data';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { buildCycleOverviewView, buildCyclePredictionView } from '../cycle-tracking-page-lib/cycle-tracking-page.mapper';
import { CycleJournalHeroComponent } from './cycle-journal-hero';

const today = new Date('2026-12-26T00:00:00');
const cycleId = entityId<'cycle-profile'>('test-cycle');
const forecast: CyclePredictions = {
    nextPeriodStartFrom: calendarDate('2026-12-29'),
    nextPeriodStartTo: calendarDate('2027-01-02'),
    completedCycleCount: 6,
    confidence: 'Moderate',
    rationale: '',
};

function episode(start: string, end?: string): MenstrualEpisode {
    return {
        id: entityId<'menstrual-episode'>(start),
        cycleProfileId: cycleId,
        startDate: calendarDate(start),
        endDate: end === undefined ? null : calendarDate(end),
        status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
        excludedFromPredictions: false,
    };
}

type Rendered = {
    fixture: ComponentFixture<CycleJournalHeroComponent>;
    host: HTMLElement;
    button: (name: string) => HTMLButtonElement;
};

function render(overrides: Partial<CycleResponse> = {}, locale: 'ru' | 'en' = 'ru'): Rendered {
    const cycle: CycleResponse = {
        id: cycleId,
        userId: entityId<'user'>('test-user'),
        mode: CYCLE_TRACKING_MODE_PERIOD_TRACKING,
        goal: 0,
        reproductiveState: 0,
        hideFromDashboard: false,
        confidence: 1,
        trackingStartDate: calendarDate('2026-04-01'),
        averageCycleLength: 28,
        averagePeriodLength: 5,
        lutealLength: 14,
        isRegular: true,
        isOnboardingComplete: true,
        showFertilityEstimates: false,
        discreetNotifications: true,
        bleedingEntries: [],
        symptoms: [],
        factors: [],
        fertilitySignals: [],
        menstrualEpisodes: [],
        ...overrides,
    };
    TestBed.configureTestingModule({
        imports: [CycleJournalHeroComponent],
        providers: [provideTranslateTesting({ lang: locale })],
    });
    const copy = locale === 'ru' ? ru : en;
    TestBed.inject(TranslateService).setTranslation(locale, {
        CYCLE_HERO: copy.CYCLE_HERO,
        CYCLE_TRACKING: { SETTINGS_TITLE: copy.CYCLE_TRACKING.SETTINGS_TITLE },
    });
    const fixture = TestBed.createComponent(CycleJournalHeroComponent);
    const host = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('cycle', cycle);
    fixture.componentRef.setInput('overview', buildCycleOverviewView(cycle, locale, today));
    fixture.componentRef.setInput('prediction', buildCyclePredictionView(cycle.predictions ?? null, locale, today));
    fixture.componentRef.setInput('locale', locale);
    fixture.componentRef.setInput('today', today);
    fixture.componentRef.setInput('pending', false);
    fixture.detectChanges();
    function button(name: string): HTMLButtonElement {
        const element = host.querySelector(`.cycle-hero__${name} button`);
        if (!(element instanceof HTMLButtonElement)) {
            throw new Error(`Missing ${name} action`);
        }
        return element;
    }
    return { fixture, host, button };
}

describe('Cycle journal hero actions', () => {
    it.each(['ru', 'en'] as const)('exposes settings and today’s wellbeing as separate dialog actions in %s', locale => {
        const { fixture, host, button } = render({}, locale);
        const copy = locale === 'ru' ? ru : en;
        const settings = vi.fn();
        const note = vi.fn();
        fixture.componentInstance.settingsRequested.subscribe(settings);
        fixture.componentInstance.logDay.subscribe(note);
        expect(button('settings').getAttribute('aria-label')).toBe(copy.CYCLE_TRACKING.SETTINGS_TITLE);
        expect(button('settings').getAttribute('aria-haspopup')).toBe('dialog');
        expect(host.querySelector('[data-tour-id="cycle-tracking-day-log"] button')).toBe(button('note'));
        expect(button('note').textContent).toContain(copy.CYCLE_HERO.WELLBEING);
        expect(button('note').getAttribute('aria-haspopup')).toBe('dialog');
        button('settings').click();
        expect(settings).toHaveBeenCalledOnce();
        expect(note).not.toHaveBeenCalled();
        button('note').click();
        expect(note).toHaveBeenCalledOnce();
        expect(settings).toHaveBeenCalledOnce();
    });
});

describe('Cycle journal hero', () => {
    it('renders the recorded start and a forecast spanning New Year, with access to its history', () => {
        const { fixture, host, button } = render({
            menstrualEpisodes: [episode('2026-12-03T00:00:00Z', '2026-12-07')],
            predictions: forecast,
        });
        expect(host.textContent).toContain('24-й день цикла');
        expect(host.textContent).toContain('Начало · 3 декабря');
        expect(host.textContent).toContain('29 декабря – 2 января');
        expect(host.textContent).toContain('Завершено циклов · 6');
        const forecastRequested = vi.fn();
        fixture.componentInstance.forecastRequested.subscribe(forecastRequested);
        button('forecast-link').click();
        expect(forecastRequested).toHaveBeenCalledOnce();
    });

    it('offers an optional first date without counting days from onboarding', () => {
        const { fixture, host, button } = render({}, 'en');
        expect(host.textContent).toContain('When did your period start?');
        expect(host.textContent).toContain('More entries needed');
        const start = vi.fn();
        const note = vi.fn();
        fixture.componentInstance.startPeriod.subscribe(start);
        fixture.componentInstance.logDay.subscribe(note);
        button('period').click();
        button('note').click();
        expect(start).toHaveBeenCalledOnce();
        expect(note).toHaveBeenCalledOnce();
        fixture.componentRef.setInput('pending', true);
        fixture.detectChanges();
        expect(button('period').disabled).toBe(true);
        expect(button('note').disabled).toBe(true);
        expect(button('settings').disabled).toBe(false);
        fixture.componentRef.setInput('settingsPending', true);
        fixture.detectChanges();
        expect(button('settings').disabled).toBe(true);
    });

    it('offers review instead of declaring a period over when the recorded range ends today', () => {
        const { host, button, fixture } = render({ menstrualEpisodes: [episode('2026-12-26', '2026-12-26')] });
        expect(host.textContent).toContain('Есть отметка за сегодня');
        const history = vi.fn();
        fixture.componentInstance.historyRequested.subscribe(history);
        button('history-link').click();
        expect(history).toHaveBeenCalledOnce();
    });

    it('offers the latest confirmed, open start within the shortcut window without assuming ongoing bleeding', () => {
        const recent = episode('2026-12-13');
        const { fixture, button } = render({ menstrualEpisodes: [episode('2026-12-10'), recent, episode('2026-12-27')] });
        expect(button('period').textContent).toContain('Последний день месячных');
        const end = vi.fn();
        fixture.componentInstance.endPeriod.subscribe(end);
        button('period').click();
        expect(end).toHaveBeenCalledExactlyOnceWith(recent);
    });

    it.each([
        [episode('2026-12-12')],
        [episode('2026-12-13'), episode('2026-12-14', '2026-12-16')],
        [{ ...episode('2026-12-24'), status: MENSTRUAL_EPISODE_STATUS_INFERRED }],
    ])('does not end an old, superseded or inferred start', (...episodes) => {
        expect(render({ menstrualEpisodes: episodes }).button('period').textContent).toContain('Начались месячные');
    });

    it('uses the last recorded date instead of a speculative day number after a long break', () => {
        const { host, button } = render({ menstrualEpisodes: [episode('2026-04-01')] });
        expect(host.textContent).toContain('Последнее отмеченное начало');
        expect(host.textContent).not.toContain('день цикла');
        expect(button('period').textContent).toContain('Отметить начало');
        expect(host.textContent).toContain('История месячных');
    });

    it('keeps wellbeing available without showing cycle days or start dates when periods are not tracked', () => {
        const { host, button } = render({
            mode: CYCLE_TRACKING_MODE_NO_PERIOD,
            menstrualEpisodes: [episode('2026-12-25')],
            predictions: forecast,
        });
        expect(host.textContent).toContain('На паузе');
        expect(host.textContent).not.toContain('29 декабря');
        expect(host.querySelector('.cycle-hero__period')).toBeNull();
        expect(button('note').disabled).toBe(false);
    });
});

it('reports a same-year range without claiming completed cycles and blocks pending edits', () => {
    const { fixture } = render({
        reproductiveState: CYCLE_REPRODUCTIVE_STATE_PERIMENOPAUSE,
        menstrualEpisodes: [episode('2026-12-03', '2026-12-07')],
        predictions: { ...forecast, completedCycleCount: 0, nextPeriodStartTo: calendarDate('2026-12-31') },
    });
    const view = fixture.componentInstance['view']();
    expect(view.forecast.hint).toBe('CYCLE_HERO.BY_HISTORY');
    expect(view.params.range).toContain('29');
    expect(view.params.range).toContain('31');
    const start = vi.fn();
    fixture.componentInstance.startPeriod.subscribe(start);
    fixture.componentRef.setInput('pending', true);
    fixture.componentInstance['recordPeriod']();
    expect(start).not.toHaveBeenCalled();
});
