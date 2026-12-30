import type { AiInputBarResult } from '../../../../components/shared/ai-input-bar/ai-input-bar.types';
import { normalizeMealType, resolveMealTypeByTime } from '../../../../shared/lib/meal-type.util';
import { normalizeSatietyLevel } from '../../../../shared/lib/satiety-level.utils';
import type { MealManageDto } from '../../../../shared/models/meal.data';
import { parseProfileInput } from '../../../../shared/platform/profile-instant';
import { mealTypeForClock } from '../meal-date-input.utils';

function aiMealInstant(result: AiInputBarResult): Date {
    const resultDate = result.date ?? '';
    const resultTime = result.time ?? '';
    const hasResultDateTime = resultDate.length > 0 && resultTime.length > 0;
    const profileClock = hasResultDateTime ? result.profileClock : undefined;
    if (profileClock === undefined) {
        return hasResultDateTime ? new Date(`${resultDate}T${resultTime}`) : new Date();
    }
    const resolvedMealDate = parseProfileInput(resultDate, resultTime, profileClock.zone, profileClock.original);
    if (resolvedMealDate === null) {
        throw new RangeError('Invalid profile time');
    }
    return resolvedMealDate;
}

export function buildMealManageDtoFromAiResult(result: AiInputBarResult, mealDate?: Date): MealManageDto {
    const resolvedMealDate = mealDate ?? aiMealInstant(result);
    const resolvedMealType =
        normalizeMealType(result.mealType) ??
        (result.profileClock === undefined || result.time === undefined
            ? resolveMealTypeByTime(resolvedMealDate)
            : mealTypeForClock(result.time));

    return {
        date: resolvedMealDate,
        mealType: resolvedMealType,
        comment: result.comment ?? undefined,
        imageAssetId: result.imageAssetId ?? undefined,
        imageUrl: result.imageUrl ?? undefined,
        isNutritionAutoCalculated: true,
        preMealSatietyLevel: normalizeSatietyLevel(result.preMealSatietyLevel),
        postMealSatietyLevel: normalizeSatietyLevel(result.postMealSatietyLevel),
        items: [],
        aiSessions: [
            {
                source: result.source,
                imageAssetId: result.imageAssetId,
                imageUrl: result.imageUrl,
                status: 'Reviewed',
                recognizedAtUtc: result.recognizedAtUtc,
                notes: result.notes,
                items: result.items,
            },
        ],
    };
}
