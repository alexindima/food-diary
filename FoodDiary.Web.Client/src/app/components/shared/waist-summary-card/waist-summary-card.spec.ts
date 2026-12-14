import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { WaistSummaryCardComponent } from './waist-summary-card';

const LATEST_WAIST = 90.5;
const DESIRED_WAIST = 80;
const LOWER_WAIST = 88;
const BASE_WAIST = 92;
const HIGHER_WAIST = 95;
const SAME_WAIST = 90;
const POSITIVE_TREND_LABEL_DELTA = '4.0';
const NEGATIVE_TREND_LABEL_DELTA = '3.0';

let component: WaistSummaryCardComponent;
let fixture: ComponentFixture<WaistSummaryCardComponent>;

describe('WaistSummaryCardComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [WaistSummaryCardComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();

        fixture = TestBed.createComponent(WaistSummaryCardComponent);
        component = fixture.componentInstance;
    });

    registerBasicTests();
    registerMetaTextTests();
    registerTrendTests();
});

function registerBasicTests(): void {
    describe('basic rendering', () => {
        it('should show latest waist measurement', () => {
            fixture.componentRef.setInput('latest', LATEST_WAIST);
            fixture.detectChanges();
            expect(component['latest']()).toBe(LATEST_WAIST);
        });

        it('updates the measurement, goal and trend in place when the language changes', () => {
            const translate = TestBed.inject(TranslateService);
            translate.setTranslation('en', { WAIST_CARD: { GOAL: 'Goal {{value}}' } });
            translate.setTranslation('ru', { WAIST_CARD: { GOAL: 'Цель {{value}}' } });
            translate.use('en');
            fixture.componentRef.setInput('latest', LATEST_WAIST);
            fixture.componentRef.setInput('previous', BASE_WAIST);
            fixture.componentRef.setInput('desired', LATEST_WAIST - 1);
            fixture.detectChanges();
            const host = fixture.nativeElement as HTMLElement;
            expect(host.querySelector('.waist-summary-card__value')?.textContent).toContain('90.5');
            expect(host.textContent).toContain('Goal 89.5');
            expect(host.querySelector('.waist-summary-card__trend')?.textContent).toContain('1.5');

            translate.use('ru');
            fixture.detectChanges();
            expect(host.querySelector('.waist-summary-card__value')?.textContent).toContain('90,5');
            expect(host.textContent).toContain('Цель 89,5');
            expect(host.querySelector('.waist-summary-card__trend')?.textContent).toContain('1,5');
        });

        it.each(['Enter', ' '])('activates with %s from the keyboard', key => {
            fixture.detectChanges();
            const activated = vi.fn();
            component.cardClick.subscribe(activated);
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            (fixture.nativeElement as HTMLElement).querySelector('[fdUiActivate]')?.dispatchEvent(event);
            expect(activated).toHaveBeenCalledOnce();
            expect(event.defaultPrevented).toBe(true);
        });

        it('should emit cardClick', () => {
            fixture.detectChanges();
            const emitSpy = vi.fn();
            component['cardClick'].subscribe(emitSpy);

            (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[fdUiActivate]')?.click();
            expect(emitSpy).toHaveBeenCalled();
        });
    });
}

function registerMetaTextTests(): void {
    describe('metaText', () => {
        it.each([
            { previous: null, en: 'No history', ru: 'Нет истории' },
            { previous: LATEST_WAIST, en: 'No change', ru: 'Без изменений' },
        ])('refreshes empty goal and $en labels when switching languages', ({ previous, en, ru }) => {
            const translate = TestBed.inject(TranslateService);
            translate.setTranslation('en', { WAIST_CARD: { META_EMPTY: 'No goal', NO_PREVIOUS: 'No history', NO_CHANGE: 'No change' } });
            translate.setTranslation('ru', {
                WAIST_CARD: { META_EMPTY: 'Нет цели', NO_PREVIOUS: 'Нет истории', NO_CHANGE: 'Без изменений' },
            });
            translate.use('en');
            fixture.componentRef.setInput('latest', LATEST_WAIST);
            fixture.componentRef.setInput('previous', previous);
            fixture.detectChanges();
            const host = fixture.nativeElement as HTMLElement;
            expect(host.textContent).toContain('No goal');
            expect(host.textContent).toContain(en);

            translate.use('ru');
            fixture.detectChanges();
            expect(host.textContent).toContain('Нет цели');
            expect(host.textContent).toContain(ru);
        });

        it('should return goal text when desired is set', () => {
            fixture.componentRef.setInput('desired', DESIRED_WAIST);
            fixture.detectChanges();

            const translateService = TestBed.inject(TranslateService);
            const expected = translateService.instant('WAIST_CARD.GOAL', { value: DESIRED_WAIST });
            expect(component['metaText']()).toBe(expected);
        });

        it('should return empty meta text when desired is null', () => {
            fixture.componentRef.setInput('desired', null);
            fixture.detectChanges();

            const translateService = TestBed.inject(TranslateService);
            const expected = translateService.instant('WAIST_CARD.META_EMPTY');
            expect(component['metaText']()).toBe(expected);
        });
    });
}

function registerTrendTests(): void {
    describe('trend', () => {
        it('should calculate positive trend when losing waist toward goal', () => {
            fixture.componentRef.setInput('latest', LOWER_WAIST);
            fixture.componentRef.setInput('previous', BASE_WAIST);
            fixture.componentRef.setInput('desired', DESIRED_WAIST);
            fixture.detectChanges();

            const trend = component['trend']();
            expect(trend.status).toBe('positive');
            expect(trend.label).toContain(POSITIVE_TREND_LABEL_DELTA);
        });

        it('should calculate negative trend when gaining waist away from goal', () => {
            fixture.componentRef.setInput('latest', HIGHER_WAIST);
            fixture.componentRef.setInput('previous', BASE_WAIST);
            fixture.componentRef.setInput('desired', DESIRED_WAIST);
            fixture.detectChanges();

            const trend = component['trend']();
            expect(trend.status).toBe('negative');
            expect(trend.label).toContain(NEGATIVE_TREND_LABEL_DELTA);
        });

        it('should return neutral when no change', () => {
            fixture.componentRef.setInput('latest', SAME_WAIST);
            fixture.componentRef.setInput('previous', SAME_WAIST);
            fixture.detectChanges();

            const trend = component['trend']();
            expect(trend.status).toBe('neutral');
        });

        it('should handle null values gracefully', () => {
            fixture.componentRef.setInput('latest', null);
            fixture.componentRef.setInput('previous', null);
            fixture.componentRef.setInput('desired', null);
            fixture.detectChanges();

            const trend = component['trend']();
            expect(trend.status).toBe('neutral');
        });

        it('should return neutral with no previous label when previous is null', () => {
            fixture.componentRef.setInput('latest', SAME_WAIST);
            fixture.componentRef.setInput('previous', null);
            fixture.detectChanges();

            const translateService = TestBed.inject(TranslateService);
            const expected = translateService.instant('WAIST_CARD.NO_PREVIOUS');
            expect(component['trend']().label).toBe(expected);
            expect(component['trend']().status).toBe('neutral');
        });

        it('should return neutral status when no desired value is set', () => {
            fixture.componentRef.setInput('latest', LOWER_WAIST);
            fixture.componentRef.setInput('previous', BASE_WAIST);
            fixture.componentRef.setInput('desired', null);
            fixture.detectChanges();

            const trend = component['trend']();
            expect(trend.status).toBe('neutral');
            expect(trend.label).toContain(POSITIVE_TREND_LABEL_DELTA);
        });
    });
}
