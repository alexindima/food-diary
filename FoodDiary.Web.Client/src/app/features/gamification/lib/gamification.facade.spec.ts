import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../testing/async-testing';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { GamificationService } from '../api/gamification.service';
import type { GamificationData } from '../models/gamification.data';
import { GamificationFacade } from './gamification.facade';

const CURRENT_STREAK = 4;
const LONGEST_STREAK = 15;
const TOTAL_MEALS_LOGGED = 72;
const HEALTH_SCORE = 81;
const WEEKLY_ADHERENCE = 1;
const WAIT_ATTEMPTS = 20;
const MOCK_DATA: GamificationData = {
    currentStreak: CURRENT_STREAK,
    longestStreak: LONGEST_STREAK,
    totalMealsLogged: TOTAL_MEALS_LOGGED,
    healthScore: HEALTH_SCORE,
    weeklyAdherence: WEEKLY_ADHERENCE,
    weeklyGoalProgress: { metDays: 1, goalDays: 1 },
    badges: [{ key: 'streak_3', category: 'streak', threshold: 3, isEarned: true }],
};

let facade: GamificationFacade;
let gamificationService: { getData: ReturnType<typeof vi.fn> };

beforeEach(() => {
    gamificationService = {
        getData: vi.fn().mockReturnValue(of(MOCK_DATA)),
    };

    TestBed.configureTestingModule({
        providers: [provideTranslateTesting(), GamificationFacade, { provide: GamificationService, useValue: gamificationService }],
    });

    facade = TestBed.inject(GamificationFacade);
});

describe('GamificationFacade', () => {
    it('exposes default values before data is loaded', () => {
        expect(facade.data()).toBeNull();
        expect(facade.currentStreak()).toBe(0);
        expect(facade.longestStreak()).toBe(0);
        expect(facade.totalMealsLogged()).toBe(0);
        expect(facade.healthScore()).toBe(0);
        expect(facade.weeklyGoalProgress()).toBeNull();
        expect(facade.badges()).toEqual([]);
    });

    it('loads gamification data and forwards the actual weekly goal counts', async () => {
        facade.initialize();
        await waitForAsync(() => facade.data() !== null);

        expect(gamificationService.getData).toHaveBeenCalled();
        expect(facade.data()).toEqual(MOCK_DATA);
        expect(facade.currentStreak()).toBe(CURRENT_STREAK);
        expect(facade.longestStreak()).toBe(LONGEST_STREAK);
        expect(facade.totalMealsLogged()).toBe(TOTAL_MEALS_LOGGED);
        expect(facade.healthScore()).toBe(HEALTH_SCORE);
        expect(facade.weeklyGoalProgress()).toEqual(MOCK_DATA.weeklyGoalProgress);
        expect(facade.badges()).toEqual(MOCK_DATA.badges);
    });

    it('refreshes localized titles and descriptions on a language change', async () => {
        const translate = TestBed.inject(TranslateService);
        translate.use('en');
        await waitForAsync(() => facade.data() !== null);
        const title = 'Первая запись';
        gamificationService.getData.mockReturnValue(
            of({ ...MOCK_DATA, badges: [{ key: 'meals_1', category: 'meals', threshold: 1, isEarned: true, title }] }),
        );
        translate.use('ru');
        await waitForAsync(() => facade.badges()[0]?.title === title);
        expect(facade.badges()[0]?.title).toBe(title);
    });

    it('reloads data on each initialize call', async () => {
        facade.initialize();
        await waitForAsync(() => facade.data() !== null);
        facade.initialize();
        await waitForAsync(() => gamificationService.getData.mock.calls.length === 2);

        expect(gamificationService.getData).toHaveBeenCalledTimes(2);
    });

    it('exposes failed loading and recovers real data on retry', async () => {
        gamificationService.getData.mockReturnValue(throwError(() => new Error('Unavailable')));
        facade.initialize();
        await waitForAsync(() => facade.hasError());
        expect(facade.hasError()).toBe(true);
        expect(facade.data()).toBeNull();

        gamificationService.getData.mockReturnValue(of(MOCK_DATA));
        facade.initialize();
        await waitForAsync(() => facade.data() !== null);
        expect(facade.hasError()).toBe(false);
        expect(facade.data()).toEqual(MOCK_DATA);
    });
});

async function waitForAsync(predicate: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < WAIT_ATTEMPTS; attempt++) {
        TestBed.tick();

        if (predicate()) {
            return;
        }

        await waitForAsyncTasksAsync();
    }
}
