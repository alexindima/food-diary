import type { FoodNutritionItem, FoodNutritionResponse, FoodVisionItem } from '../models/ai.data';

export type AiEditableFoodItem = Pick<FoodVisionItem, 'centerX' | 'centerY' | 'locationConfidence'> & {
    id: string;
    name: string;
    nameEn: string;
    nameLocal: string | null;
    amount: number;
    unit: string;
    confidence: number;
    resolution: AiEditableFoodItemResolution;
};

export type AiEditableFoodItemResolution = 'Candidate' | 'Accepted' | 'Replaced' | 'Rejected' | 'Split' | 'Merged';

export type AiEditableItemUpdateField = 'name' | 'amount' | 'unit' | 'resolution';

const AI_PHOTO_UNIT_TRANSLATION_KEYS: Readonly<Record<string, string>> = {
    g: 'GENERAL.UNITS.G',
    gram: 'GENERAL.UNITS.G',
    grams: 'GENERAL.UNITS.G',
    gr: 'GENERAL.UNITS.G',
    г: 'GENERAL.UNITS.G',
    гр: 'GENERAL.UNITS.G',
    мл: 'GENERAL.UNITS.ML',
    ml: 'GENERAL.UNITS.ML',
    pcs: 'GENERAL.UNITS.PCS',
    pc: 'GENERAL.UNITS.PCS',
    piece: 'GENERAL.UNITS.PCS',
    pieces: 'GENERAL.UNITS.PCS',
    item: 'GENERAL.UNITS.PCS',
    items: 'GENERAL.UNITS.PCS',
    шт: 'GENERAL.UNITS.PCS',
    'шт.': 'GENERAL.UNITS.PCS',
    kcal: 'GENERAL.UNITS.KCAL',
};

export function normalizeAiNutritionItemName(value?: string | null): string {
    return (value ?? '').trim().toLowerCase();
}

export function normalizeAiPhotoUnit(unit: string): string {
    const normalized = unit.trim().toLowerCase();
    const key = AI_PHOTO_UNIT_TRANSLATION_KEYS[normalized];
    if (key === 'GENERAL.UNITS.G') {
        return 'g';
    }
    if (key === 'GENERAL.UNITS.ML') {
        return 'ml';
    }
    if (key === 'GENERAL.UNITS.PCS') {
        return 'pcs';
    }
    return normalized;
}

export function resolveAiPhotoUnitKey(unit?: string | null): string | null {
    if (unit === null || unit === undefined) {
        return null;
    }

    return AI_PHOTO_UNIT_TRANSLATION_KEYS[unit.trim().toLowerCase()] ?? null;
}

export function alignAiPhotoNutrition<T extends Pick<FoodVisionItem, 'nameEn' | 'nameLocal' | 'amount' | 'unit'>>(
    results: readonly T[],
    nutrition: FoodNutritionResponse | null,
): Array<{ item: T; index: number; nutrition: FoodNutritionItem | null }> {
    const unmatched = results.map((item, index) => ({
        item,
        index,
        english: normalizeAiNutritionItemName(item.nameEn),
        local: normalizeAiNutritionItemName(item.nameLocal),
    }));
    const portions = nutrition?.items ?? [];
    const matched = new Map<number, { item: T; index: number; nutrition: FoodNutritionItem }>();
    // Reserve exact amounts before scaling. Otherwise an earlier estimate can take
    // the matching entry of a second same-named portion.
    for (const exact of [true, false]) {
        for (const [order, portion] of portions.entries()) {
            if (matched.has(order)) {
                continue;
            }
            const name = normalizeAiNutritionItemName(portion.name);
            const unit = normalizeAiPhotoUnit(portion.unit);
            const candidates = unmatched.filter(
                entry =>
                    name.length > 0 &&
                    (entry.english === name || entry.local === name) &&
                    normalizeAiPhotoUnit(entry.item.unit) === unit &&
                    (!exact || entry.item.amount === portion.amount),
            );
            const match = candidates[0];
            if (match === undefined || (!exact && candidates.length !== 1)) {
                continue;
            }
            unmatched.splice(unmatched.indexOf(match), 1);
            matched.set(order, { item: match.item, index: match.index, nutrition: portion });
        }
    }
    const ordered = Array.from(matched.entries())
        .sort(([a], [b]) => a - b)
        .map(([, entry]) => entry);
    return [...ordered, ...unmatched.map(({ item, index }) => ({ item, index, nutrition: null }))];
}

function position({ centerX, centerY, locationConfidence }: Partial<FoodVisionItem>): Partial<FoodVisionItem> {
    return typeof centerX !== 'number' || typeof centerY !== 'number' ? {} : { centerX, centerY, locationConfidence };
}

const macroKeys = ['calories', 'protein', 'fat', 'carbs', 'fiber', 'alcohol'] as const;

export function sumAiNutrition(items: FoodNutritionItem[], notes?: string | null): FoodNutritionResponse {
    const result: FoodNutritionResponse = { items, notes, calories: 0, protein: 0, fat: 0, carbs: 0, fiber: 0, alcohol: 0 };
    for (const item of items) {
        for (const key of macroKeys) {
            result[key] += item[key];
        }
    }
    return result;
}

export function scaleAiPortion(portion: FoodNutritionItem, amount: number): FoodNutritionItem {
    const result = { ...portion, amount };
    const ratio = amount / portion.amount;
    for (const key of macroKeys) {
        result[key] *= ratio;
    }
    return result;
}

// Older jobs may have a different order or serving size in their second AI response.
function positiveAmount(amount: number): boolean {
    return Number.isFinite(amount) && amount > 0;
}

export function reconcileAiNutrition(
    results: readonly FoodVisionItem[],
    nutrition: FoodNutritionResponse | null,
): FoodNutritionResponse | null {
    if (nutrition === null || results.length === 0 || results.length !== nutrition.items.length) {
        return null;
    }
    const items: FoodNutritionItem[] = [];
    for (const { item, nutrition: portion } of alignAiPhotoNutrition(results, nutrition)) {
        if (
            portion === null ||
            !positiveAmount(item.amount) ||
            !positiveAmount(portion.amount) ||
            normalizeAiPhotoUnit(item.unit) !== normalizeAiPhotoUnit(portion.unit)
        ) {
            return null;
        }
        const scaled = scaleAiPortion(portion, item.amount);
        if (macroKeys.some(key => !Number.isFinite(scaled[key]) || scaled[key] < 0)) {
            return null;
        }
        items.push({ ...scaled, unit: item.unit });
    }
    return sumAiNutrition(items, nutrition.notes);
}

export function buildAiEditableItems(
    results: readonly FoodVisionItem[],
    nutrition: FoodNutritionResponse | null,
    createId: () => string,
): AiEditableFoodItem[] {
    const items =
        results.length > 0
            ? results
            : (nutrition?.items.map(item => ({
                  nameEn: item.name,
                  nameLocal: null,
                  amount: item.amount,
                  unit: normalizeAiPhotoUnit(item.unit),
                  confidence: 1,
              })) ?? []);

    return items.map(item => {
        const nameEn = item.nameEn.trim();
        const localName = item.nameLocal?.trim() ?? '';

        return {
            id: createId(),
            ...position(item),
            name: localName.length > 0 ? localName : nameEn,
            nameEn,
            nameLocal: localName.length > 0 ? localName : null,
            amount: item.amount,
            unit: normalizeAiPhotoUnit(item.unit),
            confidence: item.confidence,
            resolution: 'Accepted',
        };
    });
}

export function normalizeAiEditableItems(edited: readonly AiEditableFoodItem[]): FoodVisionItem[] {
    return edited.map(item => {
        const localName = item.nameLocal?.trim() ?? '';
        return {
            nameEn: item.nameEn.trim().length > 0 ? item.nameEn.trim() : item.name.trim(),
            ...position(item),
            nameLocal: localName.length > 0 ? localName : null,
            amount: item.amount,
            unit: normalizeAiPhotoUnit(item.unit),
            confidence: item.confidence,
        };
    });
}

export function aiEditableItemError(item: AiEditableFoodItem): 'name' | 'amount' | 'unit' | null {
    if (item.name.trim().length === 0) {
        return 'name';
    }
    if (!Number.isFinite(item.amount) || item.amount <= 0) {
        return 'amount';
    }
    return item.unit.trim().length === 0 ? 'unit' : null;
}

export function requiresAiNutritionRecalculation(source: readonly AiEditableFoodItem[], edited: readonly AiEditableFoodItem[]): boolean {
    const sourceById = new Map(source.map(item => [item.id, item]));

    return edited.some(item => {
        const previous = sourceById.get(item.id);
        if (previous === undefined) {
            return true;
        }

        const nameChanged = normalizeAiNutritionItemName(previous.name) !== normalizeAiNutritionItemName(item.name);
        const unitChanged = normalizeAiPhotoUnit(previous.unit) !== normalizeAiPhotoUnit(item.unit);
        return nameChanged || unitChanged;
    });
}

export function updateAiEditableItem(
    items: readonly AiEditableFoodItem[],
    index: number,
    field: AiEditableItemUpdateField,
    value: string,
): AiEditableFoodItem[] {
    return items.map((item, idx) => {
        if (idx !== index) {
            return item;
        }

        if (field === 'amount') {
            const parsed = Number.parseFloat(value);
            return { ...item, amount: Number.isNaN(parsed) ? 0 : parsed };
        }

        if (field === 'unit') {
            return { ...item, unit: value };
        }

        if (field === 'resolution') {
            return isAiEditableFoodItemResolution(value) ? { ...item, resolution: value } : item;
        }

        return { ...item, name: value, nameEn: value, nameLocal: value };
    });
}

export function createEmptyAiEditableItem(createId: () => string, unit: string): AiEditableFoodItem {
    return { id: createId(), name: '', nameEn: '', nameLocal: '', amount: 0, unit, confidence: 1, resolution: 'Accepted' };
}

function isAiEditableFoodItemResolution(value: string): value is AiEditableFoodItemResolution {
    return (
        value === 'Candidate' ||
        value === 'Accepted' ||
        value === 'Replaced' ||
        value === 'Rejected' ||
        value === 'Split' ||
        value === 'Merged'
    );
}
