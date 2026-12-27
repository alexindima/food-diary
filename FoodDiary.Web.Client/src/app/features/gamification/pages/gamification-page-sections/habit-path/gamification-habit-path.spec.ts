import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { buildBadgeCollection } from '../../../lib/gamification-badge-view';
import type { Badge } from '../../../models/gamification.data';
import { GamificationHabitPathComponent } from './gamification-habit-path';

const STREAK: Badge = {
    key: 'streak_3',
    category: 'streak',
    threshold: 3,
    isEarned: true,
    earnedAtUtc: utcInstant('2026-08-08T12:00:00Z'),
};
const WATER: Badge = {
    key: 'water_days_7',
    category: 'habits',
    metric: 'TotalWaterDays',
    threshold: 7,
    progress: 6,
    isEarned: false,
    title: 'Water routine',
};
const MEALS: Badge = { key: 'meals_50', category: 'meals', threshold: 50, isEarned: false };
const ACADEMY: Badge = { key: 'academy_articles_5', category: 'academy', threshold: 5, isEarned: false };
const BADGES = [STREAK, WATER, MEALS, ACADEMY];
const TOTAL_MEALS = 37;
const STREAK_DAYS = 2;

beforeEach(() => {
    TestBed.configureTestingModule({
        imports: [GamificationHabitPathComponent],
        providers: [provideTranslateTesting()],
    });
});

function renderBadges(badges: Badge[] = BADGES): { host: HTMLElement; update: () => void; percentage: () => number } {
    const fixture = TestBed.createComponent(GamificationHabitPathComponent);
    fixture.componentRef.setInput('currentStreak', STREAK_DAYS);
    fixture.componentRef.setInput('longestStreak', STREAK.threshold);
    fixture.componentRef.setInput('totalMealsLogged', TOTAL_MEALS);
    fixture.componentRef.setInput('collection', buildBadgeCollection(badges, STREAK_DAYS, TOTAL_MEALS, 'en'));
    fixture.detectChanges();
    return {
        percentage: fixture.componentInstance['percentage'],
        host: fixture.nativeElement as HTMLElement,
        update: (): void => {
            fixture.detectChanges();
        },
    };
}

function medal(host: HTMLElement, key: string): HTMLButtonElement {
    const button = host.querySelector<HTMLButtonElement>(`[data-badge="${key}"]`);
    if (button === null) {
        throw new Error(`Missing medal: ${key}`);
    }
    return button;
}

describe('GamificationHabitPathComponent', () => {
    it('renders actual progress, status and totals across all groups', async () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { GAMIFICATION: { COUNT: '{{earned}} of {{total}}', STREAK: '{{count}} days in a row' } });
        await firstValueFrom(translate.use('en'));
        const { host } = renderBadges();

        expect(host.querySelector('.habit-path__next h2')?.textContent).toContain(WATER.title);
        expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('6');
        expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuemax')).toBe('7');
        expect(host.querySelector('.habit-path__streak')?.textContent).toContain('2 days in a row');
        expect(host.querySelectorAll('[data-badge]')).toHaveLength(BADGES.length);
        expect(host.querySelectorAll('.medal--earned')).toHaveLength(1);
        expect(host.querySelector('[data-category="habits"] header')?.textContent).toContain('0 of 1');
        expect(host.querySelector('[data-category="streak"] header')?.textContent).toContain('1 of 1');
        expect(host.querySelector('.medal-details')).toBeNull();
    });

    it('reveals only the selected details and returns focus after Escape or Close', () => {
        const { host, update } = renderBadges();
        const water = medal(host, WATER.key);
        const streak = medal(host, STREAK.key);
        water.click();
        update();
        expect(water.getAttribute('aria-expanded')).toBe('true');
        expect(host.querySelector('.medal-details')?.textContent).toContain('GAMIFICATION.CONDITIONS.WATER');
        expect(host.querySelector('.medal-details__status')?.textContent).toContain('GAMIFICATION.PROGRESS');
        expect(host.querySelector('time')).toBeNull();

        streak.click();
        update();
        expect(water.getAttribute('aria-expanded')).toBe('false');
        expect(host.querySelectorAll('.medal-details')).toHaveLength(1);
        expect(host.querySelector('time')?.getAttribute('datetime')).toBe(STREAK.earnedAtUtc);
        expect(host.querySelector('.medal-details__status')?.textContent).toContain('GAMIFICATION.RECEIVED');
        streak.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        update();
        expect(document.activeElement).toBe(streak);
        expect(host.querySelector('.medal-details')).toBeNull();

        water.click();
        update();
        host.querySelector<HTMLButtonElement>('.medal-details button')?.click();
        update();
        expect(document.activeElement).toBe(water);
        expect(water.getAttribute('aria-expanded')).toBe('false');
    });
});

describe('Collection scrolling and empty states', () => {
    it.each([
        { reduced: true, behavior: 'instant' },
        { reduced: false, behavior: 'smooth' },
    ])('reveals longer details using nearest $behavior scrolling and leaves closing alone', ({ reduced, behavior }) => {
        const diary = { ...WATER, key: 'diary_days_7', metric: 'TotalDiaryDays' };
        const { host, update } = renderBadges([WATER, diary]);
        medal(host, WATER.key).click();
        update();
        const details = host.querySelector<HTMLElement>('.medal-details');
        if (details === null) {
            throw new Error('Expected inline details');
        }
        const scroll = vi.fn();
        details.scrollIntoView = scroll;
        vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
        medal(host, diary.key).click();
        update();
        expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', inline: 'nearest', behavior });
        medal(host, diary.key).click();
        update();
        expect(scroll).toHaveBeenCalledTimes(1);
    });

    it('toggles the same medal without opening a dialog', () => {
        const { host, update } = renderBadges();
        const water = medal(host, WATER.key);
        water.click();
        update();
        expect(host.querySelector('.medal-details')).not.toBeNull();
        water.click();
        update();
        expect(host.querySelector('.medal-details')).toBeNull();
    });

    it.each([
        { badges: [], label: 'NO_BADGES' },
        { badges: [STREAK], label: 'COMPLETE' },
        { badges: [ACADEMY], label: 'IN_PROGRESS' },
        { badges: [{ ...WATER, progress: WATER.threshold }], label: 'PENDING' },
    ])('shows $label with no invented milestone or percentage', ({ badges, label }) => {
        const { host, percentage } = renderBadges(badges);
        expect(percentage()).toBe(0);
        expect(host.querySelector('.habit-path__next h2')?.textContent).toContain(`GAMIFICATION.${label}`);
        expect(host.querySelector('[role="progressbar"]')).toBeNull();
        expect(host.querySelectorAll('[data-badge]')).toHaveLength(badges.length);
    });
});
