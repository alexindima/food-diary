import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../../../../assets/i18n/en/seo.json';
import ru from '../../../../../../../assets/i18n/ru/seo.json';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { PUBLIC_SEO_LANDING_ROUTES } from '../../../../../config/public-seo-landing-routes.config';
import { HistoryExampleComponent } from './history-example';
import { JournalExampleComponent } from './journal-example';
import { PortionExampleComponent } from './portion-example';
import { TopicExampleComponent } from './topic-example';

type Demo = { root: HTMLElement; click: (selector: string) => void };
function render(topic: string, lang: 'ru' | 'en' = 'ru'): Demo {
    TestBed.configureTestingModule({ imports: [TopicExampleComponent], providers: [provideTranslateTesting({ lang }), provideRouter([])] });
    TestBed.inject(TranslateService).setTranslation(lang, lang === 'ru' ? ru : en);
    const fixture = TestBed.createComponent(TopicExampleComponent);
    fixture.componentRef.setInput('topic', topic);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const click = (selector: string): void => {
        const control = root.querySelector<HTMLElement>(selector);
        if (control === null) {
            throw new Error(`Missing action ${selector}`);
        }
        control.click();
        fixture.detectChanges();
    };
    return { root, click };
}

function readTotals(root: HTMLElement): string[] {
    return Array.from(root.querySelectorAll('.total dd'), el => el.firstChild?.textContent?.trim() ?? '');
}

describe('Public topic examples', () => {
    it.each(['ru', 'en'] as const)('provides all page headings, steps, metadata and FAQs in %s', lang => {
        const copy = lang === 'ru' ? ru : en;
        for (const { baseKey, stepKeys, featureKeys, faqKeys } of PUBLIC_SEO_LANDING_ROUTES) {
            const page = copy[baseKey];
            expect(page.TITLE).toBeTruthy();
            expect(Object.keys(page.FAQ.ITEMS)).toEqual(faqKeys);
            expect(Object.keys(page.FEATURES.ITEMS)).toEqual(featureKeys);
            if ('STEPS' in page) {
                expect(Object.keys(page.STEPS.ITEMS)).toEqual(stepKeys);
            }
        }
    });

    it('updates calories and all three macros when swapping lunch in the diary', () => {
        const { root, click } = render('NUTRITION_DIARY_PAGE');
        expect(readTotals(root)).toEqual(['1144 ккал', '76 г', '52 г', '93 г']);
        click('li:nth-child(2) button');
        expect(root.querySelector('li:nth-child(2) strong')?.textContent).toContain('Куриный суп');
        expect(readTotals(root)).toEqual(['940 ккал', '70 г', '40 г', '75 г']);
    });

    it('checks nutrient amounts and the lower limit for half a serving', () => {
        const { root, click } = render('PROTEIN_TRACKER_PAGE', 'en');
        click('.quantity button');
        expect(root.querySelector('output')?.textContent).toContain('125 g');
        expect(root.querySelector('dd')?.textContent).toContain('15 g');
        expect(root.querySelector<HTMLButtonElement>('.quantity button')?.disabled).toBe(true);
    });

    it('calculates a custom bowl weight and restores the initial weight after clearing the field', () => {
        const { root, click } = render('CALORIE_COUNTER_PAGE', 'en');
        const grams = root.querySelector('.quantity input');
        if (!(grams instanceof HTMLInputElement)) {
            throw new Error('Missing serving weight');
        }
        grams.value = '150';
        grams.dispatchEvent(new Event('input', { bubbles: true }));
        TestBed.tick();
        expect(root.querySelector('.sum')?.textContent).toContain('252 kcal');
        grams.value = '';
        grams.dispatchEvent(new Event('input', { bubbles: true }));
        TestBed.tick();
        expect(root.querySelector('.sum')).toBeNull();
        click('.reset button');
        expect(root.querySelector('.sum')?.textContent).toContain('504 kcal');
    });
    it('scales a batch by whole servings', () => {
        const { root, click } = render('MEAL_PREP_PLANNER_PAGE');
        expect(root.querySelector('.sum')?.textContent.replaceAll(/\s/gu, '')).toContain('1050');
        click('.quantity button');
        expect(root.querySelector('.sum')?.textContent).toContain('700');
    });

    it('shows two series on the same dates without filling the gaps', () => {
        const { root, click } = render('BODY_PROGRESS_TRACKER_PAGE');
        expect(root.querySelectorAll('.series')).toHaveLength(2);
        expect(root.querySelector('.waist .reading')?.textContent).toContain('83,1 см');
        expect(root.querySelector('.reading')?.textContent).toContain('Нет замера');
        click('[role=radio]');
        expect(root.querySelector('.reading')?.textContent).toContain('73,2 кг');
        expect(root.querySelector('.waist .reading')?.textContent).toContain('Нет замера');
    });
});

describe('Daily entries and history', () => {
    const originalMealCount = 3;
    const addedMealCount = 4;
    const daysPerWeek = 7;
    it('chooses a time and inserts one snack in chronological order', () => {
        const { root, click } = render('MEAL_TRACKER_PAGE');
        expect(root.querySelectorAll('li')).toHaveLength(originalMealCount);
        click('[role=radio]');
        expect(readTotals(root)).toEqual(['1144 ккал', '76 г']);
        click('fd-day-example > fd-ui-button button');
        expect(root.querySelectorAll('li')).toHaveLength(addedMealCount);
        expect(root.querySelector('li:nth-child(2) time')?.getAttribute('datetime')).toBe('11:00');
        expect(root.querySelector('li.changed time')?.textContent).toBe('11:00');
        expect(root.querySelector('li img')).toBeNull();
        expect(root.querySelector('.total')?.textContent).toContain('1356');
        click('fd-day-example > fd-ui-button button');
        expect(root.querySelectorAll('li')).toHaveLength(originalMealCount);
    });
    it('preserves complete daily macros when swapping lunch', () => {
        const { root, click } = render('NUTRITION_TRACKER_PAGE', 'en');
        const lunch = (): string[] => Array.from(root.querySelectorAll('li:nth-child(2) .nutrients span'), el => el.textContent.trim());
        expect(lunch()).toEqual(['30 g', '24 g', '42 g']);
        expect(readTotals(root)).toEqual(['1356 kcal', '81 g', '60 g', '123 g']);
        click('li:nth-child(2) button');
        expect(lunch()).toEqual(['24 g', '12 g', '24 g']);
        expect(readTotals(root)).toEqual(['1152 kcal', '75 g', '48 g', '105 g']);
        expect(Array.from(root.querySelectorAll('.total small'), el => el.textContent)).toEqual(['-204', '-6', '-12', '-18']);
    });
    it('selects tomorrow’s lunch without changing dinner', () => {
        const { root, click } = render('NUTRITION_PLANNER_PAGE');
        expect(readTotals(root)).toEqual(['1084 ккал', '70 г', '44 г', '102 г']);
        click('[role=radio]:last-child');
        expect(root.querySelector('li:nth-child(2)')?.textContent).toContain('Салат');
        expect(readTotals(root)).toEqual(['1144 ккал', '76 г', '52 г', '93 г']);
    });
    it('finds dinner and the corresponding note by date', () => {
        const { root, click } = render('FOOD_LOG_PAGE');
        expect(root.querySelector('blockquote')?.textContent).toContain('авокадо');
        click('[role=radio]');
        expect(root.querySelector('blockquote')?.textContent).toContain('укроп');
        expect(root.querySelector('strong')?.textContent).toContain('суп');
    });
    it('displays the corresponding daily measurement and dinner', () => {
        const { root, click } = render('WEIGHT_LOSS_APP_PAGE', 'en');
        expect(root.querySelectorAll('[role=radio]')).toHaveLength(daysPerWeek);
        expect(root.querySelector('.weight')?.textContent).toContain('73.1 kg');
        expect(root.querySelector('.comparison')?.textContent).toContain('72.8 kg');
        click('[role=radio]');
        expect(root.querySelector('.weight')?.textContent).toContain('73.2 kg');
        expect(root.querySelector('blockquote')?.textContent).toContain('soup');
        expect(root.querySelector('.comparison')?.textContent).toContain('73.1 kg');
        expect(root.querySelector('.comparison')?.textContent).toContain('avocado');
    });
    it('compares the first and last readings on the same axis', () => {
        const { root, click } = render('WEIGHT_TRACKER_PAGE', 'en');
        expect(root.querySelector('.delta')?.textContent).toContain('-0.5 kg');
        expect(root.querySelectorAll('circle')).toHaveLength(daysPerWeek);
        expect(root.querySelector('.reading')?.textContent).toContain('72.7 kg');
        click('[role=radio]');
        expect(root.querySelector('.reading')?.textContent).toContain('73.2 kg');
        expect(root.querySelector('.delta')?.textContent).toContain('-0.5 kg');
    });
});

describe('Other public examples', () => {
    it('adds granola and recalculates the entire breakfast', () => {
        const { root, click } = render('MACRO_TRACKER_PAGE', 'en');
        expect(root.querySelector('.sum')?.textContent).toContain('280 kcal');
        expect(root.querySelector('.sum')?.textContent).toContain(en.SEO_PAGE.WITHOUT_GRANOLA);
        expect(root.querySelectorAll('#add-granola')).toHaveLength(1);
        click('label[for="add-granola"]');
        expect(root.querySelector('.sum')?.textContent).toContain('492 kcal');
        expect(root.querySelector('.sum')?.textContent).toContain(en.SEO_PAGE.WITH_GRANOLA);
        expect(root.querySelector('.sum')?.textContent).toContain('+212 kcal');
        expect(Array.from(root.querySelectorAll('dd small'), el => el.textContent)).toEqual(['+5 g', '+8 g', '+30 g']);
        expect(root.querySelectorAll('.photo img')).toHaveLength(2);
        expect(root.querySelector('dd')?.textContent).toContain('21 g');
    });
    it('keeps a twelve-hour example across midnight', () => {
        const { root, click } = render('INTERMITTENT_FASTING_PAGE');
        click('.adjust button');
        expect(root.querySelector('.adjust b')?.textContent).toBe('19:00');
        expect(root.querySelector('.finish')?.textContent).toBe('07:00');
    });

    it('updates simulated sharing without a user account', () => {
        const { root, click } = render('DIETOLOGIST_COLLABORATION_PAGE');
        expect(root.querySelector('[aria-live]')?.textContent).toContain('8 из 8');
        click('.presets button');
        expect(root.querySelector('[aria-live]')?.textContent).toContain('2 из 8');
        click('#access-WEIGHT');
        expect(root.querySelector('[aria-live]')?.textContent).toContain('3 из 8');
    });
});

it('selects a chart day only for primary pointers inside the measured plot', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(HistoryExampleComponent);
    fixture.componentRef.setInput('topic', 'BODY_PROGRESS_TRACKER_PAGE');
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component['language']()).toBe('en');
    const plot = (fixture.nativeElement as HTMLElement).querySelector('svg[role="img"]');
    if (!(plot instanceof SVGSVGElement)) {
        throw new Error('Missing chart');
    }
    const width = 700;
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, width, width));
    const point = (clientX: number, button = 0): void => {
        plot.dispatchEvent(new MouseEvent('pointerup', { button, clientX }));
    };
    point(0, 1);
    point(width);
    expect(component['dayOfMonth']()).toBe('8');
    point(0);
    expect(component['dayOfMonth']()).toBe('3');
    const firstWeight = 73.2;
    const firstReadings = [firstWeight, undefined];
    expect(component['selected']().map(series => series.reading)).toEqual(firstReadings);
});

it('uses the fallback food and no weight for an unknown journal day before translations load', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(JournalExampleComponent);
    fixture.componentRef.setInput('week', true);
    const component = fixture.componentInstance;
    expect(component['language']()).toBe('en');
    component['chooseDay']('0');
    expect(component['selected']()).toMatchObject({ weight: undefined, food: { name: 'SEO_PAGE.SALAD' } });
});

it('does not adjust a calculator value until the empty weight has been repaired', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateTesting(), provideRouter([])] });
    const fixture = TestBed.createComponent(PortionExampleComponent);
    fixture.componentRef.setInput('topic', 'CALORIE_CALCULATOR_PAGE');
    const component = fixture.componentInstance;
    const initial = component['food']();
    component['weight']().value.set(null);
    component['adjust'](1);
    expect(component['weight']().value()).toBeNull();
    expect(component['invalid']()).toBe(true);
    expect(component['food']()).toEqual(initial);
});
