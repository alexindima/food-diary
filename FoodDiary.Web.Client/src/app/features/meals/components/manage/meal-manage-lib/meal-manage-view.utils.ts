import type { TranslateService } from '@ngx-translate/core';

import { resolveTranslateLanguage } from '../../../../../shared/i18n/translate-language.utils';
import { isIncludedMealAiItem } from '../../../../../shared/lib/meal-ai-item.utils';
import type { MealAiItemManageDto, MealAiSessionManageDto } from '../../../../../shared/models/meal.data';
import type { NutritionTotals } from './meal-manage.types';

const AI_UNIT_TRANSLATION_KEYS = new Map([
    ['g', 'GENERAL.UNITS.G'],
    ['gram', 'GENERAL.UNITS.G'],
    ['grams', 'GENERAL.UNITS.G'],
    ['gr', 'GENERAL.UNITS.G'],
    ['ml', 'GENERAL.UNITS.ML'],
    ['pcs', 'GENERAL.UNITS.PCS'],
    ['pc', 'GENERAL.UNITS.PCS'],
    ['piece', 'GENERAL.UNITS.PCS'],
    ['pieces', 'GENERAL.UNITS.PCS'],
    ['kcal', 'GENERAL.UNITS.KCAL'],
]);

export function formatMealManageAmount(amount: number, unitLabel: string, translateService: TranslateService): string {
    return `${formatMealManageNumber(amount, translateService)} ${unitLabel}`.trim();
}

export function formatMealManageMacro(value: number | null, unitKey: string, translateService: TranslateService): string {
    if (value === null || !Number.isFinite(value)) {
        return '—';
    }
    const formattedValue = new Intl.NumberFormat(getMealManageLanguage(translateService), { maximumFractionDigits: 1 }).format(value);
    return `${formattedValue} ${translateService.instant(unitKey)}`.trim();
}

export function formatMealManageNumber(value: number, translateService: TranslateService): string {
    return new Intl.NumberFormat(getMealManageLanguage(translateService), { maximumFractionDigits: 3 }).format(value);
}

export function formatMealAiAmount(amount: number, unit: string, translateService: TranslateService): string {
    const unitKey = AI_UNIT_TRANSLATION_KEYS.get(unit.trim().toLowerCase());
    const unitLabel = unitKey !== undefined ? translateService.instant(unitKey) : unit;
    const formattedAmount = new Intl.NumberFormat(getMealManageLanguage(translateService), { maximumFractionDigits: 20 }).format(amount);
    return `${formattedAmount} ${unitLabel}`.trim();
}

export function formatMealAiName(name: string): string {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
        return '';
    }

    const [first = '', ...rest] = trimmed;
    return `${first.toLocaleUpperCase()}${rest.join('')}`;
}

export function getMealManageLanguage(translateService: TranslateService): string {
    return resolveTranslateLanguage(translateService);
}

type AiSessionTotals = Record<keyof NutritionTotals, number>;

function getEmptyNutritionTotals(): AiSessionTotals {
    return { calories: 0, proteins: 0, fats: 0, carbs: 0, fiber: 0, alcohol: 0 };
}

export function getAiSessionTotals(session: MealAiSessionManageDto): AiSessionTotals {
    return session.items.filter(isIncludedMealAiItem).reduce((totals, item) => addAiItemTotals(totals, item), getEmptyNutritionTotals());
}

function addAiItemTotals(totals: AiSessionTotals, item: MealAiItemManageDto): AiSessionTotals {
    return {
        calories: totals.calories + item.calories,
        proteins: totals.proteins + item.proteins,
        fats: totals.fats + item.fats,
        carbs: totals.carbs + item.carbs,
        fiber: totals.fiber + item.fiber,
        alcohol: totals.alcohol + item.alcohol,
    };
}
