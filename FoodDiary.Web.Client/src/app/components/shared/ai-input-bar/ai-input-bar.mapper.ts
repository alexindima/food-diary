import { alignAiPhotoNutrition } from '../../../shared/lib/ai-photo-edit.utils';
import type { FoodNutritionResponse, FoodVisionItem } from '../../../shared/models/ai.data';
import type { ImageSelection } from '../../../shared/models/image-upload.data';
import type { AiInputBarMealDetails, AiInputBarResult, AiInputBarResultItem, AiRecognitionSource } from './ai-input-bar.types';

export function mapNutritionItemsToAiInputBarItems(nutrition: FoodNutritionResponse, matches: FoodVisionItem[]): AiInputBarResultItem[] {
    const portions = new Map(alignAiPhotoNutrition(matches, nutrition).map(row => [row.nutrition, row.item]));
    return nutrition.items.map(item => {
        const match = portions.get(item);

        return {
            nameEn: match?.nameEn ?? item.name,
            nameLocal: match?.nameLocal ?? null,
            amount: item.amount,
            unit: item.unit,
            calories: item.calories,
            proteins: item.protein,
            fats: item.fat,
            carbs: item.carbs,
            fiber: item.fiber,
            alcohol: item.alcohol,
            confidence: match?.confidence ?? 1,
            resolution: 'Accepted',
        };
    });
}

type RecognitionDetails = {
    operationId?: string;
    mealType: string | null;
    recognizedAtUtc: string;
    details: AiInputBarMealDetails;
    nutrition: FoodNutritionResponse;
    results: FoodVisionItem[];
};

function mealDetails(params: RecognitionDetails): Omit<AiInputBarResult, 'source'> {
    return {
        operationId: params.operationId,
        mealType: params.mealType,
        recognizedAtUtc: params.recognizedAtUtc,
        ...(params.details.profileClock === undefined ? {} : { profileClock: params.details.profileClock }),
        date: params.details.date,
        time: params.details.time,
        comment: params.details.comment ?? null,
        preMealSatietyLevel: params.details.preMealSatietyLevel ?? null,
        postMealSatietyLevel: params.details.postMealSatietyLevel ?? null,
        items: mapNutritionItemsToAiInputBarItems(params.nutrition, params.results),
    };
}

export function buildTextAiInputBarResult(
    params: RecognitionDetails & { source: AiRecognitionSource; query: string | null },
): AiInputBarResult {
    return { ...mealDetails(params), source: params.source, notes: params.query };
}

export function buildPhotoAiInputBarResult(
    params: RecognitionDetails & { sourceNotes?: string | null; selection: ImageSelection | null },
): AiInputBarResult {
    return {
        ...mealDetails(params),
        source: 'Photo',
        imageAssetId: params.selection?.assetId ?? null,
        imageUrl: params.selection?.url ?? null,
        notes: params.sourceNotes ?? params.nutrition.notes ?? null,
    };
}
