import { Location } from '@angular/common';
import { inject, Service } from '@angular/core';
import { PRIMARY_OUTLET, Router, type UrlTree } from '@angular/router';

import { localizedPublicPath } from '../config/public-site-paths';
import type { AuthMode } from '../shared/auth/auth.data';
import { authReturnUrl } from '../shared/auth/auth-return-url';
import { LocalizationService } from '../shared/i18n/localization.service';
import { formatDateInputValue } from '../shared/lib/local-date.utils';
import { getNumberProperty, getRecordProperty, isRecord } from '../shared/lib/unknown-value.utils';
import type { ClientTaskId } from '../shared/models/semantics/entity-id';

export const MEAL_DIARY_QUERY_FIELDS: readonly string[] = [
    'page',
    'view',
    'search',
    'dateFrom',
    'dateTo',
    'mealTypes',
    'caloriesFrom',
    'caloriesTo',
    'hasImage',
    'hasAiSession',
];

type DiaryHistory = {
    diaryQuery: Record<string, string>;
    diaryScroll: number;
    diaryReturnToDay?: boolean;
};

/** Editor return state only. Never accept a redirect URL or unrelated route parameters. */
export function readDiaryHistory(state: unknown): DiaryHistory | undefined {
    const params = getRecordProperty(state, 'diaryQuery');
    if (!isRecord(params) || params['view'] !== 'history') {
        return undefined;
    }
    const diaryQuery: Record<string, string> = {};
    for (const key of MEAL_DIARY_QUERY_FIELDS) {
        if (typeof params[key] === 'string') {
            diaryQuery[key] = params[key];
        }
    }
    const scroll = getNumberProperty(state, 'diaryScroll') ?? 0;
    return {
        diaryQuery,
        diaryScroll: Number.isFinite(scroll) && scroll > 0 ? scroll : 0,
        ...(isRecord(state) && state['diaryReturnToDay'] === true ? { diaryReturnToDay: true } : {}),
    };
}

@Service()
export class NavigationService {
    private readonly router = inject(Router);
    private readonly location = inject(Location);
    private readonly localizationService = inject(LocalizationService);

    public async navigateToHomeAsync(): Promise<void> {
        await this.router.navigate(['/dashboard']);
    }

    public async navigateToLandingAsync(): Promise<void> {
        await this.router.navigate([this.publicLandingPath()]);
    }

    public async navigateToAuthAsync(mode: AuthMode, destination?: string): Promise<void> {
        const returnUrl = authReturnUrl(destination);
        const queryParams = {
            auth: mode,
            ...(returnUrl === null ? {} : { returnUrl }),
        };
        await this.router.navigate([this.publicLandingPath()], { queryParams });
    }

    public async navigateToEmailVerificationPendingAsync(options?: { autoResend?: boolean; returnUrl?: string | null }): Promise<void> {
        const returnUrl = authReturnUrl(options?.returnUrl);
        const queryParams = {
            ...(options?.autoResend === true ? { autoResend: 'true' } : {}),
            ...(returnUrl === null ? {} : { returnUrl }),
        };
        await this.router.navigate(['/verify-pending'], { queryParams });
    }

    public async navigateToRequiredPasswordChangeAsync(destination?: string | null): Promise<void> {
        const returnUrl = authReturnUrl(destination);
        await this.router.navigate(['/change-password-required'], { queryParams: returnUrl === null ? {} : { returnUrl } });
    }

    public async navigateToReturnUrlAsync(returnUrl: string | null): Promise<void> {
        await this.router.navigateByUrl(authReturnUrl(returnUrl) ?? '/dashboard');
    }

    public async navigateToProductListAsync(): Promise<void> {
        await this.router.navigate(['/products'], { queryParamsHandling: 'preserve', replaceUrl: true });
    }

    public async navigateToProductAddAsync(extras?: {
        state?: Record<string, unknown>;
        queryParams?: Record<string, string | null>;
    }): Promise<void> {
        await this.router.navigate(['/products/add'], { ...extras, queryParamsHandling: 'merge' });
    }

    public async navigateToProductEditAsync(id: string): Promise<void> {
        await this.router.navigate(['/products', id, 'edit'], { queryParamsHandling: 'preserve' });
    }

    public async navigateToMealListAsync(day?: Date, savedDay?: Date): Promise<boolean> {
        const origin = day === undefined ? readDiaryHistory(this.location.getState()) : undefined;
        const returnToHistory = savedDay === undefined && origin !== undefined && origin.diaryReturnToDay !== true;
        const queryParams = returnToHistory ? origin.diaryQuery : this.mealDiaryQuery(day ?? savedDay);
        if (queryParams === undefined) {
            return this.router.navigate(['/meals']);
        }
        return this.router.navigate(
            ['/meals'],
            day === undefined
                ? {
                      queryParams,
                      replaceUrl: true,
                      state: origin,
                      scroll: returnToHistory ? 'manual' : undefined,
                  }
                : { queryParams },
        );
    }

    public async navigateToMealAddAsync(
        mealType?: string,
        extras?: { state?: Record<string, unknown>; manual?: boolean; day?: Date; instant?: Date; taskId?: ClientTaskId },
    ): Promise<boolean> {
        const { day, instant, manual, state, taskId } = extras ?? {};
        const hasMealType = mealType !== undefined && mealType.length > 0;
        return this.router.navigate(['/meals/add'], {
            state: { ...(hasMealType ? { mealType } : {}), ...state, ...readDiaryHistory(this.location.getState()) },
            queryParams: {
                ...this.mealDiaryQuery(day ?? instant),
                ...(instant !== undefined ? { mealAt: instant.toISOString() } : {}),
                ...(hasMealType ? { mealType } : {}),
                ...(manual === true ? { manual: 1 } : {}),
                ...(taskId !== undefined ? { taskId } : {}),
            },
        });
    }

    public async navigateToMealEditAsync(id: string, day?: Date, taskId?: ClientTaskId): Promise<void> {
        const query = this.mealDiaryQuery(day);
        await this.router.navigate(['/meals', id, 'edit'], {
            queryParams: taskId === undefined ? query : { ...query, taskId },
            state: readDiaryHistory(this.location.getState()),
        });
    }

    public async navigateToFastingAsync(): Promise<void> {
        await this.router.navigate(['/fasting']);
    }

    public async navigateToProfileAsync(options?: { googleLink?: 'success' | 'failed' }): Promise<void> {
        if (options?.googleLink === undefined) {
            await this.router.navigate(['/profile']);
            return;
        }

        await this.router.navigate(['/profile'], {
            queryParams: { googleLink: options.googleLink },
        });
    }

    public async navigateToDietologistAsync(): Promise<void> {
        await this.router.navigate(['/dietologist']);
    }

    public async navigateToPremiumAccessAsync(): Promise<void> {
        await this.router.navigate(['/premium']);
    }

    public async navigateToWeightHistoryAsync(): Promise<void> {
        await this.router.navigate(['/weight-history']);
    }

    public async navigateToGoalsAsync(): Promise<void> {
        await this.router.navigate(['/goals']);
    }

    public async navigateToCycleTrackingAsync(): Promise<void> {
        await this.router.navigate(['/cycle-tracking']);
    }

    private mealDiaryQuery(day?: Date): Record<string, string | string[]> | undefined {
        if (day !== undefined) {
            const date = formatDateInputValue(day);
            return { dateFrom: date, dateTo: date };
        }

        const url = this.requestedUrl();
        if (url?.root.children[PRIMARY_OUTLET]?.segments[0]?.path !== 'meals') {
            return undefined;
        }
        const params = url.queryParamMap;
        return Object.fromEntries(params.keys.filter(key => MEAL_DIARY_QUERY_FIELDS.includes(key)).map(key => [key, params.getAll(key)]));
    }

    private requestedUrl(): UrlTree | undefined {
        // During editor resolution the requested URL has not yet become the active route.
        const pending = this.router.currentNavigation();
        return pending?.finalUrl ?? pending?.initialUrl ?? this.router.lastSuccessfulNavigation()?.finalUrl;
    }

    private publicLandingPath(): string {
        return localizedPublicPath('/', this.localizationService.getCurrentLanguage() === 'ru' ? 'ru' : 'en');
    }
}
