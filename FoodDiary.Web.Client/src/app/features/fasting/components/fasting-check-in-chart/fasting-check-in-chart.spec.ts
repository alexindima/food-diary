import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { FdUiLineChartComponent } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';
import { assert, beforeEach, describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { LocalizationService } from '../../../../shared/i18n/localization.service';
import type { FastingCheckIn } from '../../../../shared/models/fasting.data';
import { FastingCheckInChartComponent } from './fasting-check-in-chart';

const EARLIER_HUNGER_LEVEL = 2;
const EARLIER_ENERGY_LEVEL = 4;
const EARLIER_MOOD_LEVEL = 3;
const LATER_HUNGER_LEVEL = 3;
const LATER_ENERGY_LEVEL = 2;
const LATER_MOOD_LEVEL = 4;
const CHECK_IN_METRIC_COUNT = 3;
const QUARTER_POSITION = 0.25;

beforeEach(async () => {
    await TestBed.configureTestingModule({
        imports: [FastingCheckInChartComponent],
        providers: [
            provideTranslateTesting(),
            {
                provide: LocalizationService,
                useValue: { getCurrentLanguage: (): string => TestBed.inject(TranslateService).getCurrentLang() ?? 'en' },
            },
        ],
    }).compileComponents();
});

describe('FastingCheckInChartComponent', () => {
    it('renders empty series when there are no check-ins', () => {
        const series = lineChart(renderCheckIns([])).series();
        expect(series.map(item => item.points)).toEqual([[], [], []]);
    });

    it('sorts check-ins and renders hunger, energy, and mood in one series collection', () => {
        const fixture = renderCheckIns(createCheckIns());
        const series = lineChart(fixture).series();

        expect(series).toHaveLength(CHECK_IN_METRIC_COUNT);
        expect(series.map(item => item.label)).toEqual(['FASTING.CHECK_IN.HUNGER', 'FASTING.CHECK_IN.ENERGY', 'FASTING.CHECK_IN.MOOD']);
        expect(series[0]?.points.map(point => point.value)).toEqual([EARLIER_HUNGER_LEVEL, LATER_HUNGER_LEVEL]);
        expect(series[1]?.points.map(point => point.value)).toEqual([EARLIER_ENERGY_LEVEL, LATER_ENERGY_LEVEL]);
        expect(series[2]?.points.map(point => point.value)).toEqual([EARLIER_MOOD_LEVEL, LATER_MOOD_LEVEL]);
    });

    it('adds dates only across local midnight and uses the profile time zone for both labels', async () => {
        await firstValueFrom(TestBed.inject(TranslateService).use('en'));
        const fixture = renderCheckIns([createCheckIn('2026-04-12T20:30:00Z'), createCheckIn('2026-04-12T21:15:00Z')]);
        fixture.componentRef.setInput('timeZone', 'Europe/Moscow');
        fixture.detectChanges();
        const chart = lineChart(fixture);
        expect(chart.series()[0]?.points.map(point => point.label)).toEqual(['23:30\nApr 12', '00:15\nApr 13']);

        fixture.componentRef.setInput('timeZone', 'UTC');
        fixture.detectChanges();
        expect(chart.series()[0]?.points.map(point => point.label)).toEqual(['20:30', '21:15']);
    });

    it('leaves missing ratings as gaps while keeping the recorded values at that instant', () => {
        const fixture = renderCheckIns([
            createCheckIn('2026-04-12T11:00:00Z'),
            { ...createCheckIn('2026-04-12T11:30:00Z'), hungerLevel: 0, moodLevel: 0 },
            createCheckIn('2026-04-12T12:00:00Z'),
        ]);
        const chart = lineChart(fixture);
        expect(chart.connectNulls()).toBe(false);
        expect(chart.series().map(item => item.points[1]?.value)).toEqual([null, EARLIER_ENERGY_LEVEL, null]);
    });

    it('positions check-ins proportionally to elapsed time', () => {
        const fixture = renderCheckIns([
            createCheckIn('2026-04-12T11:00:00Z'),
            createCheckIn('2026-04-12T11:15:00Z'),
            createCheckIn('2026-04-12T12:00:00Z'),
        ]);

        const points = lineChart(fixture).series()[0]?.points ?? [];

        expect(points.map(point => point.xPosition)).toEqual([0, QUARTER_POSITION, 1]);
        const host = fixture.nativeElement as HTMLElement;
        const markers = Array.from(host.querySelectorAll<HTMLElement>('.fd-ui-line-chart__point'));
        expect(markers).toHaveLength(CHECK_IN_METRIC_COUNT * points.length);
        const [first, middle, last] = markers.slice(0, points.length).map(point => Number.parseFloat(point.style.left));
        assert.isDefined(middle);
        assert.isDefined(first);
        assert.isDefined(last);
        expect((middle - first) / (last - first)).toBeCloseTo(QUARTER_POSITION);
    });

    it('updates the rendered legend and tooltip when the language changes without dropping any check-ins', async () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { FASTING: { CHECK_IN: { HUNGER: 'Hunger', ENERGY: 'Energy', MOOD: 'Mood' } } });
        translate.setTranslation('ru', { FASTING: { CHECK_IN: { HUNGER: 'Голод', ENERGY: 'Энергия', MOOD: 'Настроение' } } });
        await firstValueFrom(translate.use('en'));
        const checkIns = createCheckIns();
        const fixture = renderCheckIns(checkIns);
        const host = fixture.nativeElement as HTMLElement;
        const points = host.querySelectorAll<HTMLElement>('.fd-ui-line-chart__point');
        expect(points).toHaveLength(checkIns.length * CHECK_IN_METRIC_COUNT);
        expect(requiredItem(points, 0).title).toContain('Hunger');
        expect(host.querySelector('fd-ui-chart-legend')?.textContent).toContain('Energy');

        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();

        const localized = host.querySelectorAll<HTMLElement>('.fd-ui-line-chart__point');
        expect(localized).toHaveLength(points.length);
        expect(requiredItem(localized, 0).title).toContain('Голод');
        expect(host.querySelector('fd-ui-chart-legend')?.textContent).toContain('Энергия');
        expect(
            lineChart(fixture)
                .series()[0]
                ?.points.map(point => point.value),
        ).toEqual([EARLIER_HUNGER_LEVEL, LATER_HUNGER_LEVEL]);
    });
});

function renderCheckIns(checkIns: FastingCheckIn[]): ComponentFixture<FastingCheckInChartComponent> {
    const fixture = TestBed.createComponent(FastingCheckInChartComponent);
    fixture.componentRef.setInput('checkIns', checkIns);
    fixture.detectChanges();
    return fixture;
}

function lineChart(fixture: ComponentFixture<FastingCheckInChartComponent>): FdUiLineChartComponent {
    return fixture.debugElement.query(By.directive(FdUiLineChartComponent)).injector.get(FdUiLineChartComponent);
}

function createCheckIn(checkedInAtUtc: string): FastingCheckIn {
    return {
        id: checkedInAtUtc,
        checkedInAtUtc,
        hungerLevel: EARLIER_HUNGER_LEVEL,
        energyLevel: EARLIER_ENERGY_LEVEL,
        moodLevel: EARLIER_MOOD_LEVEL,
        symptoms: [],
        notes: null,
    };
}

function createCheckIns(): FastingCheckIn[] {
    return [
        {
            id: 'checkin-2',
            checkedInAtUtc: '2026-04-12T12:30:00Z',
            hungerLevel: LATER_HUNGER_LEVEL,
            energyLevel: LATER_ENERGY_LEVEL,
            moodLevel: LATER_MOOD_LEVEL,
            symptoms: ['weakness'],
            notes: 'later',
        },
        {
            id: 'checkin-1',
            checkedInAtUtc: '2026-04-12T11:00:00Z',
            hungerLevel: EARLIER_HUNGER_LEVEL,
            energyLevel: EARLIER_ENERGY_LEVEL,
            moodLevel: EARLIER_MOOD_LEVEL,
            symptoms: ['headache'],
            notes: 'earlier',
        },
    ];
}
