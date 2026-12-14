import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { WeightSummaryCardComponent } from './weight-summary-card';

const LATEST_WEIGHT = 80.5;
const DESIRED_WEIGHT = 75;
const LOWER_WEIGHT = 82;
const BASE_WEIGHT = 85;
const HIGHER_WEIGHT = 88;
const TREND_LABEL_DELTA = '3.0';

let component: WeightSummaryCardComponent;
let fixture: ComponentFixture<WeightSummaryCardComponent>;

describe('WeightSummaryCardComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [WeightSummaryCardComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();

        fixture = TestBed.createComponent(WeightSummaryCardComponent);
        component = fixture.componentInstance;
    });

    registerBasicTests();
    registerMetaTextTests();
    registerTrendTests();
});

function registerBasicTests(): void {
    describe('basic rendering', () => {
        it('should show latest weight', () => {
            fixture.componentRef.setInput('latest', LATEST_WEIGHT);
            fixture.detectChanges();
            expect(component['latest']()).toBe(LATEST_WEIGHT);
        });

        it('updates the measurement, goal and trend in place when the language changes', () => {
            const translate = TestBed.inject(TranslateService);
            translate.setTranslation('en', { WEIGHT_CARD: { GOAL: 'Goal {{value}}' } });
            translate.setTranslation('ru', { WEIGHT_CARD: { GOAL: 'Цель {{value}}' } });
            translate.use('en');
            fixture.componentRef.setInput('latest', LATEST_WEIGHT);
            fixture.componentRef.setInput('previous', LOWER_WEIGHT);
            fixture.componentRef.setInput('desired', LATEST_WEIGHT - 1);
            fixture.detectChanges();
            const host = fixture.nativeElement as HTMLElement;
            expect(host.querySelector('.weight-summary-card__value')?.textContent).toContain('80.5');
            expect(host.textContent).toContain('Goal 79.5');
            expect(host.querySelector('.weight-summary-card__trend')?.textContent).toContain('1.5');

            translate.use('ru');
            fixture.detectChanges();
            expect(host.querySelector('.weight-summary-card__value')?.textContent).toContain('80,5');
            expect(host.textContent).toContain('Цель 79,5');
            expect(host.querySelector('.weight-summary-card__trend')?.textContent).toContain('1,5');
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
            { previous: LATEST_WEIGHT, en: 'No change', ru: 'Без изменений' },
        ])('refreshes empty goal and $en labels when switching languages', ({ previous, en, ru }) => {
            const translate = TestBed.inject(TranslateService);
            translate.setTranslation('en', { WEIGHT_CARD: { META_EMPTY: 'No goal', NO_PREVIOUS: 'No history', NO_CHANGE: 'No change' } });
            translate.setTranslation('ru', {
                WEIGHT_CARD: { META_EMPTY: 'Нет цели', NO_PREVIOUS: 'Нет истории', NO_CHANGE: 'Без изменений' },
            });
            translate.use('en');
            fixture.componentRef.setInput('latest', LATEST_WEIGHT);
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
            fixture.componentRef.setInput('desired', DESIRED_WEIGHT);
            fixture.detectChanges();

            const translateService = TestBed.inject(TranslateService);
            const expected = translateService.instant('WEIGHT_CARD.GOAL', { value: DESIRED_WEIGHT });
            expect(component['metaText']()).toBe(expected);
        });

        it('should return empty meta text when desired is null', () => {
            fixture.componentRef.setInput('desired', null);
            fixture.detectChanges();

            const translateService = TestBed.inject(TranslateService);
            const expected = translateService.instant('WEIGHT_CARD.META_EMPTY');
            expect(component['metaText']()).toBe(expected);
        });
    });
}

function registerTrendTests(): void {
    describe('trend', () => {
        it('should calculate positive trend when losing weight toward goal', () => {
            fixture.componentRef.setInput('latest', LOWER_WEIGHT);
            fixture.componentRef.setInput('previous', BASE_WEIGHT);
            fixture.componentRef.setInput('desired', DESIRED_WEIGHT);
            fixture.detectChanges();

            const trend = component['trend']();
            expect(trend.status).toBe('positive');
            expect(trend.label).toContain(TREND_LABEL_DELTA);
        });

        it('should calculate negative trend when gaining weight away from goal', () => {
            fixture.componentRef.setInput('latest', HIGHER_WEIGHT);
            fixture.componentRef.setInput('previous', BASE_WEIGHT);
            fixture.componentRef.setInput('desired', DESIRED_WEIGHT);
            fixture.detectChanges();

            const trend = component['trend']();
            expect(trend.status).toBe('negative');
            expect(trend.label).toContain(TREND_LABEL_DELTA);
        });

        it('should return neutral when no change', () => {
            fixture.componentRef.setInput('latest', BASE_WEIGHT);
            fixture.componentRef.setInput('previous', BASE_WEIGHT);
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
            fixture.componentRef.setInput('latest', LATEST_WEIGHT);
            fixture.componentRef.setInput('previous', null);
            fixture.detectChanges();

            const translateService = TestBed.inject(TranslateService);
            const expected = translateService.instant('WEIGHT_CARD.NO_PREVIOUS');
            expect(component['trend']().label).toBe(expected);
            expect(component['trend']().status).toBe('neutral');
        });

        it('should return neutral status when no desired value is set', () => {
            fixture.componentRef.setInput('latest', LOWER_WEIGHT);
            fixture.componentRef.setInput('previous', BASE_WEIGHT);
            fixture.componentRef.setInput('desired', null);
            fixture.detectChanges();

            const trend = component['trend']();
            expect(trend.status).toBe('neutral');
            expect(trend.label).toContain(TREND_LABEL_DELTA);
        });
    });
}
